/**
 * A graph view's data: the snapshot of its scope, read through the snapshot pipeline and extended by the live stream,
 * and the neighbourhood of a record a reader chooses (CA3D7).
 */
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { PageRefused } from "../../domains/refusal.js";
import { selectsLevel } from "../../derivations/access.js";
import { subjectKey } from "../../client-cache/derivations/quads.js";
import { pageBound, type TQuad } from "@haibun/core/lib/quad-types.js";
import { pageConduit, registryScope } from "../../root.js";
import { pageGraphSnapshots } from "../root.js";
import { readSteps } from "../../pipelines/read-steps.js";
import { readSnapshot } from "../pipelines/snapshot.js";
import { INCOMING_LIMIT, neighbourhoodOf } from "../derivations/neighbourhood.js";
import { DEFAULT_PER_TYPE_LIMIT, type TGraphSnapshot, type TReadSnapshot, type TSnapshotListener, type TViewContext } from "../domains/snapshot.js";
import { getOwnedEdges, getRels, getTitledBy } from "../../controllers/catalog-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { incomingEdges, readIndividual, callStep, heldSelectedRecords } from "../../controllers/read-controller.js";
import { StoreAccessPageSchema, storeAccessQueryJson, storeAccessToEntry, type TAccessEntry, type TRecentAccessParams } from "@haibun/core/lib/records/domains/access-ring.js";
import { cachedGraph } from "../../client-cache/controllers/device-controller.js";
import { holdServedOnDevice } from "../../client-cache/controllers/held-actualities-controller.js";
import { carriedProducts } from "../../controllers/hydration-controller.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";

const model = (perTypeLimit: number): QuadGraphModel => new QuadGraphModel(perTypeLimit, getRels, getTitledBy, getOwnedEdges);
/** The snapshot a scope starts with where streamed data or a pin arrives before its first read. */
const fresh = () => model(DEFAULT_PER_TYPE_LIMIT);

/** Listen to a scope's snapshot and to the view context. Returns the end of the subscription. */
export const subscribeSnapshot = (listener: TSnapshotListener, scope: string): (() => void) => pageGraphSnapshots().subscribe(listener, scope);

/** A scope's snapshot, read without a read; empty before anything is read into it. */
export const currentSnapshot = (scope: string): TGraphSnapshot => pageGraphSnapshots().current(scope);

export const viewContext = (): TViewContext => pageGraphSnapshots().context;

/** Which column has keyboard and actions focus. The active record, which every view dims around, is the current-subject machine's. */
export const setActiveViewId = (id: string | null): void => pageGraphSnapshots().setActiveViewId(id);

/** Merges the quads of the records a reader revealed into every scope's snapshot, and keeps them on the device for the next load. */
export function mergeIntoSnapshots(quads: readonly TQuad[]): void {
	if (quads.length === 0) return;
	pageGraphSnapshots().merge(quads, fresh);
	void holdServedOnDevice([...quads]);
}

/** Merges the quads the event stream announced: every scope's snapshot takes those of the levels a read at the page's level returns, as its next
 *  read of the store would, and the device keeps them all. */
export function mergeStreamed(quads: readonly TQuad[]): void {
	const drawn = quads.filter(selectsLevel(appAccessLevel()));
	if (drawn.length > 0) pageGraphSnapshots().merge(drawn, fresh);
	void holdServedOnDevice([...quads]);
}

/** Returns whether a record a scope's snapshot holds moved, by the quads the event stream announced, to a level a read at the page's level doesn't
 *  return. The snapshot then holds the record as it was, and its next read leaves the record out. */
export function movedFromSnapshot(quads: readonly TQuad[], scope: string): boolean {
	const selects = selectsLevel(appAccessLevel());
	const moved = new Set(quads.filter((quad) => quad.objectType === undefined && !selects(quad)).map(subjectKey));
	return moved.size > 0 && currentSnapshot(scope).quads.some((quad) => moved.has(subjectKey(quad)));
}

/** Pin subjects into a scope's snapshot, so streamed data never evicts what a reader revealed. */
export const pinSubjects = (subjects: Iterable<string>, scope: string): void => pageGraphSnapshots().pin(scope, subjects, fresh);

export class GraphDataController {
	/** `scope` returns the snapshot the view reads, "" for the shared main graph or a view's own, at each read, since the view's graph scope arrives as the view connects. */
	constructor(private readonly scope: () => string) {}

	/** Read the scope's snapshot again, at `perTypeLimit`, of `types` or of every type, the records `queries` select of each type it names. */
	readSnapshot(perTypeLimit: number, types: readonly string[] | undefined, queries: Readonly<Record<string, string>>): Promise<TReadSnapshot> {
		const scope = {
			steps: () => readSteps(registryScope()),
			conduit: pageConduit,
			carried: carriedProducts,
			held: cachedGraph,
			model,
			accessLevel: appAccessLevel(),
			heldSelected: (queries: Readonly<Record<string, string>>) => heldSelectedRecords({ accessLevel: appAccessLevel(), queries }),
		};
		return readSnapshot(scope, pageGraphSnapshots(), { scope: this.scope(), perTypeLimit, types, queries });
	}

	/** Bring the neighbourhood of the record `label` `id` names into the snapshot, pinned, and return the types it touched. */
	async expand(label: string, id: string): Promise<Set<string>> {
		const [individual, incoming] = await Promise.all([readIndividual(label, id, appAccessLevel()), incomingEdges(label, id, { bound: pageBound(INCOMING_LIMIT), offset: 0 })]);
		const { quads, pinned, types } = neighbourhoodOf(label, id, individual, incoming, idOf, Date.now());
		pinSubjects(pinned, this.scope());
		mergeIntoSnapshots(quads);
		return types;
	}

	/** Reads recent read/write activity from the store through `graphQuery` at the page's access level. */
	async readRecentAccess(opts: TRecentAccessParams): Promise<TAccessEntry[]> {
		const query = storeAccessQueryJson(opts, appAccessLevel());
		const outcome = await callStep("graphQuery", { query }, "graph: read recent store activity", StoreAccessPageSchema);
		if (!outcome.ok) throw new PageRefused(outcome.refusal);
		return outcome.value.vertices.map((vertex) => storeAccessToEntry(vertex));
	}
}
