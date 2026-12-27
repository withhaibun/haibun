/**
 * The source formats a graph view reads its graph as. Each is a step that returns the graph's axioms (GraphAxiomsSchema):
 * its text, a summary of its kinds, and its frames with the statement and record behind each. A format is data, so a format
 * another stepper returns plugs in as an entry here, and the source pane reads it unchanged.
 */
import * as z from "zod";
import { GraphAxiomsSchema } from "@haibun/core/lib/records/domains/axioms.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { DerivationCallSchema } from "@haibun/logic/domains/logic.js";
import { RPC_METHOD } from "../../../domains/elements.js";
import { GraphViewSchema } from "../../../domains/graph-view.js";

export const SOURCE_FORMATS = [{ id: "manchester", label: "Manchester", step: RPC_METHOD.SHOW_AXIOMS, extension: "omn" }] as const;
export type TSourceFormat = (typeof SOURCE_FORMATS)[number];
export const SOURCE_FORMAT_IDS = SOURCE_FORMATS.map(({ id }) => id) as [TSourceFormat["id"], ...TSourceFormat["id"][]];

/** The format `id` names. Throws for an id the catalog doesn't hold, which a persisted choice of a removed format would be. */
export function sourceFormat(id: string): TSourceFormat {
	const format = SOURCE_FORMATS.find((one) => one.id === id);
	if (format === undefined) throw new Error(`"${id}" isn't a source format the graph offers. Choose one of ${SOURCE_FORMAT_IDS.join(", ")}.`);
	return format;
}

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
