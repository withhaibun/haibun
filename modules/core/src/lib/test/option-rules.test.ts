import ts from "typescript";
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../steps/domains/stepper.js";
import { stringOrError } from "../domains/util.js";
import { DEFAULT_REFUSED, DEFAULT_RESTATED, DEFAULT_UNDECLARED, OPTION_FALLBACK, optionDeclarationFindings, optionFallbackFindings } from "./option-rules.js";

const FILE = "source.ts";

/** The lines of a source file at which it states a fallback for a value getStepperOption reads. */
const fallbackLines = (source: string): (number | undefined)[] =>
	optionFallbackFindings(new Map([[FILE, ts.createSourceFile(FILE, source, ts.ScriptTarget.Latest, true)]])).map(({ finding, line }) => {
		expect(finding).toBe(OPTION_FALLBACK);
		return line;
	});

describe("a fallback for a stepper option in code", () => {
	it("is a constant that ??, || or a comparison with undefined substitutes for the value getStepperOption reads", () => {
		const source = [
			'const PORT = "8123";',
			'export const a = (s: S) => getStepperOption(s, "PORT", o) ?? PORT;',
			'export const b = (s: S) => getStepperOption(s, "PORT", o) || "8123";',
			"export function c(s: S) {",
			'	const read = getStepperOption(s, "PORT", o);',
			"	return read === undefined ? PORT : read;",
			"}",
			"export function d(s: S) {",
			'	const read = getStepperOption(s, "PORT", o);',
			"	return read !== undefined ? read : 8123;",
			"}",
		].join("\n");
		expect(fallbackLines(source)).toEqual([2, 3, 6, 10]);
	});

	it("isn't a read of the option's absence by name, a computed value, an empty list, or a fallback for another value", () => {
		const source = [
			"export function a(s: S) {",
			'	const read = getStepperOption(s, "PORT", o);',
			"	return read === undefined ? undefined : Number(read);",
			"}",
			'export const b = (s: S, where: string) => getStepperOption(s, "FROM", o) ?? where;',
			"export function c(read: string | undefined) {",
			'	return read === undefined ? "8123" : read;',
			"}",
			'export const d = (s: S) => actionList(getStepperOption(s, "ORIGINS", o) ?? "");',
			"export function e(s: S) {",
			'	const read = getStepperOption(s, "BASES", o);',
			"	return read === undefined ? {} : JSON.parse(read);",
			"}",
		].join("\n");
		expect(fallbackLines(source)).toEqual([]);
	});
});

describe("a stepper option's declaration", () => {
	class Declaring extends AStepper {
		description = "Options that state a default in their declarations and their descriptions.";
		steps = declareSteps({});
		options = {
			PORT: { desc: "The port it listens on", default: "8123", parse: (input: string) => stringOrError(input) },
			REFUSED: { desc: "A number", default: "many", parse: (input: string) => (Number.isInteger(Number(input)) ? { result: input } : { parseError: `${input} isn't a number` }) },
			RESTATED: { desc: "The path (default: /mcp)", default: "/mcp", parse: (input: string) => stringOrError(input) },
			UNDECLARED: { desc: "The host (default 127.0.0.1)", parse: (input: string) => stringOrError(input) },
			ABSENT: { desc: "The origin of an embedding page. Unset, only this site frames the page", parse: (input: string) => stringOrError(input) },
		};
	}

	it("states its default once, in `default`, as a value its parse reads", () => {
		const found = optionDeclarationFindings([{ file: FILE, stepper: new Declaring() }]).map(({ finding }) => finding);
		expect(found).toEqual([`Declaring.REFUSED ${DEFAULT_REFUSED}`, `Declaring.RESTATED ${DEFAULT_RESTATED}`, `Declaring.UNDECLARED ${DEFAULT_UNDECLARED}`]);
	});
});
