import ts from "typescript";
import { describe, expect, it } from "vitest";
import { DUPLICATES_BLOCK, DUPLICATES_SCHEMA_NAME, duplicateBlockFindings, duplicateSchemaNameFindings } from "./duplication-rules.js";

const parsedMap = (files: Record<string, string>) =>
	new Map(Object.entries(files).map(([path, source]) => [path, ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)]));

const EIGHT_LINE_BODY = [
	'const endpoint = readConfiguredEndpoint("https://service.example/api");',
	'const initialResponse = await postJson(endpoint, { prompt: inputPrompt, step: "start" });',
	'const correlationId = initialResponse.headers.get("x-correlation-identifier");',
	'const pollTarget = `${endpoint}/status/${encodeURIComponent(correlationId ?? "")}`;',
	'const statusPayload = await pollJsonUntilReady(pollTarget, { expectedStatus: "complete" });',
	"const artifactPath = statusPayload.outputs.primaryArtifact.locationPath;",
	"const finalResult = await fetchBinaryResource(`${endpoint}/download/${artifactPath}`);",
	"return { endpoint, correlationId, statusPayload, artifactPath, finalResult };",
];

describe("duplicate code block rule", () => {
	it("passes on distinct files and short snippets below eight lines", () => {
		const sources = parsedMap({
			"a.ts": `export async function alpha(inputPrompt: string) {\n${EIGHT_LINE_BODY.slice(0, 6).join("\n")}\n}\n`,
			"b.ts": `export async function beta(inputPrompt: string) {\n${EIGHT_LINE_BODY.slice(0, 6).join("\n")}\nreturn "different";\n}\n`,
		});
		expect(duplicateBlockFindings(sources)).toEqual([]);
	});

	it("flags an eight-plus line duplicated block across two files once at its start", () => {
		const extraLine = 'const verified = checkDigest(finalResult, "sha256");';
		const sources = parsedMap({
			"a.ts": `export async function first(inputPrompt: string) {\n${EIGHT_LINE_BODY.join("\n")}\n${extraLine}\n}\n`,
			"b.ts": `export async function second(inputPrompt: string) {\n${EIGHT_LINE_BODY.join("\n")}\n${extraLine}\n}\n`,
		});
		expect(duplicateBlockFindings(sources)).toEqual([{ file: "b.ts", finding: `${DUPLICATES_BLOCK} also in a.ts:2`, line: 2 }]);
	});

	it("flags an eight-plus line duplicated block repeated within a single file", () => {
		const sources = parsedMap({
			"single.ts": [
				"export async function first(inputPrompt: string) {",
				...EIGHT_LINE_BODY,
				"}",
				"export async function second(inputPrompt: string) {",
				...EIGHT_LINE_BODY,
				"}",
			].join("\n"),
		});
		expect(duplicateBlockFindings(sources)).toEqual([{ file: "single.ts", finding: `${DUPLICATES_BLOCK} also in single.ts:2`, line: 12 }]);
	});
});

describe("unique exported schema name rule", () => {
	it("passes when exported *Schema names are unique and ignores non-exported schemas", () => {
		const sources = parsedMap({
			"a.ts": "const LocalSchema = z.string();\nexport const AlphaSchema = z.object({ a: LocalSchema });\n",
			"b.ts": 'const LocalSchema = z.number();\nexport const BetaSchema = z.object({ b: LocalSchema });\nexport { AlphaSchema } from "./a.js";\n',
		});
		expect(duplicateSchemaNameFindings(sources)).toEqual([]);
	});

	it("flags when two source files export a *Schema constant with the same name", () => {
		const sources = parsedMap({ "a.ts": "export const SharedNameSchema = z.string();\n", "b.ts": "export const SharedNameSchema = z.object({ id: z.string() });\n" });
		expect(duplicateSchemaNameFindings(sources)).toEqual([{ file: "b.ts", finding: `${DUPLICATES_SCHEMA_NAME}: SharedNameSchema (also in a.ts:1)`, line: 1 }]);
	});
});
