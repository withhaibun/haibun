import { describe, it, expect } from "vitest";
import { classifyDocument } from "./semantic-tokens.js";
import type { TPlacedStep, TToken } from "../domains/lsp.js";
import type { TStepAction, TFeatureStep } from "@haibun/core/lib/astepper.js";
import { Origin, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";

/** What an editor paints, asserted against the classification itself. */
const arg = (term: string, domain: string): TStepValue => ({ term, value: term, domain, origin: Origin.quoted });

/** A resolved action, of which classification reads the arguments and whether its step is prose. */
const stepAction = (args: Record<string, TStepValue>, prose?: true) => ({ stepValuesMap: args, step: { description: TEST_STEP, prose } }) as TStepAction;

const placed = (lineText: string, args: Record<string, TStepValue> = {}): TPlacedStep => ({
	step: { source: { lineNumber: 1 }, in: lineText, seqPath: [0, 1], action: stepAction(args) } as unknown as TFeatureStep,
	startOffset: lineText.indexOf(lineText.trim()),
	length: lineText.trim().length,
});

const classify = (lineText: string, step?: TPlacedStep, opts: { prose?: boolean; resolve?: (s: string) => TStepAction | undefined } = {}): TToken[] =>
	classifyDocument({ lines: [lineText], stepsByLine: step ? new Map([[1, [step]]]) : new Map(), prosePaintsAsComment: opts.prose ?? true, resolveStatement: opts.resolve });

describe("classifyDocument", () => {
	it("paints a resolved step without arguments as one call", () => {
		expect(classify("pause for 1s", placed("pause for 1s"))).toEqual([{ line: 0, char: 0, length: 12, type: "function" }]);
	});

	it("picks each argument out of the call around it", () => {
		const line = 'set x to "y"';
		expect(classify(line, placed(line, { name: arg("x", "string"), value: arg('"y"', "string") }))).toEqual([
			{ line: 0, char: 0, length: 4, type: "function" },
			{ line: 0, char: 4, length: 1, type: "parameter" },
			{ line: 0, char: 5, length: 4, type: "function" },
			{ line: 0, char: 9, length: 3, type: "parameter" },
		]);
	});

	it("paints a numeric argument as a number", () => {
		const line = "step delay of 30";
		const tokens = classify(line, placed(line, { ms: arg("30", "number") }));
		expect(tokens.at(-1)).toEqual({ line: 0, char: 14, length: 2, type: "number" });
	});

	it("paints a statement argument as the step it names, so a nested call reads as a call", () => {
		const line = "set total from count things";
		const nested = stepAction({ what: arg("things", "string") });
		const tokens = classify(line, placed(line, { statement: arg("count things", "statement") }), { resolve: () => nested });
		expect(tokens).toEqual([
			{ line: 0, char: 0, length: 15, type: "function" },
			{ line: 0, char: 15, length: 6, type: "function" },
			{ line: 0, char: 21, length: 6, type: "parameter" },
		]);
	});

	it("paints an unresolvable statement argument as a plain argument", () => {
		const line = "set total from mystery";
		const tokens = classify(line, placed(line, { statement: arg("mystery", "statement") }), { resolve: () => undefined });
		expect(tokens.at(-1)).toEqual({ line: 0, char: 15, length: 7, type: "parameter" });
	});

	it("paints an unresolved capitalized line in a feature as prose", () => {
		expect(classify("This describes what the feature is for.")).toEqual([{ line: 0, char: 0, length: 39, type: "comment" }]);
	});

	it("doesn't paint an unresolved lowercase line, which the diagnostics report as an error", () => {
		expect(classify("invalid step")).toEqual([]);
	});

	it("doesn't paint an unresolved line outside a feature, where prose is code", () => {
		expect(classify('import { withAction } from "@haibun/core/kireji/withAction.js";', undefined, { prose: false })).toEqual([]);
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
						{ step: { source: { lineNumber: 1 }, action: stepAction({}) } as unknown as TFeatureStep, startOffset: 6, length: 6 },
						{ step: { source: { lineNumber: 1 }, action: stepAction({}) } as unknown as TFeatureStep, startOffset: 0, length: 5 },
					],
				],
			]),
			prosePaintsAsComment: true,
		});
		expect(tokens.map((t) => t.char)).toEqual([0, 6]);
	});
});
