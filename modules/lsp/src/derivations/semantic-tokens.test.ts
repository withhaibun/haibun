import { describe, it, expect } from "vitest";
import { classifyDocument } from "./semantic-tokens.js";
import type { TPlacedStep, TToken } from "../domains/lsp.js";
import type { TStepAction, TFeatureStep } from "@haibun/core/lib/astepper.js";
import { Origin, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { DOMAIN_CLAUSE, DOMAIN_CONJUNCTS, DOMAIN_STRING } from "@haibun/core/lib/domains/domains.js";

/** What an editor paints, asserted against the classification itself. */
const arg = (term: string, domain: string): TStepValue => ({ term, value: term, domain, origin: Origin.quoted });

/** A resolved action, of which classification reads the arguments and whether its step is prose. */
const stepAction = (args: Record<string, TStepValue>, prose?: true) => ({ stepValuesMap: args, step: { description: TEST_STEP, prose } }) as TStepAction;
/** The step a line parsed to, with the steps its arguments' statements parsed to. */
const parsed = (line: string, args: Record<string, TStepValue> = {}, statements: Record<string, TFeatureStep[]> = {}): TFeatureStep => ({
	source: { lineNumber: 1, path: "test" },
	in: line,
	seqPath: [0, 1],
	action: stepAction(args),
	statements: new Map(Object.entries(statements)),
});

const placed = (lineText: string, args: Record<string, TStepValue> = {}, statements: Record<string, TFeatureStep[]> = {}): TPlacedStep => ({
	step: parsed(lineText, args, statements),
	startOffset: lineText.indexOf(lineText.trim()),
	length: lineText.trim().length,
});

const classify = (lineText: string, step?: TPlacedStep, prosePaintsAsComment = true): TToken[] =>
	classifyDocument({ lines: [lineText], stepsByLine: step ? new Map([[1, [step]]]) : new Map(), prosePaintsAsComment });

describe("classifyDocument", () => {
	it("paints a resolved step without arguments as one call", () => {
		expect(classify("pause for 1s", placed("pause for 1s"))).toEqual([{ line: 0, char: 0, length: 12, type: "function" }]);
	});

	it("picks each argument out of the call around it", () => {
		const line = 'given x as "y"';
		expect(classify(line, placed(line, { name: arg("x", "string"), value: arg('"y"', "string") }))).toEqual([
			{ line: 0, char: 0, length: 6, type: "function" },
			{ line: 0, char: 6, length: 1, type: "parameter" },
			{ line: 0, char: 7, length: 4, type: "function" },
			{ line: 0, char: 11, length: 3, type: "parameter" },
		]);
	});

	it("paints a numeric argument as a number", () => {
		const line = "step delay of 30";
		const tokens = classify(line, placed(line, { ms: arg("30", "number") }));
		expect(tokens.at(-1)).toEqual({ line: 0, char: 14, length: 2, type: "number" });
	});

	it("paints a statement argument as the step it parsed to, so a nested call reads as a call", () => {
		const line = "counting count things";
		const nested = parsed("count things", { what: arg("things", DOMAIN_STRING) });
		expect(classify(line, placed(line, { statement: arg("count things", DOMAIN_CLAUSE) }, { statement: [nested] }))).toEqual([
			{ line: 0, char: 0, length: 9, type: "function" },
			{ line: 0, char: 9, length: 6, type: "function" },
			{ line: 0, char: 15, length: 6, type: "parameter" },
		]);
	});

	it("paints each statement a connective joins as its step, and the connective's words as the call that joins them", () => {
		const line = "count things and count things";
		const nested = parsed("count things", { what: arg("things", DOMAIN_STRING) });
		const paints = classify(line, placed(line, { statements: arg(line, DOMAIN_CONJUNCTS) }, { statements: [nested, nested] }));
		expect(paints.map(({ char, length, type }) => [line.slice(char, char + length), type])).toEqual([
			["count ", "function"],
			["things", "parameter"],
			[" and ", "function"],
			["count ", "function"],
			["things", "parameter"],
		]);
	});

	it("paints an unresolved capitalized line in a feature as prose", () => {
		expect(classify("This describes what the feature is for.")).toEqual([{ line: 0, char: 0, length: 39, type: "comment" }]);
	});

	it("doesn't paint an unresolved lowercase line, which the diagnostics report as an error", () => {
		expect(classify("invalid step")).toEqual([]);
	});

	it("doesn't paint an unresolved line outside a feature, where prose is code", () => {
		expect(classify('import { withAction } from "@haibun/core/kireji/withAction.js";', undefined, false)).toEqual([]);
	});

	it("doesn't paint a blank line", () => {
		expect(classify("   ")).toEqual([]);
	});

	it("paints a prose step as prose", () => {
		const line = "A line of prose.";
		const prose = { ...placed(line), step: { ...placed(line).step, action: stepAction({}, true) } };
		expect(classify(line, prose)).toEqual([{ line: 0, char: 0, length: line.length, type: "comment" }]);
	});

	it("keeps a line's steps in the order they were written", () => {
		const line = "first second";
		const tokens = classifyDocument({
			lines: [line],
			stepsByLine: new Map([
				[
					1,
					[
						{ step: parsed("second"), startOffset: 6, length: 6 },
						{ step: parsed("first"), startOffset: 0, length: 5 },
					],
				],
			]),
			prosePaintsAsComment: true,
		});
		expect(tokens.map((t) => t.char)).toEqual([0, 6]);
	});
});
