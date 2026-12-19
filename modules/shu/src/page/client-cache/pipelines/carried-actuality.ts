/**
 * An actuality carried in a page rather than read from a site: the standalone report embeds the graph of the actuality feature it
 * reports, and this fills a memory-backed graph with it at boot. Every view then reads actuality through the same window
 * as a live one, so a report adds a store rather than a second read path: the device's graph over quads held in memory.
 *
 * Memory, not IndexedDB: a report is opened from a file, where every report shares one origin, so a report that held its
 * actuality on the device would mix it with the next report's.
 */
import type { TReadDeclarations } from "@haibun/core/lib/records/derivations/read-records.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TCachePayload } from "../../../domains/hydration.js";
import { CACHE_SHAPE, GRAPH_BOUND, type TCachedGraph, type TDeviceStore } from "../ports.js";
import { DeviceGraph } from "./device-graph.js";
import { MemoryQuads } from "./memory-quads.js";

/** What reading a carried actuality installs: a device store held in memory, the graph the page reads, and the actuality feature it
 *  reads; and the declarations of the types whose records the graph reads. */
type TCarriedScope = {
	installDeviceStore: () => TDeviceStore;
	installGraph: (graph: TCachedGraph) => void;
	readActuality: (actualityFeature: string) => void;
	declarations: () => TReadDeclarations;
};

/** Returns what a report carries of an actuality: its actuality feature, the site's registry as it stood, and the graph actuality wrote,
 *  in the shape this build reads. */
export const carriedActuality = (actualityFeature: string, registry: unknown, quads: TQuad[]): TCachePayload => ({
	shape: CACHE_SHAPE,
	actuality: actualityFeature,
	registry,
	quads,
});

/** The refusal of a report whose actuality is stored in a format this build of the page doesn't read. */
export const unreadShapeRefusal = (shape: string, readable: string): string =>
	`this report's actuality is stored in the format ${shape}, but this build of the page reads only ${readable}`;

/** Fills a memory-backed graph with a report's actuality, and reads that actuality feature from then. */
export async function readCarriedActuality(scope: TCarriedScope, cache: TCachePayload): Promise<void> {
	if (cache.shape !== CACHE_SHAPE) throw new Error(unreadShapeRefusal(cache.shape, CACHE_SHAPE));
	const store = scope.installDeviceStore();
	if (cache.registry !== undefined) await store.setRegistry(cache.registry);
	const graph = new DeviceGraph(new MemoryQuads(cache.actuality, GRAPH_BOUND), scope.declarations);
	if (cache.quads.length) await graph.setMany(cache.quads);
	scope.installGraph(graph);
	// The actuality this page carries is the actuality it reads: a site doesn't record another one.
	scope.readActuality(cache.actuality);
}
