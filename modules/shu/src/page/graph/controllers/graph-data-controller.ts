/**
 * A graph view's data: the snapshot of its scope, read through the snapshot pipeline and extended by the live stream,
 * and the neighbourhood of a record a reader chooses (CA3D7).
 */
import { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { pageBound, type TQuad } from "@haibun/core/lib/quad-types.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordOfAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { windowAt } from "../../derivations/page-window.js";
import { pageClock, pageConduit, registryScope } from "../../root.js";
import { pageGraphSnapshots } from "../root.js";
import { readSteps } from "../../pipelines/read-steps.js";
import { readSnapshot } from "../pipelines/snapshot.js";
import { INCOMING_LIMIT, neighbourhoodOf } from "../derivations/neighbourhood.js";
import { mergeAt } from "../derivations/snapshot-merge.js";
import { DEFAULT_PER_TYPE_LIMIT, type TDrawnPart, type TGraphSnapshot, type TNarrowing, type TReadSnapshot } from "../domains/snapshot.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { pageOrigin } from "../../controllers/route-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { incomingEdges, readIndividual, readsIncoming, heldSelectedRecords } from "../../controllers/read-controller.js";
import { cachedGraph } from "../../client-cache/controllers/device-controller.js";
import { holdServedOnDevice } from "../../client-cache/controllers/held-actualities-controller.js";
import { carriedProducts } from "../../controllers/hydration-controller.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";

/** Returns the record that `address` is of, where this page's instance serves it and the catalog declares its type. */
function recordAt(address: string): TRecordName | undefined {
	const named = recordOfAddress(recordsAt(pageOrigin()), address);
	const label = named === undefined ? undefined : catalog().labels.find((each) => each.toLowerCase() === named.lowerLabel);
	return named === undefined || label === undefined ? undefined : { label, id: named.id };
}

const model = (perTypeLimit: number): QuadGraphModel =>
	new QuadGraphModel(
		perTypeLimit,
		(label) => catalog().type(label)?.properties,
		(label) => catalog().type(label)?.titledBy,
		(label) => catalog().type(label)?.ownedEdges ?? new Set(),
		recordAt,
	);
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

	/** Read the scope's snapshot again, at `perTypeLimit`, of `types` or of every type, the records `narrowing` selects: of each type its queries name, and in its
	 *  window of time. `reading` draws each part the read returns before its last, and its signal ends the read. */
	readSnapshot(perTypeLimit: number, types: readonly string[] | undefined, narrowing: TNarrowing, reading: { drawn: TDrawnPart; signal: AbortSignal }): Promise<TReadSnapshot> {
		const [accessLevel, window] = [appAccessLevel(), narrowing.pageWindow === undefined ? undefined : windowAt(narrowing.pageWindow, pageClock().now())];
		const scope = {
			steps: () => readSteps(registryScope()),
			conduit: pageConduit,
			carried: carriedProducts,
			held: cachedGraph,
			model,
			accessLevel,
			window,
			heldSelected: (queries: Readonly<Record<string, string>>) => heldSelectedRecords({ accessLevel, window, queries }),
		};
		return readSnapshot(scope, pageGraphSnapshots(), { scope: this.scope(), perTypeLimit, types, ...narrowing, ...reading });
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
}
