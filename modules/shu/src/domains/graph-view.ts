/**
 * What a graph view shows, as a read of its axioms takes it, and the axioms of what it shows beside the view they state. The
 * axioms pane holds both, so it reads the same view again in another format, and the graph view's DL mode maps them onto its
 * scene.
 */
import * as z from "zod";
import { AccessQuery, AccessQueryLevelSchema, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { GraphAxiomsSchema } from "@haibun/core/lib/records/domains/axioms.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { TimeWindowSchema, type TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";

/** The records a clustered sample selects: those stored at exactly `accessLevel`, or at every level its caller reads where it doesn't state
 *  one, those `window` holds where it states one, and of each type `queries` names, those its class expression selects, in Manchester syntax. */
// C-DECISION: the level is a field of the selection, as it is of a graph query, and not a slot of the step's pattern: `reading at` states the limit of
// a call's reads, and this states which of the records within that limit the sample holds.
export const SampleSelectionSchema = z
	.object({ accessLevel: AccessQueryLevelSchema.optional(), queries: z.record(z.string(), z.string()).optional(), window: TimeWindowSchema.optional() })
	.strict();
export type TSampleSelection = z.infer<typeof SampleSelectionSchema>;

/** Returns the argument of a clustered read that selects the records stored at `accessLevel`, those `window` holds where the read has one, and of each type
 *  `queries` names those its class expression selects, or no argument where every record is selected. */
export function sampleSelecting(accessLevel: AccessQueryLevel, queries: Readonly<Record<string, string>>, window?: TTimeWindow): { selection?: TSampleSelection } {
	const selection = { ...(accessLevel === AccessQuery.all ? {} : { accessLevel }), ...(Object.keys(queries).length === 0 ? {} : { queries }), ...(window && { window }) };
	return Object.keys(selection).length === 0 ? {} : { selection };
}

/** What a graph view shows: the records of each type it reads at a query level and in its window of time, where it has one, the reader's choice of each type it shows or
 *  hides, the predicates whose edges it hides, whether it prunes the nodes an edge doesn't connect, and the moment its time cursor
 *  stands at where it doesn't show the live edge. */
export const GraphViewSchema = z
	.object({
		perTypeLimit: z.number().int(),
		accessLevel: AccessQueryLevelSchema,
		window: TimeWindowSchema.optional(),
		overrides: z.record(z.string(), z.boolean()),
		hiddenPredicates: z.array(z.string()),
		prune: z.boolean(),
		timeCursor: z.number().optional(),
	})
	.strict();
export type TGraphView = z.infer<typeof GraphViewSchema>;

/** The axioms of what a graph view shows, and the view they state as `graphView`: what `show axioms of {view}` returns. A domain that
 *  declares a component carries the hypermedia markers `id` and `view` on its products, so the view takes a name of its own. */
export const ViewAxiomsSchema = z.object({ ...GraphAxiomsSchema.shape, graphView: GraphViewSchema }).strict();
export type TViewAxioms = z.infer<typeof ViewAxiomsSchema>;
/** The same axioms and view as a step's products carry them, beside hypermedia markers that a reader doesn't read. */
export const ViewAxiomsProductsSchema = z.object(ViewAxiomsSchema.shape);

/** The records a view presents, by type and id. */
export const PresentedRecordsSchema = z
	.object({
		records: z
			.array(z.object({ label: z.string(), id: z.string() }).strict())
			.min(1)
			.max(MAX_PAGE_ROWS),
	})
	.strict();
export type TPresentedRecords = z.infer<typeof PresentedRecordsSchema>;

/** The axioms of the records a view presents, beside those records as `presented`. */
export const RecordsAxiomsSchema = z.object({ ...GraphAxiomsSchema.shape, presented: PresentedRecordsSchema }).strict();
export type TRecordsAxioms = z.infer<typeof RecordsAxiomsSchema>;
/** The same axioms and records as a step's products carry them, beside hypermedia markers that a reader doesn't read. */
export const RecordsAxiomsProductsSchema = z.object(RecordsAxiomsSchema.shape);

/** What a view shows, whose axioms `show axioms of {view}` states: what a graph view reads, or the records any view presents. */
export const ViewShownSchema = z.union([GraphViewSchema, PresentedRecordsSchema]);
/** The axioms of what a view shows, beside the graph view or the records they state. */
export const ShownAxiomsSchema = z.union([ViewAxiomsSchema, RecordsAxiomsSchema]);
