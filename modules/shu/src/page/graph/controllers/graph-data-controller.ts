/**
 * A graph view's data: the snapshot of its scope, read through the snapshot pipeline and extended by the live stream,
 * and the neighbourhood of a record a reader chooses (CA3D7).
 */
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { pageBound, type TQuad } from "@haibun/core/lib/quad-types.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { pageConduit, registryScope } from "../../root.js";
import { pageGraphSnapshots } from "../root.js";
import { readSteps } from "../../pipelines/read-steps.js";
import { readSnapshot, snapshotKey } from "../pipelines/snapshot.js";
import { INCOMING_LIMIT, neighbourhoodOf } from "../derivations/neighbourhood.js";
import { DEFAULT_PER_TYPE_LIMIT, type TGraphSnapshot, type TReadSnapshot, type TSnapshotListener, type TViewContext } from "../domains/snapshot.js";
import { getOwnedEdges, getRels, getTitledBy } from "../../controllers/catalog-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { incomingEdges, readIndividual, callStep } from "../../controllers/read-controller.js";
import { StoreAccessPageSchema, storeAccessQueryJson, storeAccessToEntry, type TAccessEntry, type TRecentAccessParams } from "@haibun/core/lib/records/domains/access-ring.js";
import { cachedGraph, servedGraph } from "../../client-cache/controllers/device-controller.js";
import { carriedProducts } from "../../controllers/hydration-controller.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { reportToRun } from "../../controllers/client-log-controller.js";

const accessLevel = (): AccessLevel => appAccessLevel() as AccessLevel;
const model = (perTypeLimit: number): QuadGraphModel => new QuadGraphModel(perTypeLimit, getRels, getTitledBy, getOwnedEdges);
/** The snapshot a scope starts with where streamed data or a pin arrives before its first read. */
const fresh = () => ({
	model: model(DEFAULT_PER_TYPE_LIMIT),
	key: snapshotKey({ scope: "", perTypeLimit: DEFAULT_PER_TYPE_LIMIT, types: undefined, queries: {}, again: false }, accessLevel()),
});

/** Listen to a scope's snapshot and to the view context. Returns the end of the subscription. */
export const subscribeSnapshot = (listener: TSnapshotListener, scope: string): (() => void) => pageGraphSnapshots().subscribe(listener, scope);

/** A scope's snapshot, read without a read; empty before anything is read into it. */
export const currentSnapshot = (scope: string): TGraphSnapshot => pageGraphSnapshots().current(scope);

export const viewContext = (): TViewContext => pageGraphSnapshots().context;

/** Which column has keyboard and actions focus. The active record, which every view dims around, is the current-subject machine's. */
export const setActiveViewId = (id: string | null): void => pageGraphSnapshots().setActiveViewId(id);

/** Merge observed quads into every scope's snapshot, and keep them on the device for the next load. */
export function mergeIntoSnapshots(quads: readonly TQuad[]): void {
	if (quads.length === 0) return;
	pageGraphSnapshots().merge(quads, fresh);
	void servedGraph().setMany([...quads]);
}

/** The source and the level of what the controller reports in the page's log. */
const GRAPH_DATA_SOURCE = "graph-data";
const LOG_WARN = "warn";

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
			served: servedGraph,
			held: cachedGraph,
			model,
			accessLevel: accessLevel(),
			warn: (message: string) => reportToRun(LOG_WARN, GRAPH_DATA_SOURCE, message),
		};
		return readSnapshot(scope, pageGraphSnapshots(), { scope: this.scope(), perTypeLimit, types, queries, again: true });
	}

	/** Bring the neighbourhood of the record `label` `id` names into the snapshot, pinned, and return the types it touched. */
	async expand(label: string, id: string): Promise<Set<string>> {
		const [individual, incoming] = await Promise.all([readIndividual(label, id, accessLevel()), incomingEdges(label, id, { bound: pageBound(INCOMING_LIMIT), offset: 0 })]);
		const { quads, pinned, types } = neighbourhoodOf(label, id, individual, incoming, idOf, Date.now());
		pinSubjects(pinned, this.scope());
		mergeIntoSnapshots(quads);
		return types;
	}

	/** Reads recent read/write activity from the store through `graphQuery` at the page's access level. */
	async readRecentAccess(opts: TRecentAccessParams): Promise<TAccessEntry[]> {
		const query = storeAccessQueryJson(opts, accessLevel());
		const outcome = await callStep("graphQuery", { query }, "graph: read recent store activity", StoreAccessPageSchema);
		if (!outcome.ok) throw new Error(outcome.refusal.error);
		return outcome.value.vertices.map((vertex) => storeAccessToEntry(vertex));
	}
}
