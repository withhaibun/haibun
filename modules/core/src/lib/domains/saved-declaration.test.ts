/** The saved declaration's schema: statements as data with their lines, and a required origin. */
import { describe, it, expect } from "vitest";
import { SAVED_DECLARATION_LEVEL, SavedDeclarationSchema, originPath, sameDeclaration, sameLines } from "./saved-declaration.js";
import { ORIGIN_IN } from "./declared-at.js";

const STATED = { statement: { functor: "VariablesStepper-given", args: [], options: [] }, line: 'given knocks as "2"' };
const ORIGIN = { in: ORIGIN_IN.feature, path: "/features/knock.feature", seqPath: "0.1" } as const;
const SAVED = { id: "Knock twice", statements: [STATED], origin: ORIGIN, generatedAtTime: "2026-12-06T00:00:00.000Z", accessLevel: SAVED_DECLARATION_LEVEL };

describe("a saved declaration's schema", () => {
	it("takes statements as data with their lines and the origin they were stated at", () => {
		expect(SavedDeclarationSchema.parse(SAVED)).toMatchObject(SAVED);
	});

	it("refuses a declaration without an origin, without statements, or with a statement that is only text", () => {
		const { origin: _origin, ...withoutOrigin } = SAVED;
		expect(SavedDeclarationSchema.safeParse(withoutOrigin).success).toBe(false);
		expect(SavedDeclarationSchema.safeParse({ ...SAVED, statements: [] }).success).toBe(false);
		expect(SavedDeclarationSchema.safeParse({ ...SAVED, statements: [STATED.line] }).success).toBe(false);
		expect(SavedDeclarationSchema.safeParse({ ...SAVED, origin: { ...ORIGIN, path: "" } }).success).toBe(false);
	});
});

describe("a saved declaration's comparison", () => {
	it("is the same where it states the same lines, and the same declaration where it states them at the same origin", () => {
		const elsewhere = { ...SAVED, origin: { in: ORIGIN_IN.call, seqPath: "3" } as const };
		expect(sameLines(SAVED, elsewhere)).toBe(true);
		expect(sameDeclaration(SAVED, elsewhere)).toBe(false);
		expect(sameDeclaration(SAVED, { ...SAVED })).toBe(true);
		expect(sameLines(SAVED, { statements: [{ ...STATED, line: 'given knocks as "3"' }] })).toBe(false);
	});

	it("states its statements' source path as its feature's path, or the call's step", () => {
		expect(originPath(ORIGIN)).toBe(ORIGIN.path);
		expect(originPath({ in: ORIGIN_IN.call, seqPath: "3" })).toBe("the step 3");
	});
});
