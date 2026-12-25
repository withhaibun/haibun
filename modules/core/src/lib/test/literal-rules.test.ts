import ts from "typescript";
import { describe, expect, it } from "vitest";
import { HAIBUN_URN, hbnTerm, N3_BUILT_INS, NAMESPACE, WEB_ANNOTATION_CONTEXT } from "../domains/vocabularies.js";
import {
	builtAddressFindings,
	coinedIriFindings,
	compactIriFindings,
	LINE_RETYPES_A_MESSAGE,
	lineMessageFindings,
	markFindings,
	sharesAGlyph,
	statesNothing,
	symbolFindings,
	messageLiteralFindings,
	oneRelationFindings,
	outsideAddressFindings,
	RETYPES_A_MESSAGE,
	statedPortFindings,
	STATES_A_PORT,
	TESTS_ONE_RELATION,
	WRITES_A_MARK,
	WRITES_AN_OUTSIDE_ADDRESS,
} from "./literal-rules.js";
import type { TSources } from "./repository-files.js";
import { SYMBOLS } from "../domains/symbols.js";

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

describe("an address on another host that a source states as something to load", () => {
	const hosts = (text: string, file = "src/a.ts") => outsideAddressFindings(sourcesOf({ [file]: text })).map(({ finding }) => finding);
	const LOADED = "https://files.elsewhere.org";

	it.each([
		["a literal that is the address", `const x = "${LOADED}/a.js";`],
		["the head of a template", `const x = (v: string) => \`${LOADED}/\${v}/a.js\`;`],
		["a style's image", `const x = "a { background: url(${LOADED}/a.png) }";`],
		["an element's source", `const x = '<img src="${LOADED}/a.png">';`],
		["a style's import", `const x = '@import "${LOADED}/a.css"';`],
	])("refuses %s", (_name, text) => {
		expect(hosts(text)).toEqual([`${WRITES_AN_OUTSIDE_ADDRESS}: ${LOADED}`]);
		expect(builtAddressFindings({ "build/a.js": text.replace(": string", "") }), "in a built script too").toHaveLength(1);
	});

	it("allows an address that names something: a vocabulary's term, a specification, a reserved name, and a link within prose", () => {
		expect(hosts(`const x = ["${NAMESPACE.schema}image", "https://vocabulary.elsewhere.org/ns#", "https://json-schema.org/draft/2020-12/schema"];`)).toEqual([]);
		expect(hosts('const x = ["https://example.org/a.js", "http://localhost:8123/a.js", "http://127.0.0.1/a.js", "https://peer.example/a.js"];')).toEqual([]);
		expect(hosts(`const x = "Read how to set it at ${LOADED}/docs.";`)).toEqual([]);
	});

	it("allows the module that declares the hosts an operator's setting selects", () => {
		expect(hosts(`const x = "${LOADED}/v1";`, "src/domains/hosts.ts")).toEqual([]);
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
		expect(findings(`export const line = (type: string) => \`${tests("error", "contains", "\${lacksActionSaid(type)}")}\`;`)).toEqual([]);
		expect(findings(`export const lines = ['given probe as "the probe is unset"', '${glob("error", "*probe is unset*")}'];`)).toEqual([]);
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

describe("the symbols a source writes", () => {
	const VIEWS = ["src/views"];
	const marks = (files: Record<string, string>) => markFindings(sourcesOf(files), VIEWS).map(({ file, finding }) => `${file}: ${finding}`);

	it("are found in a literal and in a template, and not in a table of symbols or as an entry of one", () => {
		const files = {
			"src/says.ts": `console.log("${SYMBOLS.passed.glyph} done");`,
			"src/shows.ts": `const shown = (n) => html\`<b>\${n} ${SYMBOLS.refuted.glyph}</b>\`;`,
			"src/domains/symbols.ts": `export const SYMBOLS = { passed: { glyph: "${SYMBOLS.passed.glyph}" } };`,
			"src/reads.ts": "console.log(SYMBOLS.passed.glyph);",
		};
		expect(marks(files)).toEqual([`src/says.ts: ${WRITES_A_MARK}: ${SYMBOLS.passed.glyph}`, `src/shows.ts: ${WRITES_A_MARK}: ${SYMBOLS.refuted.glyph}`]);
	});

	it("aren't a bullet or an arrow, which prose writes for itself, apart from a view's", () => {
		const text = `const line = "${SYMBOLS.unmarked.glyph} one ${SYMBOLS.leadsTo.glyph} two";`;
		expect(marks({ "src/list.ts": text })).toEqual([]);
		expect(marks({ "src/views/list.ts": text, "src/views/list.test.ts": text })).toEqual([`src/views/list.ts: ${WRITES_A_MARK}: ${SYMBOLS.leadsTo.glyph}`]);
	});

	it("are any drawn character of a view, which core's table may not state", () => {
		expect(marks({ "src/views/head.ts": "const fit = html`<button>\u26F6 fit</button>`;" })).toEqual([`src/views/head.ts: ${WRITES_A_MARK}: \u26F6`]);
	});
});

describe("the tables of symbols", () => {
	const found = (files: Record<string, string>) => symbolFindings(sourcesOf(files)).map(({ file, finding }) => `${file}: ${finding}`);

	it("state one thing with each glyph, in whichever table and presentation it stands", () => {
		const files = {
			"core/domains/symbols.ts": `export const SYMBOLS = { play: { glyph: "${SYMBOLS.play.glyph}", label: "play", title: "Plays it" } } as const;`,
			"views/domains/symbols.ts":
				'export const VIEW_SYMBOLS = { run: { glyph: "\u25B6", label: "run", title: "Runs it" }, fit: { glyph: "\u26F6", label: "fit", title: "Fits it" } } as const;',
			"views/other.ts": `export const OTHER = { play: { glyph: "${SYMBOLS.play.glyph}", label: "play", title: "Plays it" } };`,
		};
		expect(found(files)).toEqual([`views/domains/symbols.ts: ${sharesAGlyph("run", "\u25B6", "play")}`]);
	});

	it("name each symbol and state what it means", () => {
		const table = 'export const SYMBOLS = { a: { glyph: "a", label: "", title: "A" }, b: { glyph: "b", label: "b", title: " " } };';
		expect(found({ "src/domains/symbols.ts": table })).toEqual([
			`src/domains/symbols.ts: ${statesNothing("a", "label")}`,
			`src/domains/symbols.ts: ${statesNothing("b", "title")}`,
		]);
	});
});
