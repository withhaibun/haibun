/**
 * A graph view's data: the snapshot of its scope, read through the snapshot pipeline and extended by the live stream,
 * and the neighbourhood of a record a reader chooses (CA3D7).
 */
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { PageRefused } from "../../domains/refusal.js";
import { pageBound, type TQuad } from "@haibun/core/lib/quad-types.js";
import { pageConduit, registryScope } from "../../root.js";
import { pageGraphSnapshots } from "../root.js";
import { readSteps } from "../../pipelines/read-steps.js";
import { readSnapshot } from "../pipelines/snapshot.js";
import { INCOMING_LIMIT, neighbourhoodOf } from "../derivations/neighbourhood.js";
import { mergeAt } from "../derivations/snapshot-merge.js";
import { DEFAULT_PER_TYPE_LIMIT, type TGraphSnapshot, type TReadSnapshot } from "../domains/snapshot.js";
import { getOwnedEdges, getRels, getTitledBy } from "../../controllers/catalog-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { incomingEdges, readIndividual, readsIncoming, callStep, heldSelectedRecords } from "../../controllers/read-controller.js";
import { StoreAccessPageSchema, storeAccessQueryJson, storeAccessToEntry, type TAccessEntry, type TRecentAccessParams } from "@haibun/core/lib/records/domains/access-ring.js";
import { cachedGraph } from "../../client-cache/controllers/device-controller.js";
import { holdServedOnDevice } from "../../client-cache/controllers/held-actualities-controller.js";
import { carriedProducts } from "../../controllers/hydration-controller.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";

const model = (perTypeLimit: number): QuadGraphModel => new QuadGraphModel(perTypeLimit, getRels, getTitledBy, getOwnedEdges);
/** The snapshot a scope starts with where streamed data or a pin arrives before its first read. */
const fresh = () => model(DEFAULT_PER_TYPE_LIMIT);

/** A scope's snapshot, read without a read; empty before anything is read into it. */
export const currentSnapshot = (scope: string): TGraphSnapshot => pageGraphSnapshots().current(scope);

/** Merges quads the event stream announced, or of the records a reader revealed, into every scope's snapshot: those its next read of the store would
 *  return. The device keeps them all for the next load. Returns the scopes whose snapshot is left behind the store, which read again. */
export function mergeIntoSnapshots(quads: readonly TQuad[]): ReadonlySet<string> {
	const behind = pageGraphSnapshots().merge(quads, mergeAt(appAccessLevel()), fresh);
	void holdServedOnDevice([...quads]);
	return behind;
}

/** Pins the records `keys` name (`subjectKey`) into a scope's snapshot, which then keeps what a reader revealed. */
export const pinSubjects = (keys: Iterable<string>, scope: string): void => pageGraphSnapshots().pin(scope, keys, fresh);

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

	/** Ends the pins of the records the reader revealed in the scope. Returns whether it held one. */
	release(): boolean {
		return pageGraphSnapshots().release(this.scope());
	}

	/** Bring the neighbourhood of the record `label` `id` names into the snapshot, pinned, and return the types it touched, and whether the edges that reach the
	 *  record were read, which a site that doesn't offer their step isn't asked for. It returns no type where the reader chose another level as it was
	 *  read, since the snapshot is then read at that level. */
	async expand(label: string, id: string): Promise<{ types: Set<string>; incoming: boolean }> {
		const level = appAccessLevel();
		const incoming = await readsIncoming();
		const [individual, reaching] = await Promise.all([
			readIndividual(label, id, level),
			incoming ? incomingEdges(label, id, { bound: pageBound(INCOMING_LIMIT), offset: 0 }) : { edges: [] },
		]);
		if (appAccessLevel() !== level) return { types: new Set(), incoming };
		const { quads, pinned, types } = neighbourhoodOf(label, id, individual, reaching, idOf, Date.now());
		pinSubjects(pinned, this.scope());
		mergeIntoSnapshots(quads);
		return { types, incoming };
	}

	/** Reads recent read/write activity from the store through `graphQuery` at the page's access level. */
	async readRecentAccess(opts: TRecentAccessParams): Promise<TAccessEntry[]> {
		const query = storeAccessQueryJson(opts, appAccessLevel());
		const outcome = await callStep("graphQuery", { query }, "graph: read recent store activity", StoreAccessPageSchema);
		if (!outcome.ok) throw new PageRefused(outcome.refusal);
		return outcome.value.vertices.map((vertex) => storeAccessToEntry(vertex));
	}
}
