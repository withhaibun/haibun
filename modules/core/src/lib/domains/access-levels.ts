/**
 * The access levels of stored records: the level a record states, the levels a query accepts, and the rules that compare two
 * levels. Every store applies these rules to its reads and writes.
 */
import * as z from "zod";

/**
 * The visibility policy for stored resources:
 *   - private: visible only to the resource's owner.
 *   - public: visible to everyone.
 *   - opened: a private resource widened for audit. History keeps the prior state.
 *
 * Query contexts also accept `all`, which means "do not filter by access level". `all` isn't a storage value and
 * applies only at query time.
 */
const ACCESS_LEVELS = ["private", "public", "opened"] as const;
const ACCESS_QUERY_LEVELS = [...ACCESS_LEVELS, "all"] as const;

export const AccessLevelSchema = z.enum(ACCESS_LEVELS, { message: `accessLevel must be one of ${ACCESS_LEVELS.map((v) => `"${v}"`).join(", ")}` });
export type AccessLevel = z.infer<typeof AccessLevelSchema>;
export const Access = AccessLevelSchema.enum;

export const AccessQueryLevelSchema = z.enum(ACCESS_QUERY_LEVELS, { message: `accessLevel (query) must be one of ${ACCESS_QUERY_LEVELS.map((v) => `"${v}"`).join(", ")}` });
export type AccessQueryLevel = z.infer<typeof AccessQueryLevelSchema>;

/** The levels at which a stored type declares its records: one level, or a list of two or more distinct levels. */
export const DeclaredLevelsSchema = z.union([
	AccessLevelSchema,
	z
		.array(AccessLevelSchema)
		.min(2)
		.refine((levels) => new Set(levels).size === levels.length, { message: "the declared levels repeat a level; list each level once" }),
]);
export const AccessQuery = AccessQueryLevelSchema.enum;

/** Ranks how much of the graph each level lets a reader see, so two levels can be compared. A reader at a level sees
 *  the records at that level and at each narrower level. A private reader sees every record, and a public reader sees
 *  the public records. */
const ACCESS_BREADTH: Record<AccessLevel, number> = { public: 0, opened: 1, private: 2 };

/** Every level, broadest first. */
export const ACCESS_BROADEST_FIRST = (Object.keys(ACCESS_BREADTH) as AccessLevel[]).sort((a, b) => ACCESS_BREADTH[b] - ACCESS_BREADTH[a]);

/** Whether a record at `level` is read by readers a record at `than` isn't: a public record reaches every reader that an opened
 *  one does and more, and an opened one reaches more than a private one. */
export const readMoreWidely = (level: AccessLevel, than: AccessLevel): boolean => ACCESS_BREADTH[level] < ACCESS_BREADTH[than];

/** Returns the more restricted of two records' levels: the one fewer readers read. */
export const moreRestricted = (level: AccessLevel, other: AccessLevel): AccessLevel => (readMoreWidely(level, other) ? other : level);

/** Returns the narrower of two levels a reader reads at: the level in force and a requested one. For a private and a public level it is
 *  the public one, at which a reader sees less, so it doesn't restrict a record; `moreRestricted` does. It applies when code inside a scope requests a level of its own. */
export function narrowerAccess(inForce: AccessLevel, asked: AccessLevel): AccessLevel {
	return ACCESS_BREADTH[asked] < ACCESS_BREADTH[inForce] ? asked : inForce;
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

/** Returns whether a read at `asked` may see a record at `level`. Every store applies this rule. A record without a stated
 *  level throws (`statedLevel`). */
export function withinAccess(level: unknown, asked: AccessLevel): boolean {
	return ACCESS_BREADTH[statedLevel(level)] <= ACCESS_BREADTH[asked];
}

/** Returns the levels whose records a read at `seen` returns. A store that applies the rule as a query, and not as a per-record test, calls it. */
export function levelsWithin(seen: AccessLevel): AccessLevel[] {
	return ACCESS_BROADEST_FIRST.filter((level) => withinAccess(level, seen));
}

/** Returns the scope a store read runs at for a requested level. `all` requests every level, and a store reads it at its
 *  widest level. Surfaces share this function, so two surfaces don't scope the same request differently. */
export function storeScopeFor(asked: AccessQueryLevel): AccessLevel {
	return asked === AccessQuery.all ? Access.private : asked;
}

/** Returns the narrower of two ceilings. Either may be absent, and an absent ceiling doesn't bound the read. */
export function narrowerCeiling(inForce: AccessLevel | undefined, asked: AccessLevel | undefined): AccessLevel | undefined {
	if (!inForce) return asked;
	if (!asked) return inForce;
	return narrowerAccess(inForce, asked);
}
