import { OPTION_CATEGORY } from "../domains/base-options.js";
import * as ts from "../adapters/typescript-source.js";
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../steps/domains/stepper.js";
import { stringOrError } from "../domains/util.js";
import { wholeValue } from "../steps/domains/secrets.js";
import {
	DEFAULT_REFUSED,
	DEFAULT_RESTATED,
	DEFAULT_UNDECLARED,
	INTERNAL_OPTION,
	OPERATOR_OPTION,
	OPTION_FALLBACK,
	OPTION_READ_BY_NAME,
	optionCount,
	optionDeclarationFindings,
	optionFallbackFindings,
	optionReadsByName,
	SECRET_REFUSED_IN_CLEAR,
	SECRETS_UNDECLARED,
} from "./option-rules.js";

const FILE = "source.ts";

/** The lines of a source file at which it states a fallback for a value getStepperOption reads. */
const fallbackLines = (source: string): (number | undefined)[] =>
	optionFallbackFindings(new Map([[FILE, ts.parseSource(FILE, source)]])).map(({ finding, line }) => {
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
			PORT: { base: OPTION_CATEGORY.run, desc: "The port it listens on", default: "8123", parse: stringOrError },
			REFUSED: {
				base: OPTION_CATEGORY.run,
				desc: "A number",
				default: "many",
				parse: (input: string) => (Number.isInteger(Number(input)) ? { result: input } : { parseError: `${input} isn't a number` }),
			},
			RESTATED: { base: OPTION_CATEGORY.run, desc: "The path (default: /mcp)", default: "/mcp", parse: stringOrError },
			UNDECLARED: { base: OPTION_CATEGORY.run, desc: "The host (default 127.0.0.1)", parse: stringOrError },
			ABSENT: { base: OPTION_CATEGORY.run, desc: "The origin of an embedding page. Unset, only this site frames the page", parse: stringOrError },
		};
	}

	it("states its default once, in `default`, as a value its parse reads", () => {
		const found = optionDeclarationFindings([{ file: FILE, stepper: new Declaring() }]).map(({ finding }) => finding);
		expect(found).toEqual([`Declaring.REFUSED ${DEFAULT_REFUSED}`, `Declaring.RESTATED ${DEFAULT_RESTATED}`, `Declaring.UNDECLARED ${DEFAULT_UNDECLARED}`]);
	});

	it("names the secrets of a credential, by its name or its description, and its parse states none back", () => {
		class Credentials extends AStepper {
			description = "Options that hold a credential.";
			steps = declareSteps({});
			options = {
				APP_PASSWORD: { base: OPTION_CATEGORY.run, desc: "What the app signs in with", parse: stringOrError },
				KEY: { base: OPTION_CATEGORY.run, desc: "The API key of the service", parse: stringOrError },
				STORE: { base: OPTION_CATEGORY.run, desc: "The connection string of the database", parse: stringOrError },
				DECLARED: { base: OPTION_CATEGORY.run, desc: "The secret shared with a proxy", parse: stringOrError, secrets: wholeValue },
				REPEATED: { base: OPTION_CATEGORY.run, desc: "The secret shared with a proxy", parse: (input: string) => ({ parseError: `"${input}" isn't one` }), secrets: wholeValue },
				MAX_TOKENS: { base: OPTION_CATEGORY.run, desc: "The most tokens of a response", parse: stringOrError },
			};
		}
		const found = optionDeclarationFindings([{ file: FILE, stepper: new Credentials() }]).map(({ finding }) => finding);
		expect(found).toEqual([...["APP_PASSWORD", "KEY", "STORE"].map((name) => `Credentials.${name} ${SECRETS_UNDECLARED}`), `Credentials.REPEATED ${SECRET_REFUSED_IN_CLEAR}`]);
	});
});

describe("the count of declared options", () => {
	it("holds each option once, an internal option apart from one an operator sets", () => {
		const declared = [
			{ base: OPTION_CATEGORY.run, desc: "A port", parse: stringOrError },
			{ base: OPTION_CATEGORY.run, desc: "What a supervisor passed", parse: stringOrError, internal: true },
		];
		expect(optionCount(declared).map(({ finding }) => finding)).toEqual([OPERATOR_OPTION, INTERNAL_OPTION]);
	});
});

describe("a read of a module option by its name", () => {
	const READER = "reader.ts";
	const sources = (file: string) =>
		new Map([[file, ts.parseSource(file, "export const port = (world: W) => world.moduleOptions[PORT_OPTION];\nexport const all = (moduleOptions: M) => moduleOptions;")]]);
	it("is refused outside the files that hold the one read, and a holder that passes the options on isn't a read", () => {
		expect(optionReadsByName(sources(FILE), [READER])).toEqual([{ file: FILE, finding: OPTION_READ_BY_NAME, line: 1 }]);
		expect(optionReadsByName(sources(READER), [READER])).toEqual([]);
	});
});
