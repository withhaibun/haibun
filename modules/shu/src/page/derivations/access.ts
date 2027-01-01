/**
 * The access a view expects of a record, and how the level a record states reads against it. Every view that shows a record's
 * level reads this one derivation: a card, a table cell, a record's header and the index's scope.
 *
 * The expectation comes from the owning context where it declares a level, else from the type's one declared level. A type that
 * declares several levels states a permitted set, not one expected level. A read at `all` spans levels and doesn't state an
 * expectation, and a majority of records doesn't state one either. `confidential`, `unrestricted` and `disclosed` stay distinct: a disclosed
 * record was confidential and is now shared, and an unrestricted record was always meant to be shared.
 */
import * as z from "zod";
import { ACCESS_BROADEST_FIRST, AccessLevelSchema, AccessQuery, ceilingFor, LinkRelations, type AccessLevel, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { isReadable, readableBy } from "@haibun/core/lib/domains/readable.js";
import type { THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";
import { subjectKey, type TQuad } from "@haibun/core/lib/quad-types.js";
import { levelsOf } from "../client-cache/derivations/quads.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** How a record's level reads against what its scope expects. `ordinary` is the one level expected. `permitted` is one of several
 *  levels the type declares. `unexpected` is a level outside what is expected. `unknown` is a record that doesn't state a level the
 *  store reads. `contradictory` is a record whose owning context expects a level its type doesn't declare. */
export const ACCESS_STATE = { ordinary: "ordinary", permitted: "permitted", unexpected: "unexpected", unknown: "unknown", contradictory: "contradictory" } as const;
const ACCESS_STATES = Object.values(ACCESS_STATE);
export type TAccessState = (typeof ACCESS_STATES)[number];

/** Where a single expected level comes from: the owning context's declared level, or the type's one declared level. */
export const EXPECTED_FROM = { context: "context", type: "type" } as const;

/** The kinds of what a scope expects: one level, a permitted set, or a context level the type doesn't declare. A record read against
 *  a permitted set or a contradictory context takes the state of the same name. */
export const EXPECTATION = { single: "single", permitted: ACCESS_STATE.permitted, contradictory: ACCESS_STATE.contradictory } as const;

/** What a scope expects of its records' levels. */
export const AccessExpectationSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal(EXPECTATION.single), level: AccessLevelSchema, from: z.enum([EXPECTED_FROM.context, EXPECTED_FROM.type]) }).strict(),
	z.object({ kind: z.literal(EXPECTATION.permitted), levels: z.array(AccessLevelSchema).min(2) }).strict(),
	z.object({ kind: z.literal(EXPECTATION.contradictory), context: AccessLevelSchema, declared: z.array(AccessLevelSchema).min(1) }).strict(),
]);
export type TAccessExpectation = z.infer<typeof AccessExpectationSchema>;

/** A record's access: its state, the level it states where it states one, and the levels its scope expects. */
export const RecordAccessSchema = z.object({ state: z.enum(ACCESS_STATES), level: AccessLevelSchema.optional(), expected: z.array(AccessLevelSchema).min(1) }).strict();
export type TRecordAccess = z.infer<typeof RecordAccessSchema>;

/** The access of a scope's records: how many state each level, how many don't state one, how many are anomalies, and whether the
 *  scope holds more than one level. `ordinary` is the one level every record states, which a view states once for the scope. */
export type TAccessScope = { counts: Partial<Record<AccessLevel, number>>; unknown: number; anomalies: number; mixed: boolean; ordinary?: AccessLevel };

/** The states a view marks on each record whatever its scope holds. */
const ANOMALIES: ReadonlySet<TAccessState> = new Set([ACCESS_STATE.unexpected, ACCESS_STATE.unknown, ACCESS_STATE.contradictory]);

/** Whether a record's access is an anomaly: an unexpected level, a level that isn't stated, or a contradictory context. */
export const isAccessAnomaly = (access: TRecordAccess): boolean => ANOMALIES.has(access.state);

// U-DECISION: a view passes an owning context's level only where a context declares one; the index's read level is a filter, and
// `all` spans levels, so the index passes only its type's declared levels.
/** Returns what a scope expects of its records, from the levels the type declares and the level the owning context declares. */
export function expectedAccess(declared: readonly AccessLevel[], context?: AccessLevel): TAccessExpectation {
	if (context !== undefined)
		return AccessExpectationSchema.parse(
			declared.includes(context) ? { kind: EXPECTATION.single, level: context, from: EXPECTED_FROM.context } : { kind: EXPECTATION.contradictory, context, declared },
		);
	const [only, ...others] = declared;
	if (only !== undefined && others.length === 0) return { kind: EXPECTATION.single, level: only, from: EXPECTED_FROM.type };
	return AccessExpectationSchema.parse({ kind: EXPECTATION.permitted, levels: declared });
}

/** The levels an expectation names: its one level, its permitted set, or the level the context declares. */
const expectedLevels = (expectation: TAccessExpectation): AccessLevel[] =>
	expectation.kind === EXPECTATION.single ? [expectation.level] : expectation.kind === EXPECTATION.permitted ? expectation.levels : [expectation.context];

/** Returns how the level a record states, `stated`, reads against `expectation`. */
export function recordAccess(stated: unknown, expectation: TAccessExpectation): TRecordAccess {
	const expected = expectedLevels(expectation);
	const level = AccessLevelSchema.safeParse(stated);
	if (!level.success) return { state: ACCESS_STATE.unknown, expected };
	if (expectation.kind === EXPECTATION.contradictory) return { state: ACCESS_STATE.contradictory, level: level.data, expected };
	const within = expected.includes(level.data);
	const state = !within ? ACCESS_STATE.unexpected : expectation.kind === EXPECTATION.single ? ACCESS_STATE.ordinary : ACCESS_STATE.permitted;
	return { state, level: level.data, expected };
}

/** Returns the access of a record of `concern`'s type, which states its level in its `accessLevel` field, in an owning context that
 *  declares `context` where it declares one. */
export const accessOf = (concern: Pick<THypermediaConcern, "accessLevels">, record: Record<string, unknown>, context?: AccessLevel): TRecordAccess =>
	recordAccess(record[LinkRelations.ACCESS_LEVEL.rel], expectedAccess(concern.accessLevels, context));

/** Returns the access of a scope's records, from each record's access. */
export function accessScope(accesses: readonly TRecordAccess[]): TAccessScope {
	const levels = ACCESS_BROADEST_FIRST.filter((level) => accesses.some((access) => access.level === level));
	const counts: Partial<Record<AccessLevel, number>> = Object.fromEntries(levels.map((level) => [level, accesses.filter((access) => access.level === level).length]));
	const unknown = accesses.filter((access) => access.level === undefined).length;
	const [only, ...others] = levels;
	const ordinary = only !== undefined && others.length === 0 && unknown === 0 ? { ordinary: only } : {};
	return { counts, unknown, anomalies: accesses.filter(isAccessAnomaly).length, mixed: others.length > 0, ...ordinary };
}

// U-DECISION: a card marks an anomaly always and a permitted level only in a mixed scope; the index states the scope's one level, or
// the count of each level, once. A table cell and a record's header mark the level always, as the record's exact access.
/** Whether a view marks a record's level on the record itself: an anomaly always, a permitted level where its scope holds more
 *  than one level, and an ordinary level never, since the scope states it once. */
export const marksRecord = (access: TRecordAccess, scope: Pick<TAccessScope, "mixed">): boolean =>
	isAccessAnomaly(access) || (access.state === ACCESS_STATE.permitted && scope.mixed);

/** Returns the access of a scope's records as a view writes it once for the scope: their one level, else the count of each level, and
 *  the count of anomalies where there are any. */
export function accessScopeText(scope: TAccessScope): string {
	const levels = scope.ordinary === undefined ? Object.entries(scope.counts).map(([level, count]) => `${level} ${count}`) : [scope.ordinary];
	return [...levels, ...anomaliesText(scope)].join(", ");
}

/** Returns the count of a scope's anomalies as a view writes it, where the scope holds any. */
export const anomaliesText = (scope: Pick<TAccessScope, "anomalies">): string[] => (scope.anomalies === 0 ? [] : [`${SYMBOLS.warn.glyph} ${scope.anomalies} unexpected`]);

/** Returns whether a read at `level` returns a record stored at `accessLevel`, of the records a site served or announced, which it bounded by what
 *  the page may read. The page's copy of the graph reads by it, and a view that shows what it read at a level takes an announced change by it: a
 *  change of a shown record at a level the read doesn't return reads the record again, since what the view shows counts as read at its level. */
export function selectsLevel(level: AccessQueryLevel): (record: { accessLevel: unknown }) => boolean {
	const readable = readableBy<never>({ ceiling: undefined }, level);
	return ({ accessLevel }) => isReadable(readable, { level: accessLevel });
}

/** Returns whether a read at `level` of a record it names returns the record stored at `accessLevel`: one within the read's limit, since a named record is
 *  read, and not selected, at whichever level holds it. */
export function readsNamed(level: AccessQueryLevel): (record: { accessLevel: unknown }) => boolean {
	const readable = readableBy<never>({ ceiling: ceilingFor(level) }, AccessQuery.all);
	return ({ accessLevel }) => isReadable(readable, { level: accessLevel });
}

// U-DECISION: a named graph the catalog doesn't declare, such as a graph a host feeds its own view, doesn't state the levels its
// records are expected at, so the scope of quads reads the records of the declared types alone.
/** Returns the access of each record `quads` state, against the levels its type declares, as `concernOf` returns the type's concern,
 *  with each record's level read through `levelsOf`. */
export function quadsAccess(quads: readonly TQuad[], concernOf: (label: string) => Pick<THypermediaConcern, "accessLevels"> | undefined): TRecordAccess[] {
	const levels = levelsOf(quads);
	const records = new Map(quads.map((quad) => [subjectKey(quad), quad.namedGraph]));
	return [...records].flatMap(([key, label]) => {
		const concern = concernOf(label);
		return concern === undefined ? [] : [recordAccess(levels.get(key), expectedAccess(concern.accessLevels))];
	});
}

/** Returns the words of a choice of the level that records are stored at: the level, or every level. */
export const levelsChosen = (chosen: string): string => (chosen === AccessQuery.all ? "every level" : chosen);
