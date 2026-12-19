/**
 * The source formats a graph view reads its graph as. Each is a step that returns the graph's axioms (GraphAxiomsSchema):
 * its text, a summary of its kinds, and its frames with the statement and record behind each. A format is data, so a format
 * another stepper returns plugs in as an entry here, and the source pane reads it unchanged.
 */
import { RPC_METHOD } from "../../../domains/elements.js";
export const SOURCE_FORMATS = [{ id: "manchester", label: "Manchester", step: RPC_METHOD.SHOW_AXIOMS, extension: "omn" }] as const;
export type TSourceFormat = (typeof SOURCE_FORMATS)[number];
export const SOURCE_FORMAT_IDS = SOURCE_FORMATS.map(({ id }) => id) as [TSourceFormat["id"], ...TSourceFormat["id"][]];

/** The format `id` names. Throws for an id the catalog doesn't hold, which a persisted choice of a removed format would be. */
export function sourceFormat(id: string): TSourceFormat {
	const format = SOURCE_FORMATS.find((one) => one.id === id);
	if (format === undefined) throw new Error(`"${id}" isn't a source format the graph offers. Choose one of ${SOURCE_FORMAT_IDS.join(", ")}.`);
	return format;
}
