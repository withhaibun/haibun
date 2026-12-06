/**
 * An individual as a view reads it: the record, the edges either way, how many edges point at it, and its staleness: the latest
 * invalidation that states it stale to the reader, null where it reads as current, or why the read didn't read its staleness. A site reading its own store and a page reading
 * what it holds return this one shape, and a site's read adds the frame of a Class or Property record, which `FramedIndividualSchema`
 * checks. The module is apart from the axioms' domain, which the refusal terms read, since an invalidation reads the refusal terms.
 */
import * as z from "zod";
import { CountedSchema } from "../../domains/hypermedia.js";
import { QuadEdgeSchema } from "../../steps/domains/quad-types.js";
import { InvalidationSchema, type TInvalidation } from "./invalidation.js";
import { RecordFrameSchema, type TRecordFrame } from "./axioms.js";

/** The key under which a record of a page carries its staleness. A view reads it as a projection key, so it isn't a field of the record. */
export const STALE_FIELD = "_stale";

/** Why a read doesn't state a record's staleness: it read the page's held copy, which doesn't run the read as the instance that
 *  staleness takes. */
export const STALENESS_UNREAD = { heldCopy: "held-copy" } as const;
export type TStalenessUnread = (typeof STALENESS_UNREAD)[keyof typeof STALENESS_UNREAD];

/** A record's staleness: the latest invalidation that states it stale to the reader, null where it reads as current, or why the read
 *  didn't read it. */
export const StalenessSchema = z.union([z.object({ invalidation: InvalidationSchema.nullable() }).strict(), z.object({ unread: z.enum(STALENESS_UNREAD) }).strict()]);
export type TStaleness = z.infer<typeof StalenessSchema>;

/** The staleness a read states: `invalidation`, or null where the record reads as current. */
export const stalenessRead = (invalidation: TInvalidation | undefined): TStaleness => ({ invalidation: invalidation ?? null });

export const IndividualWithEdgesSchema = z.object({
	vertex: z.record(z.string(), z.unknown()),
	edges: z.array(QuadEdgeSchema),
	incomingCount: CountedSchema,
	stale: StalenessSchema,
});
export type TIndividualWithEdges = z.infer<typeof IndividualWithEdgesSchema> & { frame?: TRecordFrame };

/** An individual as a site reads it: the record, the edges either way, how many edges point at it, its staleness, and the frame of a Class or Property record. */
export const FramedIndividualSchema = IndividualWithEdgesSchema.extend({ frame: RecordFrameSchema.optional() });
