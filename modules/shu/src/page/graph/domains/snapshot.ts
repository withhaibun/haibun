/**
 * The graph snapshot's vocabulary: the per-type sample's limits, the snapshot a scope holds, and the view context that
 * travels beside it.
 */
import type * as z from "zod";
import { ClusteredQuadsSchema, type TClusteredQuads, type TQuad } from "@haibun/core/lib/quad-types.js";
import type { TPageWindow } from "../../domains/page-window.js";
import { TaskStatesReadSchema, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";

/** The per-type sample a snapshot reads where a view hasn't chosen one, and the first part of a larger one. */
export const DEFAULT_PER_TYPE_LIMIT = 100;
/** Ceiling for the per-type sample, everywhere the limit can be set (the filter slider AND the +N-more cluster expand), so a path can't silently inflate the limit past what the slider expresses. */
export const MAX_PER_TYPE_LIMIT = 1000;

// C-DECISION: a part holds what a page parses, merges and draws within a tenth of a second, so a reader's act is answered between two parts.
/** The most records, of every type together, in a part of a snapshot after its first. */
export const PART_RECORDS = 2_000;

/** The part of a snapshot a read asks for: the records of each type it holds at most, after how many of each, and the types, every one where it names none. */
export type TSnapshotPart = { perTypeLimit: number; offset: number; types: readonly string[] | undefined };

/** The client-held graph snapshot is the wire shape (quads, clusters and the responding site), so the shapes don't drift. */
export type TGraphSnapshot = TClusteredQuads;

/** The step that reads the site's clustered sample, by whose method a report carries the task states of the sample it holds. */
export const CLUSTERED_READ = "getClusteredQuads";

/** The clustered sample as the site serves it, with the task states of each sampled record of a type that states actionStatus, read in
 *  one bounded read, or that read's refusal. */
export const ServedSnapshotSchema = ClusteredQuadsSchema.extend({ taskStates: TaskStatesReadSchema });
/** What a report carries of the clustered read's products: the task states of every record of its graph. */
export const CarriedSnapshotSchema = ServedSnapshotSchema.pick({ taskStates: true });
export type TCarriedSnapshot = z.infer<typeof CarriedSnapshotSchema>;

/** A snapshot a view reads, with the task states the site read with it, or that a report carries for the graph it holds. */
export type TReadSnapshot = TGraphSnapshot & { taskStates?: TTaskStatesRead };

/** Draws the parts of a snapshot read so far, with their task states, and resolves once they are drawn. */
export type TDrawnPart = (taskStates: TTaskStatesRead | undefined) => Promise<void>;

/** What a read narrows a scope's records by: the query of each type it narrows to the records it selects, by the type, and the window of time as the page states it,
 *  undefined for the records of every time. */
export type TNarrowing = { queries: Readonly<Record<string, string>>; pageWindow: TPageWindow | undefined };

/** What a snapshot that holds `held` takes of the `quads` the page merges, given what its read narrowed it by and the keys of the records a reader
 *  revealed in it (`subjectKey`), whether the quads leave it behind the store, and the keys of the records they state at a level its read doesn't return. */
export type TMergeRule = (
	held: readonly TQuad[],
	quads: readonly TQuad[],
	read: TNarrowing & { pinned: ReadonlySet<string> },
) => { taken: TQuad[]; behind: boolean; moved: ReadonlySet<string> };
