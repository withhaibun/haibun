import ts from "typescript";
import { describe, expect, it } from "vitest";
import { HAIBUN_URN, HBN_ARTIFACT_PATH, N3_BUILT_INS, NAMESPACE, WEB_ANNOTATION_CONTEXT } from "../domains/vocabularies.js";
import { coinedIriFindings, compactIriFindings } from "./literal-rules.js";
import type { TSources } from "./repository-files.js";

/** The sources `files` states, each parsed under its path. */
const sourcesOf = (files: Record<string, string>): TSources =>
	new Map(Object.entries(files).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
const found = (files: Record<string, string>) => coinedIriFindings(sourcesOf(files)).map(({ file, finding }) => `${file}: ${finding}`);

describe("the IRIs written under a namespace vocabularies.ts declares", () => {
	it.each([
		["a URN of haibun's", HAIBUN_URN.actuality],
		["a namespace of a vocabulary", NAMESPACE.prov],
		["N3's built-ins", N3_BUILT_INS],
		["the Web Annotation context", WEB_ANNOTATION_CONTEXT],
	])("refuses %s written as a literal", (_name, iri) => {
		expect(found({ "src/a.ts": `export const x = "${iri}suffix";` })).toHaveLength(1);
	});

	it("refuses one written at the head of a template", () => {
		expect(found({ "src/a.ts": `export const x = (n: string) => \`${HAIBUN_URN.test}\${n}\`;` })).toHaveLength(1);
	});

	it("allows vocabularies.ts to declare them, and a module to name them through a constant", () => {
		expect(found({ "src/lib/domains/vocabularies.ts": `export const x = "${HAIBUN_URN.actuality}";`, "src/b.ts": "export const y = HAIBUN_URN.actuality;" })).toEqual([]);
	});

	it("refuses a compact IRI of haibun's prefix that vocabularies.ts declares a constant for", () => {
		expect(compactIriFindings(sourcesOf({ "src/a.ts": `export const x = "${HBN_ARTIFACT_PATH}";` }))).toHaveLength(1);
	});
});
