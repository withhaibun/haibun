import ts from "typescript";
import { describe, expect, it } from "vitest";
import { HAIBUN_URN, hbnTerm, N3_BUILT_INS, NAMESPACE, WEB_ANNOTATION_CONTEXT } from "../domains/vocabularies.js";
import { coinedIriFindings, compactIriFindings, oneRelationFindings, TESTS_ONE_RELATION } from "./literal-rules.js";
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

	it("refuses a term of haibun's prefix written as a literal, which a module coins through hbnTerm", () => {
		expect(compactIriFindings(sourcesOf({ "src/a.ts": `export const x = "${hbnTerm("anything")}";` }))).toHaveLength(1);
		expect(compactIriFindings(sourcesOf({ "src/a.ts": `export const x = hbnTerm("anything");` }))).toEqual([]);
	});
});

describe("an equality test with a relation of a hierarchy", () => {
	const findings = (text: string) => oneRelationFindings(sourcesOf({ "src/a.ts": text })).map(({ finding }) => finding);

	it("refuses one written through LinkRelations, through a constant bound to it, and as a case", () => {
		expect(findings("if (rel === LinkRelations.REQUIRES.rel) x();")).toEqual([`${TESTS_ONE_RELATION}: REQUIRES`]);
		expect(findings("const REQUIRED = LinkRelations.REQUIRES.rel;\nexport const is = (rel: string) => rel !== REQUIRED;")).toEqual([`${TESTS_ONE_RELATION}: REQUIRES`]);
		expect(findings("switch (rel) { case LinkRelations.ATTRIBUTED_TO.rel: break; }")).toEqual([`${TESTS_ONE_RELATION}: ATTRIBUTED_TO`]);
	});

	it("allows a test through the hierarchy, and an equality test with a relation outside any hierarchy", () => {
		expect(findings("if (isSubPropertyOf(rel, LinkRelations.INTERVAL_AFTER.rel)) x();")).toEqual([]);
		expect(findings("if (rel === LinkRelations.NAME.rel) x();")).toEqual([]);
	});
});
