import ts from "typescript";
import { describe, expect, it } from "vitest";
import { HAIBUN_URN, hbnTerm, N3_BUILT_INS, NAMESPACE, WEB_ANNOTATION_CONTEXT } from "../domains/vocabularies.js";
import {
	coinedIriFindings,
	compactIriFindings,
	LINE_RETYPES_A_MESSAGE,
	lineMessageFindings,
	markFindings,
	messageLiteralFindings,
	oneRelationFindings,
	RETYPES_A_MESSAGE,
	statedPortFindings,
	STATES_A_PORT,
	TESTS_ONE_RELATION,
	WRITES_A_MARK,
} from "./literal-rules.js";
import type { TSources } from "./repository-files.js";
import { CHECK_YES, ICON_DEFAULT, VERDICT_MARK } from "../domains/protocol.js";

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

describe("a message a test states as a literal", () => {
	const findings = (text: string) => messageLiteralFindings(sourcesOf({ "src/a.test.ts": text })).map(({ finding }) => finding);

	it.each([
		["a thrown error's message", `expect(() => f()).toThrow("the store is closed");`],
		["a rejected promise's message as a pattern", "await expect(f()).rejects.toThrow(/is closed/);"],
		["a message field", `expect(result.errorMessage).toContain("is closed");`],
		["a message field of a matcher's argument", `expect(result).toMatchObject({ ok: false, errorMessage: "is closed" });`],
		["a message field matched in place", `expect(result).toMatchObject({ errorMessage: expect.stringContaining("is closed") });`],
		["a template", "expect(() => f(n)).toThrow(`holds ${n} quads`);"],
	])("refuses %s", (_name, text) => {
		expect(findings(text)).toEqual([expect.stringContaining(RETYPES_A_MESSAGE)]);
	});

	it("allows a message the test writes itself, and one read from an export", () => {
		expect(findings(`const fake = () => { throw new Error("boom at the fake"); };\nexpect(fake).toThrow("boom");\nexpect(fake).toThrow(/^boom/);`)).toEqual([]);
		expect(findings("expect(() => f()).toThrow(STORE_CLOSED);\nexpect(() => f(n)).toThrow(quadsHeld(n));")).toEqual([]);
	});

	it("allows a literal that a matcher tests apart from a message", () => {
		expect(findings(`expect(result.status).toBe("running");\nexpect(names).toContain("a");`)).toEqual([]);
	});
});

describe("a message a line states as a literal", () => {
	const findings = (text: string) => lineMessageFindings(sourcesOf({ "features/a.feature.ts": text })).map(({ finding }) => finding);
	/** A line that tests the field `field` of a variable, joined here so this source doesn't state the line it tests. */
	const tests = (field: string, test: string, text: string): string => ["variable", `step.${field}`, test, `"${text}"`].join(" ");
	const glob = (field: string, text: string): string => ["matches", `step.${field}`, "with", `"${text}"`].join(" ");

	it.each([
		["a glob of a message field", `export const lines = ['${glob("error", "*uses only*")}'];`],
		["a text a message field contains", `export const lines = ['${tests("error", "contains", "refused by the HostCaveat")}'];`],
		["the words of a template beside its substitution", `export const line = (type: string) => \`${tests("error", "contains", "refused by the \${type}")}\`;`],
	])("refuses %s", (_name, text) => {
		expect(findings(text)).toEqual([expect.stringContaining(LINE_RETYPES_A_MESSAGE)]);
	});

	it("allows a message read from an export, and one the source writes itself", () => {
		expect(findings(`export const line = (type: string) => \`${tests("error", "contains", "\${outsideCaveatSaid(type)}")}\`;`)).toEqual([]);
		expect(findings(`export const lines = ['set probe to "the probe is unset"', '${glob("error", "*probe is unset*")}'];`)).toEqual([]);
	});

	it("allows a line that tests a field apart from a message, and a glob without words", () => {
		expect(findings(`export const lines = ['${glob("text", "*Sift the rye*")}', '${glob("error", "*")}'];`)).toEqual([]);
	});
});

describe("the port a test starts a server on", () => {
	const ports = (text: string) => statedPortFindings(sourcesOf({ "src/a.integration.test.ts": text })).map(({ finding }) => finding);
	it("is refused where the test states a number", () => {
		expect(ports("const port = 8135; const PEER_PORT = 8251;")).toEqual([`${STATES_A_PORT}: 8135`, `${STATES_A_PORT}: 8251`]);
	});
	it("is allowed where the host states a free one", () => {
		expect(ports("const port = await freePort(); const reported = 4;")).toEqual([]);
	});
});

describe("the marks a source writes", () => {
	const marks = (files: Record<string, string>) => markFindings(sourcesOf(files)).map(({ file, finding }) => `${file}: ${finding}`);

	it("are found in a literal and in a template, and not in the table that states them or as a constant", () => {
		const files = {
			"src/says.ts": `console.log("${CHECK_YES} done");`,
			"src/view.ts": `const shown = (n) => html\`<b>\${n} ${VERDICT_MARK.refuted}</b>\`;`,
			"src/lib/domains/protocol.ts": `export const CHECK_YES = "${CHECK_YES}";`,
			"src/reads.ts": "console.log(CHECK_YES);",
		};
		expect(marks(files)).toEqual([`src/says.ts: ${WRITES_A_MARK}: ${CHECK_YES}`, `src/view.ts: ${WRITES_A_MARK}: ${VERDICT_MARK.refuted}`]);
	});

	it("aren't a bullet, which prose writes for itself", () => {
		expect(marks({ "src/list.ts": `const line = "${ICON_DEFAULT} one";` })).toEqual([]);
	});
});
