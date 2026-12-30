import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testTempDir } from "../test/temp-dir.js";
import * as ts from "./typescript-source.js";

const PATH = "area/a.ts";
const SOURCE = `// lead\nexport const a = "x";\nexport function f() {\n\treturn a;\n}\n`;

describe("a TypeScript source read through TypeScript's native compiler", () => {
	it("keeps the path it was given, and each node's text, position and parent", () => {
		const source = ts.parseSource(PATH, SOURCE);
		const [constant, declared] = source.statements;
		expect(source.fileName).toBe(PATH);
		if (constant === undefined || declared === undefined) throw new Error("two statements");
		expect(constant.getText()).toBe('export const a = "x";');
		expect(source.getLineAndCharacterOfPosition(constant.getStart()).line).toBe(1);
		expect(constant.parent).toBe(source);
		expect(ts.getModifiers(constant)?.map(({ kind }) => kind)).toEqual([ts.SyntaxKind.ExportKeyword]);
		expect(ts.getLeadingCommentRanges(SOURCE, constant.pos)).toHaveLength(1);
		expect(ts.isFunctionDeclaration(declared) && declared.name?.text).toBe("f");
	});

	it("walks each child of a node, and stops at the first child whose visit returns a value", () => {
		const source = ts.parseSource(PATH, SOURCE);
		const strings: string[] = [];
		const visit = (node: ts.Node): void => {
			if (ts.isStringLiteralLike(node)) strings.push(node.text);
			ts.forEachChild(node, visit);
		};
		visit(source);
		expect(strings).toEqual(["x"]);
		expect(ts.forEachChild(source, (node) => (ts.isFunctionDeclaration(node) ? node.kind : undefined))).toBe(ts.SyntaxKind.FunctionDeclaration);
	});

	it("parses one path's later text as that text", () => {
		ts.parseSource(PATH, SOURCE);
		expect(ts.parseSource(PATH, SOURCE).statements).toHaveLength(2);
		expect(ts.parseSource(PATH, "const b = 1;").statements).toHaveLength(1);
	});

	it("reads JSON that holds comments and a trailing comma, and refuses text that isn't JSON", () => {
		expect(ts.jsonOf("tsconfig.json", '{ /* c */ "a": [1,], }')).toEqual({ a: [1] });
		expect(ts.jsonOf("list.json", '// lead\n[-1, "//not a comment",]')).toEqual([-1, "//not a comment"]);
		expect(() => ts.jsonOf("tsconfig.json", '{"a":')).toThrow("tsconfig.json");
	});

	it("reads a config's options and files, and refuses a config it can't read", () => {
		const directory = testTempDir("typescript-source-");
		writeFileSync(join(directory, "a.ts"), SOURCE);
		writeFileSync(join(directory, "tsconfig.json"), '{ "compilerOptions": { "noEmitOnError": true } }');
		const config = ts.projectConfigOf(join(directory, "tsconfig.json"));
		expect(config.options.noEmitOnError).toBe(true);
		expect(config.fileNames).toEqual([join(directory, "a.ts")]);
		expect(() => ts.projectConfigOf(join(directory, "absent.json"))).toThrow("absent.json");
	});
});
