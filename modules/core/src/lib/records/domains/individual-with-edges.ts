/**
 * An individual as a view reads it: the record, the edges either way, how many edges point at it, its staleness: the latest
 * invalidation that states it stale to the reader, null where it reads as current, or why the read didn't read its staleness, and its
 * held correction, null where none holds, or why the read didn't read it. A site reading its own store and a page reading
 * what it holds return this one shape, and a site's read adds the frame of a Class or Property record, which `FramedIndividualSchema`
 * checks. The module is apart from the axioms' domain, which the refusal terms read, since an invalidation reads the refusal terms.
 */
import * as z from "zod";
import { CountedSchema } from "../../domains/hypermedia.js";
import { QuadEdgeSchema } from "../../steps/domains/quad-types.js";
import { InvalidationSchema, type TInvalidation } from "./invalidation.js";
import { RecordFrameSchema, type TRecordFrame } from "./axioms.js";
import { HeldCorrectionSchema, type THeldCorrection } from "./correction.js";
import { TaskStatesReadSchema } from "./task-state.js";

/** The name every stepper that reads a record with its edges gives the step. */
export const RECORD_READ = "getIndividualWithEdges";

/** The key under which a record of a page carries its staleness. A view reads it as a projection key, so it isn't a field of the record. */
export const STALE_FIELD = "_stale";

/** The key under which a record of a page whose read states `withEdges` carries its outgoing edges, each with the relation and the record it
 *  reaches. A view reads it as a projection key, so it isn't a field of the record. */
export const EDGES_FIELD = "_edges";

/** Why a read doesn't state a record's staleness or its held correction: it read the page's held copy, which doesn't run the read as
 *  the instance that each takes. */
export const STALENESS_UNREAD = { heldCopy: "held-copy" } as const;
export type TStalenessUnread = (typeof STALENESS_UNREAD)[keyof typeof STALENESS_UNREAD];

/** A record's staleness: the latest invalidation that states it stale to the reader, null where it reads as current, or why the read
 *  didn't read it. */
export const StalenessSchema = z.union([z.object({ invalidation: InvalidationSchema.nullable() }).strict(), z.object({ unread: z.enum(STALENESS_UNREAD) }).strict()]);
export type TStaleness = z.infer<typeof StalenessSchema>;

/** The staleness a read states: `invalidation`, or null where the record reads as current. */
export const stalenessRead = (invalidation: TInvalidation | undefined): TStaleness => ({ invalidation: invalidation ?? null });

// X-DECISION: the design states a record's correction as a plain nullable. A read states it as a union with `unread`, as `StalenessSchema`
// states a record's staleness, so a page's held copy, which doesn't read corrections, states why it holds none.
/** A record's held correction as a read states it: the correction, null where none holds or the record's type doesn't declare a claim,
 *  or why the read didn't read it. */
export const CorrectionReadSchema = z.union([z.object({ correction: HeldCorrectionSchema.nullable() }).strict(), z.object({ unread: z.enum(STALENESS_UNREAD) }).strict()]);
export type TCorrectionRead = z.infer<typeof CorrectionReadSchema>;

/** The correction a read states: `correction`, or null where none holds. */
export const correctionRead = (correction: THeldCorrection | undefined): TCorrectionRead => ({ correction: correction ?? null });

/** The key under which a record of a page whose read states `corrections` carries its held correction. A view reads it as a projection
 *  key, so it isn't a field of the record. */
export const CORRECTED_FIELD = "_corrected";

/** A record's task states as a read states them: the read of task states over the record, or why the read didn't read them. */
export const TaskStatesOfReadSchema = z.union([TaskStatesReadSchema, z.object({ unread: z.enum(STALENESS_UNREAD) }).strict()]);
export type TTaskStatesOfRead = z.infer<typeof TaskStatesOfReadSchema>;

export const IndividualWithEdgesSchema = z.object({
	vertex: z.record(z.string(), z.unknown()),
	edges: z.array(QuadEdgeSchema),
	incomingCount: CountedSchema,
	stale: StalenessSchema,
	corrected: CorrectionReadSchema,
	/** The record's task states, the prerequisites it waits for and those the store doesn't hold, as the read of task states states
	 *  them over the record, or the refusal of that read. A record whose type states no actionStatus holds no state. */
	taskStates: TaskStatesOfReadSchema,
});
export type TIndividualWithEdges = z.infer<typeof IndividualWithEdgesSchema> & { frame?: TRecordFrame };

/** The states a read of a record states beside its fields and edges. */
export const READ_STATES = ["stale", "corrected", "taskStates"] as const satisfies readonly (keyof TIndividualWithEdges)[];
export const isReadState = (key: string): key is (typeof READ_STATES)[number] => (READ_STATES as readonly string[]).includes(key);

/** An individual as a site reads it: the record, the edges either way, how many edges point at it and leave it, its staleness, its held
 *  correction, the frame of a Class or Property record, and, where the read names a format, the record as text in that format. */
export const FramedIndividualSchema = IndividualWithEdgesSchema.extend({ outgoingCount: CountedSchema, frame: RecordFrameSchema.optional(), statements: z.string().optional() });
export type TFramedIndividual = z.infer<typeof FramedIndividualSchema>;
