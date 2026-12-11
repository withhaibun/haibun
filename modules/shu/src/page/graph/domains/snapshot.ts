/**
 * The graph snapshot's vocabulary: the per-type sample's limits, the snapshot a scope holds, and the view context that
 * travels beside it.
 */
import type * as z from "zod";
import { ClusteredQuadsSchema, type TClusteredQuads } from "@haibun/core/lib/quad-types.js";
import { TaskStatesReadSchema, type TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";

/** The per-type sample a snapshot reads where a view hasn't chosen one. */
export const DEFAULT_PER_TYPE_LIMIT = 100;
/** Ceiling for the per-type sample, everywhere the limit can be set (the filter slider AND the +N-more cluster expand), so a path can't silently inflate the limit past what the slider expresses. */
export const MAX_PER_TYPE_LIMIT = 1000;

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

/** Which column has keyboard and actions focus, shared by every view so a view lays itself out for off-screen sync. */
export type TViewContext = { activeViewId: string | null };

/** Fired after a scope's snapshot or the shared view context changes. */
export type TSnapshotListener = (snapshot: TGraphSnapshot | null, context: TViewContext) => void;

/** What a snapshot was read under: the per-type limit, the types, the class expression of each type whose sample the query selects (one JSON text, in the types' order), and the visibility ceiling. A change of any reads it again. */
export type TSnapshotKey = { perTypeLimit: number; types: string; accessLevel: string; queries: string };
