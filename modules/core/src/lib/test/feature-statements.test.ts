import ts from "typescript";
import { describe, expect, it } from "vitest";
import { STATEMENT_AS_TEXT, statementsAsWrittenFindings } from "./feature-statements.js";

describe("a feature's step lines written as text", () => {
	const linesIn = (text: string) =>
		statementsAsWrittenFindings(new Map([["a.feature.ts", ts.createSourceFile("a.feature.ts", text, ts.ScriptTarget.Latest, true)]])).map(({ finding, line }) => [finding, line]);

	it("is a string or a template of a list that starts as a step's line, and not prose, a value or a step's action", () => {
		const feature = ["[", '"set x to 1",', "`wait for ${id}`,", '"The page shows it.",', '"a@test.com",', 'set({ what: "x", value: "1" }),', "`${views.open(id)}`,", "]"];
		expect(linesIn(feature.join("\n"))).toEqual([
			[STATEMENT_AS_TEXT, 2],
			[STATEMENT_AS_TEXT, 3],
		]);
	});
});
