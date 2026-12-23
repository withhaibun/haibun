/**
 * The actualities the device holds, as the client cache view and the readings of actuality use them: the list a reader
 * chooses from, the deletion of one, the reading of one, and the write of what a window read, which deletes the oldest
 * where the device is full.
 */
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { deviceReport } from "../root.js";
import * as Actualities from "../pipelines/actualities.js";
import { heldGraphs, readActualityFeature, readHeldGraph, readingActualityFeature, readsHeldGraph, servedGraph } from "./device-controller.js";

export { FEATURES_READ, type THeldActuality } from "../pipelines/actualities.js";

/** The actualities this device holds, newest first, each named by the features it ran. */
export const actualitiesHeld = async (): Promise<Actualities.THeldActuality[]> => Actualities.actualitiesHeld(await heldGraphs());

/** Deletes what this device holds of one actuality, and returns how many records went. */
export const deleteActuality = (held: Actualities.THeldActuality): Promise<number> => Actualities.deleteActuality(held);

/** Reads a held actuality from its newest actuality feature, `newest`, in the graph of its records. */
export function readHeldActuality({ graph }: Actualities.THeldActuality, newest: string): void {
	readHeldGraph(graph.store);
	readActualityFeature(newest);
}

/** What holding records on this device reads and writes. */
const holding = { held: heldGraphs, served: servedGraph, reading: readingActualityFeature, report: deviceReport };

/** Holds records the site sent as they were written, which belong to the actuality it serves, whichever one the page reads. */
export const holdServedOnDevice = (quads: TQuad[]): Promise<void> => Actualities.holdOnDevice({ ...holding, readsHeld: () => false }, quads);

/** Holds what a window read on this device, in one write, deleting the oldest actuality the reader isn't reading where the
 *  device is full. A window read from another graph the device holds isn't written again. */
export const holdOnDevice = (quads: TQuad[]): Promise<void> => Actualities.holdOnDevice({ ...holding, readsHeld: readsHeldGraph }, quads);
