/**
 * A queue of records, each a schema.org Action that a ticker attempts. A record is potential until an attempt is due, active while
 * one attempt holds it, and completed or failed once its attempts end. A record states how many attempts it took and when its next
 * attempt is due, so a reader of the store sees each record's state, and a process that starts again attempts what was due.
 */
import { z } from "zod";
import { LinkRelations } from "../../domains/resources.js";
import {
	SCHEMA_ACTIVE_ACTION_STATUS,
	SCHEMA_COMPLETED_ACTION_STATUS,
	SCHEMA_FAILED_ACTION_STATUS,
	SCHEMA_POTENTIAL_ACTION_STATUS,
	SCHEMA_SCHEDULED_TIME,
} from "../../domains/vocabularies.js";
import type { TBackoff, TTogether } from "../../domains/pacing.js";
import type { TUnitWrite } from "./unit.js";

/** How a queued record stands: potential until an attempt holds it, active while one does, and completed or failed once its attempts
 *  end. */
export const QUEUED_STATUS = {
	potential: SCHEMA_POTENTIAL_ACTION_STATUS,
	active: SCHEMA_ACTIVE_ACTION_STATUS,
	completed: SCHEMA_COMPLETED_ACTION_STATUS,
	failed: SCHEMA_FAILED_ACTION_STATUS,
} as const;
export type TQueuedStatus = (typeof QUEUED_STATUS)[keyof typeof QUEUED_STATUS];

/** The field a queue reads its due records by, the earliest first: when each one's next attempt is due, or when an active one's hold
 *  ends. */
export const QUEUE_ORDER = "scheduledTime";

/** The field that states how a queued record stands. */
export const QUEUE_STATUS_FIELD = "actionStatus";

/** The fields of a queued record, which its type's schema extends. */
export const QueuedFields = {
	id: z.string(),
	[QUEUE_STATUS_FIELD]: z.enum(QUEUED_STATUS),
	/** How many attempts held the record. An attempt counts as it begins, so a process that ends during one counts it. */
	attempts: z.number().int().nonnegative(),
	/** When the next attempt is due, or, while the record is active, when the attempt's hold on it ends. */
	[QUEUE_ORDER]: z.iso.datetime(),
	/** What the latest attempt that didn't complete returned. */
	error: z.string().optional(),
	endedAtTime: z.iso.datetime().optional(),
};
const QueuedSchema = z.object(QueuedFields);
export type TQueued = z.infer<typeof QueuedSchema>;

/** The properties of a queued record's fields, which its type's topology states. */
export const QUEUED_PROPERTIES = {
	id: LinkRelations.IDENTIFIER.rel,
	[QUEUE_STATUS_FIELD]: LinkRelations.ACTION_STATUS.rel,
	attempts: LinkRelations.TAG.rel,
	[QUEUE_ORDER]: { rel: LinkRelations.STARTED_AT_TIME.rel, iri: SCHEMA_SCHEDULED_TIME },
	error: LinkRelations.ERROR.rel,
	endedAtTime: LinkRelations.ENDED_AT_TIME.rel,
} as const;

/** The column of a queue's type that orders its due records. */
export const QUEUED_SORT_COLUMNS = { [QUEUE_ORDER]: "TIMESTAMPTZ" } as const;

/** A queue: the type of its records, how many it reads at once, how many attempts run at once in all and for one key, how long an
 *  attempt holds its record, how many attempts a record takes before it fails, and the wait before each attempt after a failed one. */
export type TQueue<T extends TQueued> = {
	readonly label: string;
	readonly parse: (vertex: unknown) => T;
	readonly batch: number;
	readonly together: TTogether<T>;
	readonly holdMs: number;
	readonly attempts: number;
	readonly retry: TBackoff;
};

/** How one attempt ended: completed, or what it returned and whether a later attempt may complete, at the earliest at `notBefore`.
 *  `with` holds the units the attempt writes, which the queue writes with the record's outcome in one batch. */
export type TAttemptOutcome = { readonly with?: readonly TUnitWrite[] } & (
	| { readonly completed: true }
	| { readonly completed: false; readonly error: string; readonly again: boolean; readonly notBefore?: Date }
);

/** What one tick of a queue did: how many records it attempted, and how many of them completed, failed, or are due again. */
export type TQueueTick = { attempted: number; completed: number; failed: number; again: number };
