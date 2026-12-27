/**
 * The source format a graph view reads its graph as: a step that returns the graph's axioms (GraphAxiomsSchema), its text, a summary of its kinds,
 * and its frames with the statement and record behind each.
 */
import * as z from "zod";
import { GraphAxiomsSchema } from "@haibun/core/lib/records/domains/axioms.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { DerivationCallSchema } from "@haibun/logic/domains/logic.js";
import { RPC_METHOD } from "../../../domains/elements.js";
import { GraphViewSchema } from "../../../domains/graph-view.js";

/** The format a graph view and the axioms pane read a graph's axioms in. */
export const AXIOMS_FORMAT = { label: "Manchester", step: RPC_METHOD.SHOW_AXIOMS, extension: "omn" } as const;

/** The axioms the pane shows, and the view they state where they state one. */
export const PaneAxiomsSchema = z.object({ ...GraphAxiomsSchema.shape, graphView: GraphViewSchema.optional() });
export type TPaneAxioms = z.output<typeof PaneAxiomsSchema>;
/** The axioms the pane is given, the view they state, and the frame it opens at first. A step's products carry hypermedia markers
 *  and the fields of their own domain beside them, which the pane doesn't read. */
export const GivenAxiomsSchema = PaneAxiomsSchema.extend({
	line: z.string().optional(),
	calls: z.array(DerivationCallSchema).optional(),
	selection: z.object({ key: z.string(), predicate: z.string(), declaredBy: DomainKeySchema }).optional(),
});
export type TGivenAxioms = z.output<typeof GivenAxiomsSchema>;
