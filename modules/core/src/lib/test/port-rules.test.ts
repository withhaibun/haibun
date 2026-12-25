import { posix } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { repeatedPortFindings, takesPortAgain } from "./port-rules.js";

const PORTS = [
	"export type TMail = { send(text: string): void };",
	"export type TClock = { now: () => number };",
	"export type TSend = (text: string) => void;",
	"export type TSender = { send: TSend };",
	"export interface IBoth extends TClock { name: string }",
	'export type TMode = "read" | "write";',
	"export type TStated = { name: string; limit: number };",
	'export type TSendOnly = Pick<TMail, "send">;',
	'export type TNamed = Pick<IBoth, "name">;',
].join("\n");

/** A type the repository names as a port. */
const LEDGER = "Ledger";

/** The findings of `files`, each file's source by its path, each as its file, line, name and what it found. */
const findingsOf = (files: Record<string, string>): string[] => {
	const sources = new Map(Object.entries({ "area/ports.ts": PORTS, ...files }).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
	const moduleOf = (importer: string, specifier: string) => sources.get(posix.join(posix.dirname(importer), specifier).replace(/\.js$/, ".ts"));
	return repeatedPortFindings(sources, moduleOf, [LEDGER]).map(({ file, finding, line, name }) => `${file}:${line} ${name} ${finding}`);
};

const imports = (name: string): string => `import type { ${name} } from "./ports.js";`;
const taking = (type: string, names: string[]): string[] => names.map((name) => `export function ${name}(port: ${type}) {}`);

describe("a file that exports three functions that take one port", () => {
	it("is refused, each function by its name, line and port", () => {
		const text = [imports("TMail"), ...taking("TMail", ["first", "second"]), "export const third = async (to: string, mail: TMail) => {};"].join("\n");
		expect(findingsOf({ "area/send.ts": text })).toEqual(["first", "second", "third"].map((name, at) => `area/send.ts:${at + 2} ${name} ${takesPortAgain("TMail")}`));
	});

	it("is refused for the world, the store and each type the repository names, wherever their types are declared", () => {
		for (const port of ["TWorld", "IQuadStore", LEDGER]) expect(findingsOf({ "a.ts": taking(port, ["a", "b", "c"]).join("\n") })).toHaveLength(3);
	});

	it("is refused for a port that holds a function member, directly, through a named function type or through a type it extends", () => {
		for (const port of ["TClock", "TSender", "IBoth", "TSend", "TSendOnly"])
			expect(findingsOf({ "area/a.ts": [imports(port), ...taking(port, ["a", "b", "c"])].join("\n") }), port).toHaveLength(3);
	});

	it("is refused for a port stated in a utility type, a union, an intersection or parentheses, by the port's own name", () => {
		const wrapped = [
			"Readonly<TMail>",
			"Partial<TMail>",
			'Pick<TMail, "send">',
			'Omit<IBoth, "name">',
			"TMail | undefined",
			"Readonly<TMail> | null",
			"(TMail)",
			"TMail & { name: string }",
		];
		for (const type of wrapped) {
			const found = findingsOf({ "area/a.ts": ['import type { IBoth, TMail } from "./ports.js";', ...taking(type, ["a", "b", "c"])].join("\n") });
			expect(found, type).toHaveLength(3);
			expect(found[0], type).toContain(takesPortAgain(type.includes("IBoth") ? "IBoth" : "TMail"));
		}
		for (const type of ['Pick<TWorld, "runtime">', "IQuadStore | undefined", `Readonly<${LEDGER}>`])
			expect(findingsOf({ "a.ts": taking(type, ["a", "b", "c"]).join("\n") }), type).toHaveLength(3);
	});

	it("is found through a re-export of the port", () => {
		const text = ['import type { TMail } from "./index.js";', ...taking("TMail", ["a", "b", "c"])].join("\n");
		expect(findingsOf({ "area/index.ts": 'export type { TMail } from "./ports.js";', "area/a.ts": text })).toHaveLength(3);
	});
});

describe("a file is admitted", () => {
	it("where two functions take the port, and a function that isn't exported takes it", () => {
		const text = [imports("TMail"), ...taking("TMail", ["first", "second"]), "function third(mail: TMail) {}"].join("\n");
		expect(findingsOf({ "area/a.ts": text })).toEqual([]);
	});

	it("where what the functions share holds no operation: a string union, a plain data type, members picked without one, or a type no ports.ts declares", () => {
		for (const type of ["TMode", "TStated", "TNamed"]) expect(findingsOf({ "area/a.ts": [imports(type), ...taking(type, ["a", "b", "c"])].join("\n") }), type).toEqual([]);
		for (const type of ['Pick<IBoth, "name">', 'Omit<IBoth, "now">', "Readonly<TStated> | undefined"])
			expect(findingsOf({ "area/a.ts": ['import type { IBoth, TStated } from "./ports.js";', ...taking(type, ["a", "b", "c"])].join("\n") }), type).toEqual([]);
		expect(findingsOf({ "area/a.ts": ["export type TMail = { send(): void };", ...taking("TMail", ["a", "b", "c"])].join("\n") })).toEqual([]);
	});

	it("where a class receives the port in its constructor", () => {
		const text = [imports("TMail"), "export class Sender { constructor(private readonly mail: TMail) {} a() {} b() {} c() {} }"].join("\n");
		expect(findingsOf({ "area/a.ts": text })).toEqual([]);
	});

	it("where three functions each take a different port", () => {
		const text = [
			'import type { TClock, TMail, TSender } from "./ports.js";',
			...["TClock", "TMail", "TSender"].map((type) => `export function read${type}(port: ${type}) {}`),
		].join("\n");
		expect(findingsOf({ "area/a.ts": text })).toEqual([]);
	});
});
