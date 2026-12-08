/**
 * A queue of records, each a schema.org Action that a ticker attempts. A record is potential until an attempt is due, active while
 * one attempt holds it, and completed or failed once its attempts end. A record states how many attempts it took and when its next
 * attempt is due, so a reader of the store sees each record's state, and a process that starts again attempts what was due.
 */
import * as z from "zod";
import { LinkRelations } from "../../domains/resources.js";
import { PersistedVertexSchema } from "../../domains/resource-identity.js";
import {
	REFUSAL_TERMS,
	SCHEMA_ACTIVE_ACTION_STATUS,
	SCHEMA_COMPLETED_ACTION_STATUS,
	SCHEMA_FAILED_ACTION_STATUS,
	SCHEMA_POTENTIAL_ACTION_STATUS,
	SCHEMA_SCHEDULED_TIME,
} from "../../domains/vocabularies.js";
import type { TBackoff, TTogether } from "../../domains/pacing.js";
import { RefusalCauseSchema, type TRefusalCause } from "../../domains/refusal.js";
import { RemedySchema, type TRemedy } from "../../transport/domains/rpc-wire.js";
import type { TSearchCondition } from "../../steps/domains/quad-types.js";

/** How a queued record stands: potential until an attempt holds it, active while one does, and completed or failed once its attempts
 *  end. */
export const QUEUED_STATUS = {
	potential: SCHEMA_POTENTIAL_ACTION_STATUS,
	active: SCHEMA_ACTIVE_ACTION_STATUS,
	completed: SCHEMA_COMPLETED_ACTION_STATUS,
	failed: SCHEMA_FAILED_ACTION_STATUS,
} as const;
export type TQueuedStatus = (typeof QUEUED_STATUS)[keyof typeof QUEUED_STATUS];

/** The field a queue reads its due records by, the earliest first: when each one's next attempt is due, when an active one's hold
 *  ends, or when an ended one's last attempt began. */
export const QUEUE_ORDER = "scheduledTime";

/** The field that states how a queued record stands. */
export const QUEUE_STATUS_FIELD = "actionStatus";

/** The fields of a queued record that is due at `now` and that no attempt has held. */
export const dueAt = (now: Date) => ({ [QUEUE_STATUS_FIELD]: QUEUED_STATUS.potential, attempts: 0, [QUEUE_ORDER]: now.toISOString() });
/** The fields that make a queued record the store holds due again at `now`: a null removes the end of its last attempt, so a record is
 *  never scheduled after it ended. */
export const dueAgainAt = (now: Date) => ({ ...dueAt(now), endedAtTime: null });

/** The fields of a queued record, which its type's schema extends. */
export const QueuedFields = {
	id: z.string(),
	/** The level the record is held at, which each write of the record's attempts states again. */
	accessLevel: PersistedVertexSchema.shape.accessLevel,
	[QUEUE_STATUS_FIELD]: z.enum(QUEUED_STATUS),
	/** How many attempts held the record. An attempt counts as it begins, so a process that ends during one counts it. */
	attempts: z.number().int().nonnegative(),
	/** When the next attempt is due; while the record is active, when the attempt's hold on it ends; once it ended, when its last attempt
	 *  began, so it is never later than `endedAtTime`. */
	[QUEUE_ORDER]: z.iso.datetime(),
	/** What the latest attempt that didn't complete returned: a failure's message, or the text of a refusal's cause and remedy. */
	error: z.string().optional(),
	/** The cause of the refusal the latest attempt that didn't complete returned. Absent where that attempt failed without a refusal. */
	refused: RefusalCauseSchema.optional(),
	/** What a person does about that refusal. A queued record states it with `refused`, or states neither. */
	remedy: RemedySchema.optional(),
	endedAtTime: z.iso.datetime().optional(),
};

/** Whether a queued record states a refusal's cause and its remedy together, or neither. */
const refusalStatedWhole = (queued: { readonly refused?: unknown; readonly remedy?: unknown }): boolean => (queued.refused === undefined) === (queued.remedy === undefined);
/** The check each schema that spreads `QueuedFields` applies, as `schema.refine(...QUEUED_REFUSAL_CHECK)`: a queued record states the
 *  cause of a refusal and its remedy together, or neither. */
export const QUEUED_REFUSAL_CHECK = [refusalStatedWhole, { message: "a queued record states the cause of a refusal and its remedy together, or neither" }] as const;

const QueuedSchema = z.object(QueuedFields).refine(...QUEUED_REFUSAL_CHECK);
export type TQueued = z.infer<typeof QueuedSchema>;

/** The properties of a queued record's fields, which its type's topology states. */
export const QUEUED_PROPERTIES = {
	id: LinkRelations.IDENTIFIER.rel,
	[QUEUE_STATUS_FIELD]: LinkRelations.ACTION_STATUS.rel,
	attempts: LinkRelations.TAG.rel,
	[QUEUE_ORDER]: { rel: LinkRelations.STARTED_AT_TIME.rel, iri: SCHEMA_SCHEDULED_TIME },
	error: LinkRelations.ERROR.rel,
	refused: { rel: LinkRelations.VALUE.rel, iri: REFUSAL_TERMS.refused },
	remedy: { rel: LinkRelations.VALUE.rel, iri: REFUSAL_TERMS.remedy },
	endedAtTime: LinkRelations.ENDED_AT_TIME.rel,
} as const;

/** The column of a queue's type that orders its due records. */
export const QUEUED_SORT_COLUMNS = { [QUEUE_ORDER]: "TIMESTAMPTZ" } as const;

/** A queue: the type of its records, how many it reads at once, how many attempts run at once in all and for one key, how long an
 *  attempt holds its record, how many attempts a record takes before it fails, and the wait before each attempt after a failed one.
 *  A queue whose records are wholes and parts names the field of a part that holds the id of its whole: a whole waits as potential
 *  while a part is potential or active, and completes once each part has ended. */
export type TQueue<T extends TQueued> = {
	readonly label: string;
	readonly parse: (vertex: unknown) => T;
	readonly batch: number;
	readonly together: TTogether<T>;
	readonly holdMs: number;
	readonly attempts: number;
	readonly retry: TBackoff;
	readonly parts?: { readonly partOf: string };
	readonly filters?: readonly TSearchCondition[];
};

/** How one attempt ended: complete, with fields to write on its record, or not complete, with a retry decision and optional earliest
 *  retry time. An attempt that didn't complete states a refusal, as its cause and its remedy, or a failure that isn't a refusal, as
 *  its message, as a host's response to a call it didn't serve does (`RpcRefusalSchema`). */
export type TAttemptResult =
	| { readonly completed: true; readonly fields?: Readonly<Record<string, unknown>> }
	| { readonly completed: false; readonly refused: TRefusalCause; readonly remedy: TRemedy; readonly again: boolean; readonly notBefore?: Date }
	| { readonly completed: false; readonly error: string; readonly again: boolean; readonly notBefore?: Date };

/** How one attempt ended:
 *  - completed;
 *  - not completed, with what it returned and whether a later attempt may complete, at the earliest at `notBefore`;
 *  - continued, where the attempt did part of its work and the rest is due at once, which doesn't count as an attempt;
 *  - awaiting its parts, where a whole's parts are written, so the whole completes once each has ended, which doesn't count either.
 *  A completed, continued or awaiting outcome may state fields to write with its status. */
export type TAttemptOutcome =
	| TAttemptResult
	| { readonly completed: false; readonly continues: true; readonly fields?: Readonly<Record<string, unknown>> }
	| { readonly completed: false; readonly awaitsParts: true; readonly fields?: Readonly<Record<string, unknown>> };

/** What one tick of a queue did: how many records it attempted, how many of them completed, failed, are due again, continued or
 *  await their parts, and how many outcomes another hold superseded, since the record's hold ended before its attempt did. */
export type TQueueTick = { attempted: number; completed: number; failed: number; again: number; continued: number; awaiting: number; superseded: number };
