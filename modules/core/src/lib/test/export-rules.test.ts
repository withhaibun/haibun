import ts from "typescript";
import { describe, expect, it } from "vitest";
import { UNNAMED_EXPORT, unnamedExportFindings } from "./export-rules.js";

/** The findings of `files`, each file's source by its path, each as its file and what it found. */
const findingsOf = (files: Record<string, string>): string[] => {
	const sources = new Map(Object.entries(files).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
	return unnamedExportFindings(sources, Object.keys(files)).map(({ file, finding, line }) => `${file}:${line} ${finding}`);
};

describe("an export", () => {
	it("is found where no other line names it, whichever kind of declaration it is", () => {
		const declared = [
			"export const kept = 1;",
			"export function read() {}",
			"export class Held {}",
			"export type TKept = string;",
			"export interface TRead {}",
			"export enum Kind {}",
		];
		expect(findingsOf({ "a.ts": declared.join("\n") })).toEqual(["kept", "read", "Held", "TKept", "TRead", "Kind"].map((name, at) => `a.ts:${at + 1} ${UNNAMED_EXPORT}: ${name}`));
	});

	it("isn't found where its own module or another names it", () => {
		expect(findingsOf({ "a.ts": "export const kept = 1;\nexport const twice = kept * 2;", "b.mjs": 'import { twice } from "./a.js";' })).toEqual([]);
	});

	it("isn't found where it is its module's default, which each import names for itself", () => {
		expect(findingsOf({ "a.ts": "export default function setUp() {}" })).toEqual([]);
	});

	it("is found where only a comment or a text names it, and a name a module doesn't export isn't", () => {
		expect(findingsOf({ "a.ts": 'export const kept = 1;\n/** {@link kept} */\nconst text = "kept";' })).toEqual([`a.ts:1 ${UNNAMED_EXPORT}: kept`]);
	});
});
