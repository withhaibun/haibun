/**
 * Which stored records a read returns. This is the one place that decides it: `readableBy` decides from what bounds the caller and the
 * level the read states, and everything that holds records applies its decision, a memory store, the ring of recent accesses and a page's
 * copy of the graph through `isReadable`, and a database through one condition of its query language. An event reaches a follower by the
 * same decision.
 *
 * Two notions of a level meet here. The caller's `ceiling` is a limit, public or private: a caller limited to public reads the public and the opened
 * records, and one limited to private reads every record. The level a read states is a selection: the read returns the records stored at exactly that level, and at `all` the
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

/** What bounds a caller's reads. `ceiling` is the broadest level it may read, and is undefined where a ceiling doesn't bound the caller.
 *  `audience`, where it is stated, is the one audience, such as a group, whose private records the caller reads. `reads`, where it is
 *  stated, is the types a component's delegation names, whose private records alone it reads. A store that finds an audience's records in
 *  its own way names the audience as `A`. */
export type TReadBound<A = string> = { ceiling: Visibility | undefined; audience?: A; reads?: readonly string[] };

/** What a reader receives, as a call's envelope and a refusal state it: `ceiling`, the broadest level of the records it receives, and
 *  `audience`, the one audience whose private records it receives, where it receives one audience's alone. */
export const ReaderLimitSchema = z.object({ ceiling: VisibilitySchema, audience: z.string().min(1).optional() }).strict();
export type TReaderLimit = z.infer<typeof ReaderLimitSchema>;
/** Returns the limit of what holds records that readers of `one` and of `other` received: the broader of the two, and at one level the audience both state. Where their audiences
 *  differ it states none, so neither audience alone receives them. */
export function limitOfBoth(one: TReaderLimit, other: TReaderLimit): TReaderLimit {
	if (one.ceiling !== other.ceiling) return one.ceiling === Access.private ? one : other;
	return one.audience === other.audience ? one : { ceiling: one.ceiling };
}
/** Returns the limit as a refusal states it: the level, and the audience where it has one. */
export const limitSaid = ({ ceiling, audience }: TReaderLimit): string => `${ceiling}${audience === undefined ? "" : ` within ${audience}`}`;
/** Returns the records a reader of the limit receives, as a refusal states them. */
export function receivedSaid({ ceiling, audience }: TReaderLimit): string {
	const levels = `records at ${levelsWithin(ceiling).join(", ")}`;
	return audience === undefined ? levels : `${levels}, and private records only from ${audience}`;
}

/** The records a read returns: every record stored at one of the levels `whole`, and, of the records stored at the level `confined` states,
 *  those posted in its `audience` and of its `types`, where each is stated. */
export type TReadable<A = string> = {
	readonly whole: readonly AccessLevel[];
	readonly confined?: { readonly level: AccessLevel; readonly audience?: A; readonly types?: readonly string[] };
};

/** Returns the records a caller within `bound` reads where its read states the level `stated`. An audience and a delegation's types confine
 *  the caller's private records alone, since every reader reads the public and the opened ones. A stated level past the
 *  ceiling returns no record. */
export function readableBy<A = string>({ ceiling, audience, reads }: TReadBound<A>, stated: AccessQueryLevel): TReadable<A> {
	const within = ceiling === undefined ? ACCESS_BROADEST_FIRST : levelsWithin(ceiling);
	const levels = stated === AccessQuery.all ? within : within.filter((level) => level === stated);
	if ((audience === undefined && reads === undefined) || !levels.includes(Access.private)) return { whole: levels };
	const whole = levels.filter((level) => level !== Access.private);
	if (reads?.length === 0) return { whole };
	return { whole, confined: { level: Access.private, ...(audience === undefined ? {} : { audience }), ...(reads === undefined ? {} : { types: reads }) } };
}

/** Whether a read returns every record, whatever its level, so a store applies no condition for it. */
export const readsEveryRecord = ({ whole }: TReadable<unknown>): boolean => whole.length === ACCESS_BROADEST_FIRST.length;

/** The records of a read that no audience confines. */
export type TReadableUnposted = TReadable<never>;

/** Whether a read returns the record of the type `label` stored at `level`. `posted` returns whether the read's audience holds the record,
 *  and is called for a record of the confined level alone. Only a read that no audience confines (`TReadableUnposted`) leaves it out. A read
 *  that doesn't return every record throws where the record states no level (`statedLevel`). A record whose type isn't stated isn't returned
 *  to a read confined to types. */
export function isReadable(readable: TReadableUnposted, record: { level: unknown; label?: string }): boolean;
export function isReadable(readable: TReadable<unknown>, record: { level: unknown; label?: string }, posted: () => boolean): boolean;
export function isReadable(readable: TReadable<unknown>, record: { level: unknown; label?: string }, posted?: () => boolean): boolean {
	if (readsEveryRecord(readable)) return true;
	const level = statedLevel(record.level);
	if (readable.whole.includes(level)) return true;
	const { confined } = readable;
	if (confined?.level !== level) return false;
	return (confined.types === undefined || (record.label !== undefined && confined.types.includes(record.label))) && (confined.audience === undefined || posted?.() === true);
}
