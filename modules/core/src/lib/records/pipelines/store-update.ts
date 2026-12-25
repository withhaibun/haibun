/**
 * Brings the records a store holds to the shapes its types declare, as the store opens and before anything else reads it. The store that holds records of
 * another shape is updated a page at a time, each page in one transaction with the update's place, so an instance that stops partway continues from the last
 * page as it next starts. A store that can't be updated is refused before anything in it changes. A record an update changed links the activity that changed
 * it (`hbn:wasReshapedBy`) and keeps the links to its writers. The activity's record states the outcome, the type, the number of records updated, and when the update started and ended.
 */
import { NODE_KEY, referenceTo } from "../domains/unit.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { SEQ_PATH_FIELD } from "../../actuality/domains/seq-path.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { endRecord, type TStepRecord } from "../../actuality/derivations/step-records.js";
import type { IEventLogger } from "../../steps/ports.js";
import { itemAt } from "../../domains/item-at.js";
import { otherUpdateRefusal, type THeldShape, type TRecordUpdate, type TRewrite, type TStoredDeclaration, type TUpdateRun } from "../domains/record-updates.js";
import { UpdatePlan, type TTypeUpdate } from "../derivations/update-plan.js";
import type { IUpdatedStore } from "../ports.js";

/** What an update reads of the instance that runs it: the types whose records it compares, the updates its modules state, which are loaded only where a store needs one, the
 *  record of an activity as it starts, the time, and the log. */
export type TUpdateContext = {
	readonly definitions: readonly TStoredDeclaration[];
	readonly updates: () => Promise<readonly TRecordUpdate[]>;
	readonly started: (description: string) => TStepRecord;
	readonly now: () => string;
	readonly logger: Pick<IEventLogger, "info">;
};

/** What the record of an update's activity and the log state of an update that ended. */
export const updateEndedSaid = (outcome: string, { label, updated }: Pick<TUpdateRun, "label" | "updated">): string => `${outcome}: ${updated} ${label} records updated`;

const RESHAPED_BY = LinkRelations.WAS_RESHAPED_BY.rel;

/** Returns a rewrite whose records link the activity `activity` beside each earlier update of theirs. An activity's own record states who performed it, so it doesn't take the link. */
// C-DECISION: an update isn't a writer. It states what a record's writers stated in the terms the type declares now, so a read of who wrote the record, which a vote or a model's
// authorship depends on, finds the writers it found before the update.
const reshapedBy = (rewrite: TRewrite, activity: string): TRewrite => {
	const link = referenceTo(SEQ_PATH_LABEL, activity);
	return (record) => {
		const next = rewrite(record);
		return next[NODE_KEY.type] === SEQ_PATH_LABEL ? next : { ...next, [RESHAPED_BY]: [...[next[RESHAPED_BY] ?? []].flat(), link] };
	};
};

export class StoreUpdate {
	constructor(
		private readonly store: IUpdatedStore,
		private readonly context: TUpdateContext,
	) {}

	/** Updates each type whose records have another shape than it declares, and states the shape of every type. */
	async run(): Promise<void> {
		const shapes = storedShapes(this.context.definitions);
		const held = await this.store.heldShapes(Object.keys(shapes));
		if (held.some(({ label, digest, holds, run }) => run !== undefined || (holds && digest !== shapes[label])))
			await this.update(new UpdatePlan(this.context.definitions, await this.context.updates()), held);
		await this.store.declare(shapes);
	}

	/** Updates each type `plan` finds an update of. Throws before anything changes where the store can't be updated. */
	private async update(plan: UpdatePlan, held: readonly THeldShape[]): Promise<void> {
		const updates = plan.updatesOf(held);
		const begun = await this.store.begin(updates.map((update) => held.find(({ label }) => label === update.label)?.run ?? this.started(update)));
		const other = begun.filter(({ label, to }) => to !== plan.shapes[label]);
		if (other.length > 0) throw new Error(otherUpdateRefusal(other.map(({ label }) => label)));
		// Every type's records are rewritten before the record of an activity is, so an update of the activities' own type reads none in the shape it leads to.
		const ended: { outcome: string; run: TUpdateRun }[] = [];
		for (const [at, update] of updates.entries()) ended.push({ outcome: update.outcome, run: await this.rewritten(update, itemAt(begun, at)) });
		for (const { outcome, run } of ended) await this.finish(outcome, run);
	}

	private started({ label, from, to, outcome }: TTypeUpdate): TUpdateRun {
		return { label, from, to, activity: this.context.started(outcome), updated: 0, after: null, ended: false };
	}

	/** Rewrites the records of one type page by page, and returns its update as the last page left it. */
	private async rewritten({ label, outcome, rewrite }: TTypeUpdate, begun: TUpdateRun): Promise<TUpdateRun> {
		this.context.logger.info(`[store-update] ${begun.after === null ? "started" : "continues"} an update of the store's ${label} records: ${outcome}`);
		const reshaped = reshapedBy(rewrite, String(begun.activity[SEQ_PATH_FIELD.id]));
		let run = begun;
		while (!run.ended) run = await this.store.page(run, reshaped);
		return run;
	}

	/** Writes the record of an update's activity, and states the shape the type's records now have. */
	private async finish(outcome: string, run: TUpdateRun): Promise<void> {
		const said = updateEndedSaid(outcome, run);
		const ended = endRecord({ ...run.activity, [SEQ_PATH_FIELD.stepText]: said }, { status: RECORDED_STATUS.completed }, this.context.now());
		await this.store.finish(run, { ...ended, [NODE_KEY.type]: SEQ_PATH_LABEL });
		this.context.logger.info(`[store-update] ${said}`);
	}
}
