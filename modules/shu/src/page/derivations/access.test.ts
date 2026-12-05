import { describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ACCESS_STATE, EXPECTED_FROM, accessOf, accessScope, expectedAccess, marksRecord, recordAccess } from "./access.js";

describe("the access a scope expects of its records", () => {
	it("expects a type's one declared level", () => {
		expect(expectedAccess([Access.private])).toEqual({ kind: "single", level: Access.private, from: EXPECTED_FROM.type });
	});

	it("states several declared levels as a permitted set, not one expected level", () => {
		expect(expectedAccess([Access.private, Access.public, Access.opened])).toEqual({ kind: "permitted", levels: [Access.private, Access.public, Access.opened] });
	});

	it("expects the level an owning context declares, where the type declares that level", () => {
		expect(expectedAccess([Access.private, Access.public], Access.public)).toEqual({ kind: "single", level: Access.public, from: EXPECTED_FROM.context });
	});

	it("states a context level the type doesn't declare as contradictory", () => {
		expect(expectedAccess([Access.private], Access.public)).toEqual({ kind: "contradictory", context: Access.public, declared: [Access.private] });
		expect(recordAccess(Access.private, expectedAccess([Access.private], Access.public))).toEqual({
			state: ACCESS_STATE.contradictory,
			level: Access.private,
			expected: [Access.public],
		});
	});
});

describe("a record's access against its scope", () => {
	const privateOnly = expectedAccess([Access.private]);
	const several = expectedAccess([Access.private, Access.opened]);

	it("reads the expected level as ordinary and another level as unexpected, with the expected level", () => {
		expect(recordAccess(Access.private, privateOnly)).toEqual({ state: ACCESS_STATE.ordinary, level: Access.private, expected: [Access.private] });
		expect(recordAccess(Access.public, privateOnly)).toEqual({ state: ACCESS_STATE.unexpected, level: Access.public, expected: [Access.private] });
	});

	it("keeps public and opened distinct: an opened record of a type that permits opened is permitted, and a public one isn't", () => {
		expect(recordAccess(Access.opened, several).state).toBe(ACCESS_STATE.permitted);
		expect(recordAccess(Access.public, several)).toEqual({ state: ACCESS_STATE.unexpected, level: Access.public, expected: [Access.private, Access.opened] });
	});

	it("reads a record without a level, or with a value that isn't a level, as unknown and never as private", () => {
		expect(recordAccess(undefined, privateOnly)).toEqual({ state: ACCESS_STATE.unknown, expected: [Access.private] });
		expect(recordAccess("secret", privateOnly).state).toBe(ACCESS_STATE.unknown);
	});

	it("reads a record's level from its accessLevel field against its type's declared levels", () => {
		expect(accessOf({ accessLevels: [Access.public] }, { accessLevel: Access.public }).state).toBe(ACCESS_STATE.ordinary);
		expect(accessOf({ accessLevels: [Access.public] }, {}).state).toBe(ACCESS_STATE.unknown);
	});
});

describe("the access of a scope", () => {
	const permitted = expectedAccess([Access.private, Access.public, Access.opened]);
	const of = (...levels: unknown[]) => accessScope(levels.map((level) => recordAccess(level, permitted)));

	it("states one level once where every record states it, and doesn't mark a record", () => {
		const scope = of(Access.public, Access.public);
		expect(scope).toEqual({ counts: { public: 2 }, unknown: 0, anomalies: 0, mixed: false, ordinary: Access.public });
		expect(marksRecord(recordAccess(Access.public, permitted), scope)).toBe(false);
	});

	it("counts each level in a mixed scope, and marks each record's permitted level there", () => {
		const scope = of(Access.private, Access.public, Access.opened, Access.public);
		expect(scope).toEqual({ counts: { private: 1, public: 2, opened: 1 }, unknown: 0, anomalies: 0, mixed: true });
		expect(marksRecord(recordAccess(Access.opened, permitted), scope)).toBe(true);
	});

	it("counts a record without a level as an anomaly, which every scope marks", () => {
		const scope = of(Access.private, undefined);
		expect(scope).toEqual({ counts: { private: 1 }, unknown: 1, anomalies: 1, mixed: false });
		expect(marksRecord(recordAccess(undefined, permitted), scope)).toBe(true);
		expect(marksRecord(recordAccess(Access.private, expectedAccess([Access.private])), scope), "an ordinary record").toBe(false);
	});
});
