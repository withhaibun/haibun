import { describe, expect, it } from "vitest";
import { Access, LinkRelations, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { ACCESS_STATE, EXPECTED_FROM, accessOf, accessScope, accessScopeText, expectedAccess, marksRecord, quadsAccess, recordAccess } from "./access.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

describe("the access a scope expects of its records", () => {
	it("expects a type's one declared level", () => {
		expect(expectedAccess([Access.confidential])).toEqual({ kind: "single", level: Access.confidential, from: EXPECTED_FROM.type });
	});

	it("states several declared levels as a permitted set, not one expected level", () => {
		expect(expectedAccess([Access.confidential, Access.unrestricted, Access.disclosed])).toEqual({
			kind: "permitted",
			levels: [Access.confidential, Access.unrestricted, Access.disclosed],
		});
	});

	it("expects the level an owning context declares, where the type declares that level", () => {
		expect(expectedAccess([Access.confidential, Access.unrestricted], Access.unrestricted)).toEqual({ kind: "single", level: Access.unrestricted, from: EXPECTED_FROM.context });
	});

	it("states a context level the type doesn't declare as contradictory", () => {
		expect(expectedAccess([Access.confidential], Access.unrestricted)).toEqual({ kind: "contradictory", context: Access.unrestricted, declared: [Access.confidential] });
		expect(recordAccess(Access.confidential, expectedAccess([Access.confidential], Access.unrestricted))).toEqual({
			state: ACCESS_STATE.contradictory,
			level: Access.confidential,
			expected: [Access.unrestricted],
		});
	});
});

describe("a record's access against its scope", () => {
	const privateOnly = expectedAccess([Access.confidential]);
	const several = expectedAccess([Access.confidential, Access.disclosed]);

	it("reads the expected level as ordinary and another level as unexpected, with the expected level", () => {
		expect(recordAccess(Access.confidential, privateOnly)).toEqual({ state: ACCESS_STATE.ordinary, level: Access.confidential, expected: [Access.confidential] });
		expect(recordAccess(Access.unrestricted, privateOnly)).toEqual({ state: ACCESS_STATE.unexpected, level: Access.unrestricted, expected: [Access.confidential] });
	});

	it("keeps unrestricted and disclosed distinct: a disclosed record of a type that permits opened is permitted, and an unrestricted one isn't", () => {
		expect(recordAccess(Access.disclosed, several).state).toBe(ACCESS_STATE.permitted);
		expect(recordAccess(Access.unrestricted, several)).toEqual({ state: ACCESS_STATE.unexpected, level: Access.unrestricted, expected: [Access.confidential, Access.disclosed] });
	});

	it("reads a record without a level, or with a value that isn't a level, as unknown and never as confidential", () => {
		expect(recordAccess(undefined, privateOnly)).toEqual({ state: ACCESS_STATE.unknown, expected: [Access.confidential] });
		expect(recordAccess("secret", privateOnly).state).toBe(ACCESS_STATE.unknown);
	});

	it("reads a record's level from its accessLevel field against its type's declared levels", () => {
		expect(accessOf({ accessLevels: [Access.unrestricted] }, { accessLevel: Access.unrestricted }).state).toBe(ACCESS_STATE.ordinary);
		expect(accessOf({ accessLevels: [Access.unrestricted] }, {}).state).toBe(ACCESS_STATE.unknown);
	});
});

describe("the access of a scope", () => {
	const permitted = expectedAccess([Access.confidential, Access.unrestricted, Access.disclosed]);
	const of = (...levels: unknown[]) => accessScope(levels.map((level) => recordAccess(level, permitted)));

	it("states one level once where every record states it, and doesn't mark a record", () => {
		const scope = of(Access.unrestricted, Access.unrestricted);
		expect(scope).toEqual({ counts: { [Access.unrestricted]: 2 }, unknown: 0, anomalies: 0, mixed: false, ordinary: Access.unrestricted });
		expect(marksRecord(recordAccess(Access.unrestricted, permitted), scope)).toBe(false);
	});

	it("counts each level in a mixed scope, and marks each record's permitted level there", () => {
		const scope = of(Access.confidential, Access.unrestricted, Access.disclosed, Access.unrestricted);
		expect(scope).toEqual({ counts: { [Access.confidential]: 1, [Access.unrestricted]: 2, [Access.disclosed]: 1 }, unknown: 0, anomalies: 0, mixed: true });
		expect(marksRecord(recordAccess(Access.disclosed, permitted), scope)).toBe(true);
	});

	it("counts a record without a level as an anomaly, which every scope marks", () => {
		const scope = of(Access.confidential, undefined);
		expect(scope).toEqual({ counts: { [Access.confidential]: 1 }, unknown: 1, anomalies: 1, mixed: false });
		expect(marksRecord(recordAccess(undefined, permitted), scope)).toBe(true);
		expect(marksRecord(recordAccess(Access.confidential, expectedAccess([Access.confidential])), scope), "an ordinary record").toBe(false);
	});
});

describe("the access of the records a graph's quads state", () => {
	const quad = (namedGraph: string, subject: string, predicate: string, object: unknown, accessLevel: AccessLevel): TQuad => ({
		namedGraph,
		subject,
		predicate,
		object,
		timestamp: 0,
		accessLevel,
	});
	const declared = { Note: { accessLevels: [Access.confidential] }, Email: { accessLevels: [Access.confidential, Access.unrestricted] } };
	const concernOf = (label: string) => declared[label as keyof typeof declared];

	it("reads each record once, its level from its field or its quads, against its type's declared levels", () => {
		const accesses = quadsAccess(
			[
				quad("Note", "n1", "content", "a", Access.confidential),
				quad("Note", "n1", LinkRelations.ACCESS_LEVEL.rel, Access.confidential, Access.confidential),
				quad("Note", "n2", LinkRelations.ACCESS_LEVEL.rel, Access.unrestricted, Access.unrestricted),
				quad("Email", "e1", "subject", "s", Access.confidential),
			],
			concernOf,
		);
		expect(accesses.map((access) => access.state)).toEqual([ACCESS_STATE.ordinary, ACCESS_STATE.unexpected, ACCESS_STATE.permitted]);
		expect(accessScopeText(accessScope(accesses))).toBe(`confidential 2, unrestricted 1, ${SYMBOLS.warn.glyph} 1 unexpected`);
	});

	it("leaves out a record of a type the catalog doesn't declare, and states a record whose level field isn't a level as an anomaly", () => {
		const accesses = quadsAccess(
			[quad("Scratch", "s1", "content", "a", Access.confidential), quad("Note", "n1", LinkRelations.ACCESS_LEVEL.rel, "unstated", Access.confidential)],
			concernOf,
		);
		expect(accesses).toEqual([{ state: ACCESS_STATE.unknown, expected: [Access.confidential] }]);
		expect(accessScopeText(accessScope(accesses))).toBe(`${SYMBOLS.warn.glyph} 1 unexpected`);
	});

	it("states one level once where every record states it", () => {
		expect(accessScopeText(accessScope(quadsAccess([quad("Note", "n1", "content", "a", Access.confidential)], concernOf)))).toBe(Access.confidential);
	});
});
