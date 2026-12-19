/**
 * The records of what happened to other records: a Reading of a text with the statements it made, and a Revision that holds the
 * earlier state of an edited part.
 */
import * as z from "zod";
import { PersistedVertexSchema } from "./resource-identity.js";
import { LinkRelations } from "./link-relations.js";

/** One reading: what it read, when, in which step, and the statements it made. */
export const ReadingSchema = PersistedVertexSchema.extend({
	id: z.string(),
	generatedAtTime: z.string(),
	seqPath: z.string().optional(),
	/** Each statement this reading asserted. A later reading retracts these statements. See `TStatedRecord`. */
	stated: z.array(z.string()),
});
export type TReading = z.infer<typeof ReadingSchema>;

export const RevisionSchema = PersistedVertexSchema.extend({
	id: z.string(),
	generatedAtTime: z.string(),
	/** The part's fields as the store held them before the edit, as JSON. */
	fields: z.string(),
});
export type TRevision = z.infer<typeof RevisionSchema>;

/** One record per statement a reading made: an edge it stated, an individual it wrote, or a reference it wrote in place of a record
 *  the store didn't hold, with the record of the document that declares it where the text's link names one (`isDefinedBy`). A later reading of the same source reads these records back to undo the reading, and a lookup reads them to
 *  find the reading that stated an edge. */
export const StatedRecordSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("edge"), s: z.string(), sLabel: z.string(), rel: z.string(), o: z.string(), oLabel: z.string() }),
	z.object({ kind: z.literal("individual"), label: z.string(), id: z.string() }),
	z.object({ kind: z.literal("reference"), label: z.string(), id: z.string(), [LinkRelations.IS_DEFINED_BY.rel]: z.object({ label: z.string(), id: z.string() }).optional() }),
]);
export type TStatedRecord = z.infer<typeof StatedRecordSchema>;
