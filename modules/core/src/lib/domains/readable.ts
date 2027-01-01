/**
 * Which stored records a read returns. This is the one place that decides it: `readableBy` decides from what bounds the caller and the
 * level the read states, and everything that holds records applies its decision, a memory store, the ring of recent accesses and a page's
 * copy of the graph through `isReadable`, and a database through one condition of its query language. An event reaches a follower by the
 * same decision.
 *
 * Two notions of a level meet here. The caller's `ceiling` is a limit, unrestricted or confidential: a caller limited to unrestricted reads the unrestricted and the disclosed
 * records, and one limited to confidential reads every record. The level a read states is a selection: the read returns the records stored at exactly that level, and at `all` the
 * records of every level within the limit.
 */
import * as z from "zod";
import {
	ACCESS_BROADEST_FIRST,
	Access,
	AccessQuery,
	VisibilitySchema,
	levelsWithin,
	statedLevel,
	type AccessLevel,
	type Visibility,
	type AccessQueryLevel,
} from "./access-levels.js";

/** A record a bound names, by its type and its id. */
export const NamedRecordSchema = z
	.object({ label: z.string().min(1), id: z.string().min(1) })
	.strict()
	.readonly();
export type TNamedRecord = z.infer<typeof NamedRecordSchema>;
/** Returns `records` as the optional field of a call, a caller or a verdict. The field is absent when `records` is undefined. */
export const recordsFields = (records: readonly TNamedRecord[] | undefined): { records?: readonly TNamedRecord[] } => (records === undefined ? {} : { records });

/** What bounds a caller's reads. `ceiling` is the broadest level it may read, and is undefined where a ceiling doesn't bound the caller.
 *  `audience`, where it is stated, is the one audience, such as a group, whose confidential records the caller reads. `reads`, where it is
 *  stated, is the types a component's delegation names, whose confidential records alone it reads. `records`, where it is stated, is the records
 *  that a delegation's target names, which the caller reads at confidential with the records they own, and no other confidential record. A store that finds
 *  an audience's records, or the records that the named ones own, in its own way names them as `A` and `R`. */
// X-DECISION: each of `audience`, `reads` and `records` narrows the confidential records a caller reads, and a caller that states several reads the records that each of them admits. None
// of them adds a record to what the ceiling reads, so a bound can't be built that reads more than the same bound without them.
export type TReadBound<A = string, R = readonly TNamedRecord[]> = { ceiling: Visibility | undefined; audience?: A; reads?: readonly string[]; records?: R };

/** What a reader receives, as a call's envelope and a refusal state it: `ceiling`, the broadest level of the records it receives, and
 *  `audience`, the one audience whose confidential records it receives, where it receives one audience's alone. */
export const ReaderLimitSchema = z.object({ ceiling: VisibilitySchema, audience: z.string().min(1).optional() }).strict();
export type TReaderLimit = z.infer<typeof ReaderLimitSchema>;
/** Returns the limit of what holds records that readers of `one` and of `other` received: the broader of the two, and at one level the audience both state. Where their audiences
 *  differ it states none, so neither audience alone receives them. */
export function limitOfBoth(one: TReaderLimit, other: TReaderLimit): TReaderLimit {
	if (one.ceiling !== other.ceiling) return one.ceiling === Access.confidential ? one : other;
	return one.audience === other.audience ? one : { ceiling: one.ceiling };
}
/** Returns the limit as a refusal states it: the level, and the audience where it has one. */
export const limitSaid = ({ ceiling, audience }: TReaderLimit): string => `${ceiling}${audience === undefined ? "" : ` within ${audience}`}`;
/** Returns the records a reader of the limit receives, as a refusal states them. */
export function receivedSaid({ ceiling, audience }: TReaderLimit): string {
	const levels = `records at ${levelsWithin(ceiling).join(", ")}`;
	return audience === undefined ? levels : `${levels}, and confidential records only from ${audience}`;
}

/** The records a read returns: every record stored at one of the levels `whole`, and, of the records stored at the level `confined` states,
 *  those posted in its `audience`, of its `types`, and named by its `records` or owned by one of them, where each is stated. */
export type TReadable<A = string, R = readonly TNamedRecord[]> = {
	readonly whole: readonly AccessLevel[];
	readonly confined?: { readonly level: AccessLevel; readonly audience?: A; readonly types?: readonly string[]; readonly records?: R };
};

/** Returns the records a caller within `bound` reads where its read states the level `stated`. An audience, a delegation's types and the records a delegation's
 *  target names confine the caller's confidential records alone, since every reader reads the unrestricted and the disclosed ones. A stated level past the
 *  ceiling returns no record. */
export function readableBy<A = string, R = readonly TNamedRecord[]>({ ceiling, audience, reads, records }: TReadBound<A, R>, stated: AccessQueryLevel): TReadable<A, R> {
	const within = ceiling === undefined ? ACCESS_BROADEST_FIRST : levelsWithin(ceiling);
	const levels = stated === AccessQuery.all ? within : within.filter((level) => level === stated);
	if ((audience === undefined && reads === undefined && records === undefined) || !levels.includes(Access.confidential)) return { whole: levels };
	const whole = levels.filter((level) => level !== Access.confidential);
	if (reads?.length === 0 || (Array.isArray(records) && records.length === 0)) return { whole };
	const confined = {
		level: Access.confidential,
		...(audience === undefined ? {} : { audience }),
		...(reads === undefined ? {} : { types: reads }),
		...(records === undefined ? {} : { records }),
	};
	return { whole, confined };
}

/** Whether a read returns every record, whatever its level, so a store applies no condition for it. */
export const readsEveryRecord = ({ whole }: TReadable<unknown, unknown>): boolean => whole.length === ACCESS_BROADEST_FIRST.length;

/** The records of a read that no audience confines. */
export type TReadableUnposted = TReadable<never>;

/** Whether a read returns the record of the type `label` stored at `level`. `posted` returns whether the read's audience holds the record, and `named` whether the record is one
 *  that the read's bound names or that one of those owns. Each is called for a record of the confined level alone. Only a read that no audience confines (`TReadableUnposted`)
 *  leaves `posted` out. A read that doesn't return every record throws where the record states no level (`statedLevel`). A record whose type isn't stated isn't returned
 *  to a read confined to types. */
// X-DECISION: a decision that isn't given `named` returns no confidential record to a read that named records confine. What holds records without stating which of them a bound names, such
// as the ring of recent accesses or a gate that compares a level alone, then returns fewer records to such a read, and never one that it doesn't name.
export function isReadable(readable: TReadableUnposted, record: { level: unknown; label?: string }): boolean;
export function isReadable(readable: TReadable<unknown, unknown>, record: { level: unknown; label?: string }, posted: () => boolean, named?: () => boolean): boolean;
export function isReadable(readable: TReadable<unknown, unknown>, record: { level: unknown; label?: string }, posted?: () => boolean, named?: () => boolean): boolean {
	if (readsEveryRecord(readable)) return true;
	const level = statedLevel(record.level);
	if (readable.whole.includes(level)) return true;
	const { confined } = readable;
	if (confined?.level !== level) return false;
	const ofTypes = confined.types === undefined || (record.label !== undefined && confined.types.includes(record.label));
	return ofTypes && (confined.audience === undefined || posted?.() === true) && (confined.records === undefined || named?.() === true);
}
