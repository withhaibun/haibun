/**
 * The access levels of stored records: the level a record states, the levels a query accepts, and the rules that compare two
 * levels. `readable.ts` decides from them which records a read returns.
 */
import * as z from "zod";

/**
 * The level a stored record states:
 *   - private: read by the instance's owner and by a principal that holds a grant.
 *   - public: read by everyone.
 *   - opened: a record that was private and was made public. It is read exactly as a public record is, and its level states where it came from.
 *
 * A record is read as public or as private (`visibilityOf`), and every comparison of two levels reads that. Query contexts also accept `all`,
 * which means "do not filter by access level". `all` isn't a storage value and applies only at query time.
 */
const ACCESS_LEVELS = ["private", "public", "opened"] as const;
const ACCESS_QUERY_LEVELS = [...ACCESS_LEVELS, "all"] as const;

export const AccessLevelSchema = z.enum(ACCESS_LEVELS, { message: `accessLevel must be one of ${ACCESS_LEVELS.map((v) => `"${v}"`).join(", ")}` });
export type AccessLevel = z.infer<typeof AccessLevelSchema>;
export const Access = AccessLevelSchema.enum;

/** Who reads a record: everyone, or the instance's owner and each principal that holds a grant. A limit, a read action and a write action state one, so none of them states `opened`. */
export const VisibilitySchema = AccessLevelSchema.exclude([Access.opened]);
export type Visibility = z.infer<typeof VisibilitySchema>;
/** Parses an option that states who reads something: everyone, or the owner and each principal that holds a grant. */
export const visibilityOrError = (val: string): { result: Visibility } | { parseError: string } => {
	const parsed = VisibilitySchema.safeParse(val);
	return parsed.success ? { result: parsed.data } : { parseError: `"${val}" isn't one of ${VisibilitySchema.options.join(", ")}` };
};
/** Each visibility, the one whose readers read every record first. */
export const VISIBILITIES: readonly Visibility[] = [Access.private, Access.public];

/** Returns who reads a record stored at `level`: an opened record is read as a public one is. This is the one place that states it. */
export const visibilityOf = (level: AccessLevel): Visibility => (level === Access.private ? Access.private : Access.public);

declare const CEILING: unique symbol;
/** The limit of a caller's reads: a caller limited to `public` reads the public and the opened records, and one limited to `private` reads every record. A function that returns a
 *  limit states this type, and `AccessQueryLevel` refuses it, so a limit given as the level a read states doesn't compile: a read that states
 *  `private` returns the private records alone, and a caller limited to `private` reads every level. */
export type AccessCeiling = Visibility & { readonly [CEILING]: true };
/** What marks a level that a read states, so `AccessCeiling` isn't one. */
export interface IStatedLevel {
	readonly [CEILING]?: never;
}

const QueryLevelSchema = z.enum(ACCESS_QUERY_LEVELS, { message: `accessLevel (query) must be one of ${ACCESS_QUERY_LEVELS.map((v) => `"${v}"`).join(", ")}` });
export const AccessQuery = QueryLevelSchema.enum;
/** The level a read states: the records stored at exactly that level, or those of every level its caller reads. */
export const AccessQueryLevelSchema = QueryLevelSchema as unknown as z.ZodEnum<{ [L in keyof typeof AccessQuery]: L & IStatedLevel }>;
export type AccessQueryLevel = z.infer<typeof AccessQueryLevelSchema>;

/** The levels at which a stored type declares its records: one level, or a list of two or more distinct levels. */
export const DeclaredLevelsSchema = z.union([
	AccessLevelSchema,
	z
		.array(AccessLevelSchema)
		.min(2)
		.refine((levels) => new Set(levels).size === levels.length, { message: "the declared levels repeat a level; list each level once" }),
]);

/** Every level, the one whose readers read every record first, and the level a record is created at after the one that states where it came from. */
export const ACCESS_BROADEST_FIRST: readonly AccessLevel[] = [Access.private, Access.opened, Access.public];

/** Returns the level of `levels` that most readers read and that a record is created at: public before private, and never `opened`, which only a change of a held private record states. */
export const widestCreated = (levels: readonly AccessLevel[]): Visibility | undefined => [Access.public, Access.private].find((level) => levels.includes(level));

/** Whether a record at `level` is read by readers a record at `than` isn't: a public or an opened record, by everyone, and `than` a private one. */
export const readMoreWidely = (level: AccessLevel, than: AccessLevel): boolean => visibilityOf(level) === Access.public && visibilityOf(than) === Access.private;

/** Returns who reads what holds a record of each level: private where either is private, since fewer readers read it. */
export const moreRestricted = (level: AccessLevel, other: AccessLevel): Visibility => (readMoreWidely(level, other) ? Access.private : visibilityOf(level));

/** Returns the narrower of two limits a reader reads at: the level in force and a requested one. For a private and a public limit it is
 *  the public one, at which a reader sees less, so it doesn't restrict a record; `moreRestricted` does. It applies when code inside a scope requests a level of its own. */
export function narrowerAccess(inForce: Visibility, asked: Visibility): AccessCeiling {
	return (readMoreWidely(asked, inForce) ? asked : inForce) as AccessCeiling;
}

/** The refusal of a stored record that states no access level, which says to write it through a store. */
export const STORED_RECORD_WITHOUT_LEVEL = "a stored record has no access level, so it can't be read. Write the record through a store, which sets the level its type declares.";

/** The refusal of a record whose access level is not one of the levels, which lists them broadest first. */
export const unknownAccessLevelRefusal = (level: unknown): string =>
	`a record has the access level ${JSON.stringify(level)}, which isn't one of ${ACCESS_BROADEST_FIRST.join(", ")}`;

/** Returns the level a record states. A record that doesn't state a level, or states one outside the declared levels,
 *  throws, because a read can't determine how widely the record was meant to be shared. Every write states the level. */
export function statedLevel(level: unknown): AccessLevel {
	if (level === undefined || level === null) throw new Error(STORED_RECORD_WITHOUT_LEVEL);
	const stated = AccessLevelSchema.safeParse(level);
	if (!stated.success) throw new Error(unknownAccessLevelRefusal(level));
	return stated.data;
}

/** Returns whether the limit `ceiling` reaches `level`: a reader limited to private reads every level, and one limited to public the public and the opened records. */
export function withinAccess(level: unknown, ceiling: Visibility): boolean {
	return !readMoreWidely(ceiling, statedLevel(level));
}

/** Returns the levels that the limit `ceiling` reaches. This is the one place that turns a limit into the levels read. */
export function levelsWithin(ceiling: Visibility): AccessLevel[] {
	return ACCESS_BROADEST_FIRST.filter((level) => withinAccess(level, ceiling));
}

/** Returns the limit that reaches the records of a requested level. `all` requests every level, which the broadest limit reaches. */
export function ceilingFor(asked: AccessQueryLevel): AccessCeiling {
	return (asked === AccessQuery.all ? Access.private : visibilityOf(asked)) as AccessCeiling;
}

/** Returns the narrower of two ceilings. Either may be absent, and an absent ceiling doesn't bound the read. */
export function narrowerCeiling(inForce: Visibility | undefined, asked: Visibility): AccessCeiling;
export function narrowerCeiling(inForce: Visibility | undefined, asked: Visibility | undefined): AccessCeiling | undefined;
export function narrowerCeiling(inForce: Visibility | undefined, asked: Visibility | undefined): AccessCeiling | undefined {
	if (inForce === undefined) return asked === undefined ? undefined : (asked as AccessCeiling);
	return narrowerAccess(inForce, asked === undefined ? inForce : asked);
}
