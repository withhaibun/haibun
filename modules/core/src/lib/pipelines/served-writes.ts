/**
 * The writes that callers make through the store this instance serves (`store-protocol.ts`), such as those of an instance that keeps its records here. Such a caller's own steps are recorded in
 * its own store, so this instance records one activity for each caller, performed by the principal the caller proved, and each record the caller writes here names it. What a caller's
 * model writes in a turn is an activity of its own for each level its turns read at, which states that level.
 */
import { actualityFeatureOf, formatSeqPath } from "../actuality/domains/seq-path.js";
import { actualityRecordOf } from "../actuality/domains/step-in-flight.js";
import { recordTime } from "../actuality/domains/record-time.js";
import type { TWorld } from "../actuality/domains/world.js";
import { endRecord, type TStepRecord } from "../actuality/derivations/step-records.js";
import { startedWork } from "../actuality/pipelines/move-actuality.js";
import { inCall, runDelegatedWrites, turnBound } from "../domains/capability-context.js";
import { allocateSyntheticSeqPath } from "../domains/host-id.js";
import { RECORDED_STATUS } from "../domains/protocol.js";
import { SEQ_PATH_LABEL } from "../domains/record-labels.js";
import type { TServedWrite } from "../domains/store-protocol.js";
import { recordOfIri } from "../records/derivations/record-iri.js";
import { NODE_KEY, type TMergeNode, type TRecordName } from "../records/domains/unit.js";
import { runCarrying, runEngineWrite } from "../records/domains/engine-writes.js";
import { carriedActivities } from "../records/pipelines/writing-activities.js";
import { performingPrincipal } from "./principal.js";

/** What the record of a caller's writes states as its line. */
export const SERVED_WRITES_LINE = "write records through this instance's store";

/** The name of the record a node states by its id, or none where the store derives the id from the node's fields. */
function nameStated(node: TMergeNode): TRecordName[] {
	const [id] = [node.id, recordOfIri(node[NODE_KEY.id])?.id, node[NODE_KEY.id]].filter((stated) => typeof stated === "string");
	return id === undefined ? [] : [{ label: node[NODE_KEY.type], id }];
}

/** A caller's writes in progress: the path they run at, and the record of their start. */
type TServedWork = { seqPath: string; record: TStepRecord };

export class ServedWrites {
	private readonly works = new Map<string, Promise<TServedWork>>();

	constructor(private readonly getWorld: () => TWorld) {}

	/** Runs a write or a removal in the activity of the caller in progress, which the caller's first write starts. An instance that keeps its records here
	 *  writes the records of its own activities, so the write carries those of the activities it names that the caller may write. */
	readonly run: TServedWrite = async ({ nodes, removes, writes }, write) => {
		const { seqPath } = await this.workOf(JSON.stringify([performingPrincipal(this.getWorld()), turnBound()?.ceiling]));
		const activities = await this.carriedBy([...nodes.flatMap(nameStated), ...removes].flatMap(({ label, id }) => (label === SEQ_PATH_LABEL ? [id] : [])));
		return await runDelegatedWrites({ seqPath, writes }, () => runCarrying({ activities, keepsGeneration: false }, write));
	};

	/** Which of the activities `ids` name the caller in progress may write: none for a caller that proved no key. */
	private async carriedBy(ids: readonly string[]): Promise<ReadonlyMap<string, boolean>> {
		const principal = inCall()?.principal;
		if (ids.length === 0 || principal === undefined) return new Map();
		const { shared, tag } = this.getWorld();
		return (await carriedActivities(shared.getStore(), ids, actualityFeatureOf(tag), principal)).allowed;
	}

	/** Ends each caller's activity. A later write of a caller starts another. */
	async end(): Promise<void> {
		const works = await Promise.all(this.works.values());
		this.works.clear();
		for (const { record } of works) await this.write(endRecord(record, { status: RECORDED_STATUS.completed }, recordTime(this.getWorld())));
	}

	/** The work that `as` names: its caller, and the level the caller's turn reads at. */
	private workOf(as: string): Promise<TServedWork> {
		const held = this.works.get(as);
		if (held !== undefined) return held;
		const started = this.start();
		this.works.set(as, started);
		// The next write starts the activity again where its record couldn't be written.
		started.catch(() => this.works.delete(as));
		return started;
	}

	private async start(): Promise<TServedWork> {
		const world = this.getWorld();
		const path = allocateSyntheticSeqPath(world);
		const record = startedWork(world, { description: SERVED_WRITES_LINE, seqPath: path }, actualityRecordOf(actualityFeatureOf(world.tag)));
		const seqPath = formatSeqPath(path);
		await runDelegatedWrites({ seqPath, writes: undefined }, () => this.write(record));
		return { seqPath, record };
	}

	private async write(record: TStepRecord): Promise<void> {
		const store = this.getWorld().shared.getStore();
		await runEngineWrite(() => store.merge({ "@type": SEQ_PATH_LABEL, ...record }));
	}
}
