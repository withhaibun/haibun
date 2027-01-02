/**
 * An individual as a view reads it: the record, the edges either way, how many edges point at it, its staleness: the latest
 * invalidation that states it stale to the reader, null where it reads as current, or why the read didn't read its staleness, and its
 * held correction, null where none holds, or why the read didn't read it. A site reading its own store and a page reading
 * what it holds return this one shape, and a site's read adds the frame of a Class or Property record, which `FramedIndividualSchema`
 * checks. The module is apart from the axioms' domain, which the refusal terms read, since an invalidation reads the refusal terms.
 */
import { VERDICT } from "../../domains/protocol.js";
import * as z from "zod";
import { CountedSchema } from "../../domains/hypermedia.js";
import { QuadEdgeSchema } from "../../steps/domains/quad-types.js";
import { IndividualAddressSchema } from "../../domains/references.js";
import { InvalidationSchema, type TInvalidation } from "./invalidation.js";
import { RecordFrameSchema, type TRecordFrame } from "./axioms.js";
import { HeldCorrectionSchema, type THeldCorrection } from "./correction.js";
import { TaskStatesReadSchema } from "./task-state.js";

/** The name every stepper that reads a record with its edges gives the step. */
export const RECORD_READ = "getIndividualWithEdges";
/** The name every stepper that reads a page of records gives the step. */
export const RECORDS_READ = "graphQuery";
/** The name of the step that reads a sample of the records of each type, and how many records each type has. */
export const SAMPLE_READ = "getClusteredQuads";

/** The key under which a record of a page carries its staleness. A view reads it as a projection key, so it isn't a field of the record. */
export const STALE_FIELD = "_stale";

/** The key under which a record of a page whose read states `withEdges` carries its outgoing edges, each with the relation and the record it
 *  reaches. A view reads it as a projection key, so it isn't a field of the record. */
export const EDGES_FIELD = "_edges";

/** Why a read doesn't state a record's staleness or its held correction: it read the page's held copy, which doesn't run the read as
 *  the instance that each takes. */
export const STALENESS_UNREAD = { heldCopy: "held-copy" } as const;
export type TStalenessUnread = (typeof STALENESS_UNREAD)[keyof typeof STALENESS_UNREAD];

/** What became of a record that a stale one depends on, since the stale one was written: it was added to what that one was derived from, changed, or removed from the store or from what that one was derived from. */
export const RECORD_CHANGE = { added: "added", changed: "changed", removed: "removed" } as const;
/** A change that made a record stale: the record that was written or removed, what became of it, when, and the record it annotates, as the record that a tagging adds to a collection. */
export const RecordChangeSchema = z
	.object({ record: IndividualAddressSchema, about: IndividualAddressSchema.optional(), change: z.enum(RECORD_CHANGE), atTime: z.iso.datetime() })
	.strict();
export type TRecordChange = z.infer<typeof RecordChangeSchema>;

/** A record's staleness: the latest invalidation that states it stale to the reader, null where it reads as current, or why the read
 *  didn't read it. The read of one stale record states the changes that made it stale, the latest first; a page's read of its rows doesn't. */
export const StalenessSchema = z.union([
	z.object({ invalidation: InvalidationSchema.nullable(), changes: z.array(RecordChangeSchema).optional() }).strict(),
	z.object({ unread: z.enum(STALENESS_UNREAD) }).strict(),
]);
export type TStaleness = z.infer<typeof StalenessSchema>;

/** The staleness a read states: `invalidation`, or null where the record reads as current, with the `changes` that made it stale where the read takes them. */
export const stalenessRead = (invalidation: TInvalidation | undefined, changes?: TRecordChange[]): TStaleness => ({
	invalidation: invalidation ?? null,
	...(changes === undefined ? {} : { changes }),
});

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

/** Why a read doesn't state which models took part in a record: it read the page's held copy, or its reader can't read whether one did. */
export const DERIVATION_UNREAD = { ...STALENESS_UNREAD, unreadable: "unreadable" } as const;
export type TDerivationUnread = (typeof DERIVATION_UNREAD)[keyof typeof DERIVATION_UNREAD];

/** The verdict of whether a model took part in a record, as a read states it: proved by each influence its reader reads, by its id and its model's, refuted where the record links none, or unknown with
 *  why the read doesn't state it. */
// C-DECISION: a claim over a class expression reads the records in the open world, so it leaves a record that links no influence unknown. A store links each model that took part, so its own read refutes.
export const ModelDerivationSchema = z.discriminatedUnion("verdict", [
	z.object({ verdict: z.literal(VERDICT.proved), influences: z.array(z.object({ id: z.string(), agent: z.string() }).strict()).min(1) }).strict(),
	z.object({ verdict: z.literal(VERDICT.refuted) }).strict(),
	z.object({ verdict: z.literal(VERDICT.unknown), unread: z.enum(DERIVATION_UNREAD) }).strict(),
]);
export type TModelDerivation = z.infer<typeof ModelDerivationSchema>;

/** The key under which a record of a page whose read states `derivations` carries the models that took part in it. A view reads it as a projection key, so it isn't a field of the record. */
export const MODEL_DERIVED_FIELD = "_modelDerived";

/** A record's task states as a read states them: the read of task states over the record, or why the read didn't read them. */
export const TaskStatesOfReadSchema = z.union([TaskStatesReadSchema, z.object({ unread: z.enum(STALENESS_UNREAD) }).strict()]);
export type TTaskStatesOfRead = z.infer<typeof TaskStatesOfReadSchema>;

export const IndividualWithEdgesSchema = z.object({
	vertex: z.record(z.string(), z.unknown()),
	edges: z.array(QuadEdgeSchema),
	incomingCount: CountedSchema,
	stale: StalenessSchema,
	corrected: CorrectionReadSchema,
	modelDerived: ModelDerivationSchema,
	/** The record's task states, the prerequisites it waits for and those the store doesn't hold, as the read of task states states
	 *  them over the record, or the refusal of that read. A record whose type states no actionStatus holds no state. */
	taskStates: TaskStatesOfReadSchema,
});
export type TIndividualWithEdges = z.infer<typeof IndividualWithEdgesSchema> & { frame?: TRecordFrame };

/** The states a read of a record states beside its fields and edges. */
export const READ_STATES = ["stale", "corrected", "modelDerived", "taskStates"] as const satisfies readonly (keyof TIndividualWithEdges)[];
export const isReadState = (key: string): key is (typeof READ_STATES)[number] => (READ_STATES as readonly string[]).includes(key);

/** An individual as a site reads it: the record, the edges either way, how many edges point at it and leave it, its staleness, its held
 *  correction, the frame of a Class or Property record, and, where the read names a format, the record as text in that format. */
export const FramedIndividualSchema = IndividualWithEdgesSchema.extend({ outgoingCount: CountedSchema, frame: RecordFrameSchema.optional(), statements: z.string().optional() });
export type TFramedIndividual = z.infer<typeof FramedIndividualSchema>;
