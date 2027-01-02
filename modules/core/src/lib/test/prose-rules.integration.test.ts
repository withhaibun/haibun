import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { gitEnv } from "../adapters/listed-files.js";
import {
	allowanceFrom,
	entryRefusal,
	NO_ALLOWANCE,
	notAllowanceRefusal,
	PROSE_RULE_IDS,
	PROSE_RULES,
	personsRefusal,
	ProseAllowanceSchema,
	proseOf,
	proseViolations,
	schemaPathRefusal,
	staleEntriesRefusal,
	type TAllowance,
	type TProseRuleId,
	type TProseViolation,
	unknownAllowanceKeysRefusal,
	violationsIn,
} from "./prose-rules.js";
import { FEATURE_HEADING } from "../domains/feature-headings.js";

const MARKDOWN = "notes.md";
const SOURCE = "source.ts";
const SCRIPT = "script.mjs";
const TEST_SOURCE = "source.test.ts";
const FEATURE = "walk.feature.ts";
const PLAIN_FEATURE = "walk.feature";
const SHELL = "run.sh";
const CONFIGURATION = "config.json";
const ALLOWED_FILE = "docs/allowed.md";
const THE_RUN = "the-run";
const BANNED_WORD = "banned-word";
const FIRST_PERSON = "first-person";
const SECOND_PERSON = "second-person";
const EM_DASH = "em-dash";
const DASH_SAMPLE = "a—b";
const PERSONS = { entries: [], persons: ["Wren", "Lawrence"] };

const rulesOf = (violations: TProseViolation[]) => violations.map(({ rule }) => rule);
const linesOf = (violations: TProseViolation[]) => violations.map(({ line, rule }) => [line, rule]);
const matchesOf = (violations: TProseViolation[]) => violations.map(({ rule, match }) => [rule, match]);

describe("PROSE_RULES", () => {
	it("states the plain operation to write for each rule id", () => {
		expect(PROSE_RULES.map(({ id }) => id)).toEqual([...PROSE_RULE_IDS]);
		for (const rule of PROSE_RULES) expect(rule.instead.length, rule.id).toBeGreaterThan(0);
	});
});

describe("each rule", () => {
	it("reports a definite reference to a run, which names actuality", () => {
		expect(rulesOf(violationsIn(MARKDOWN, "Restart the run and read its log."))).toEqual([THE_RUN]);
		expect(matchesOf(violationsIn(MARKDOWN, "The steppers this run holds. The rail spans the whole run."))).toEqual([
			[THE_RUN, "this run"],
			[THE_RUN, "the whole run"],
		]);
	});

	it("reports each banned word", () => {
		const violations = violationsIn(
			MARKDOWN,
			"It is honest. Honestly it is. Being straight. The altitude. A fold. It folds. Folded. Folding. A seam. Seams. The blast radius. Bake it. It bakes. Baked. Baking. A load-bearing line. Earn it. It earns. Earned. Earning. Paying. A cost. Costs. Armed.",
		);
		expect(rulesOf(violations)).toEqual(Array(24).fill(BANNED_WORD));
	});

	it("reports a string that addresses its reader, and leaves a comment and a quoted word", () => {
		expect(rulesOf(violationsIn(SOURCE, 'const SAID = "You can read your records here.";'))).toEqual([SECOND_PERSON, SECOND_PERSON]);
		expect(violationsIn(SOURCE, '// It is for you.\nconst SAID = "Records that can be read here.";')).toEqual([]);
	});

	it("reports each form of `mint`, which names a financial act rather than what the code does", () => {
		expect(rulesOf(violationsIn(MARKDOWN, "Mint an IRI. It mints one. It minted one. Minting one."))).toEqual(Array(4).fill(BANNED_WORD));
	});

	it("reports `honesty`, `dishonest` and the forms of `pay for`", () => {
		expect(rulesOf(violationsIn(MARKDOWN, "The honesty of it. A dishonest step. The renderer pays it. It paid. A call doesn't pay for it."))).toEqual(Array(5).fill(BANNED_WORD));
	});

	it("reports an em-dash, a spaced en dash and an escaped em-dash in a comment", () => {
		expect(rulesOf(violationsIn(MARKDOWN, "The store — the graph — holds it. It reads `string` – a domain. Pages 1–3 hold it."))).toEqual([EM_DASH, EM_DASH, EM_DASH]);
		expect(rulesOf(violationsIn(SOURCE, "// It is blocked \\u2014 so it falls back."))).toEqual([EM_DASH]);
		expect(violationsIn(SOURCE, 'const dash = "a \\\\u2014 b";')).toEqual([]);
	});

	it("reports the first person", () => {
		expect(rulesOf(violationsIn(MARKDOWN, "We read it. Our page holds ours. It reads us. Let's read it. I read it. I'm reading."))).toEqual(Array(7).fill(FIRST_PERSON));
		expect(rulesOf(violationsIn(MARKDOWN, "My verdict holds. It is mine. It reads me. I read it myself. We read it ourselves."))).toEqual(Array(7).fill(FIRST_PERSON));
	});

	it("reports the line a violation starts on", () => {
		expect(linesOf(violationsIn(MARKDOWN, "Intro.\n\nThe store\nis honest. Restart the\nrun now."))).toEqual([
			[4, BANNED_WORD],
			[4, THE_RUN],
		]);
	});
});

describe("allowed forms", () => {
	it("allows the first person of a fixture person a block names as its speaker", () => {
		expect(violationsIn(MARKDOWN, "Lawrence: I have known Bron since the reforms.", PERSONS)).toEqual([]);
		expect(rulesOf(violationsIn(MARKDOWN, "Lawrence: I have known Bron since the reforms."))).toEqual([FIRST_PERSON]);
	});

	it("allows a run counted among several, the run document, record or steps, and a run a block supervises", () => {
		expect(violationsIn(MARKDOWN, "Each test starts a run, and a run writes its log.")).toEqual([]);
		expect(violationsIn(MARKDOWN, "The run document reads the run record and the run steps.")).toEqual([]);
		expect(violationsIn(MARKDOWN, "The supervisor holds the child, so it reports when the run ends.")).toEqual([]);
	});

	it("allows I/O and a numbered part", () => {
		expect(violationsIn(MARKDOWN, "The stepper reads I/O.\n\n# Part I: the test layer")).toEqual([]);
	});

	it("doesn't read an identifier", () => {
		expect(violationsIn(MARKDOWN, "Names: honestFor, llm-honest, DOMAIN_HONEST, the-run, src/ours.ts and $us.")).toEqual([]);
	});

	it("doesn't read code in backticks, an address or an letter address", () => {
		expect(violationsIn(MARKDOWN, "Run `the run is honest` at https://example.com/ours or write to us@example.com.")).toEqual([]);
	});

	it("doesn't read a CSS declaration or a quoted keyword, and reads a comment among the declarations", () => {
		expect(violationsIn(SOURCE, "const style = `.panel { display: none; }`;\nconst policy = \"default-src 'none'\";")).toEqual([]);
		expect(rulesOf(violationsIn(SOURCE, "const style = `.panel { /* Our label shows at the bottom. */ display: none; }`;"))).toEqual([FIRST_PERSON]);
	});

	it("reads a stylesheet only through its comments", () => {
		const violations = violationsIn(SOURCE, "const styles = css`\n.none { flex: none; }\n.honest button { cursor: pointer; }\n/* Our controls show at the bottom. */\n`;");
		expect(linesOf(violations)).toEqual([[4, FIRST_PERSON]]);
	});

	it("reads a readable attribute of markup as its own sentence", () => {
		const violations = violationsIn(SOURCE, 'const tip = html`<input title="A round is one reply. Our turn fails." />`;');
		expect(matchesOf(violations)).toEqual([[FIRST_PERSON, "Our"]]);
	});

	it("skips a mention: a quoted span of one sentence, a quoted token, a quoted label and a cited test title", () => {
		expect(violationsIn(MARKDOWN, 'The rule names "the run", "honest" and "names our type". A panel reads "what I can do next".')).toEqual([]);
		expect(violationsIn(MARKDOWN, 'It records "honest" tabs. A card carries a "Let us" control. `a.test.ts` "reads our caller" holds it.')).toEqual([]);
		expect(rulesOf(violationsIn(MARKDOWN, "The run is done. It is honest. It reports a run."))).toEqual([THE_RUN, BANNED_WORD]);
	});

	it("doesn't read a word an arrow joins", () => {
		expect(violationsIn(MARKDOWN, "Grant → honest and fold → bake were in place. Alice -> mints -> Bob.")).toEqual([]);
		expect(rulesOf(violationsIn(MARKDOWN, "←/→ folds the column."))).toEqual([BANNED_WORD]);
	});

	it("doesn't read a step pattern, a literal type, a property key, a module specifier, a selector or a query", () => {
		const violations = violationsIn(
			SOURCE,
			'import "the run";\ntype TMode = "the run";\nconst steps = { knows: { gwta: "the run decides {what}", exact: "the run knows" } };\nconst keys = { "the run": 1 };\ndocument.querySelector("our panel");\nnew RegExp("the run");\nengine.query("SELECT the run FROM us");\nrpcAnswer({ error: "the run knows" });\nactionOKWithProducts({ count: "our count" });',
		);
		expect(violations).toEqual([]);
	});

	it("doesn't read a value a test asserts, and reads the message of the assertion", () => {
		const violations = violationsIn(SOURCE, 'expect(read("the run knows")).toBe("ours");\nexpect(value, "The store is honest.").toEqual("the run");');
		expect(linesOf(violations)).toEqual([[2, BANNED_WORD]]);
	});

	it("doesn't read JSON, a record's content or a fixture person's question", () => {
		const violations = violationsIn(
			SOURCE,
			'const line = \'{"in":"given our answer as ready"}\';\nconst letter = { subject: "We meet", body: "I will be there." };\nconst send = (id: string, body: string) => id + body;\nsend("1", "Let us meet.");\naskExchange("What did I say?");',
		);
		expect(violations).toEqual([]);
	});

	it("reads a test title, an error message and a description as prose", () => {
		const violations = violationsIn(
			SOURCE,
			'it("folds the order", () => {\n\tthrow new Error("The store is honest.");\n});\nconst step = { description: "The step bakes it." };\nclass Echo { description = "Steps that mint a ping."; }',
		);
		expect(linesOf(violations)).toEqual([
			[1, BANNED_WORD],
			[2, BANNED_WORD],
			[4, BANNED_WORD],
			[5, BANNED_WORD],
		]);
	});

	it("reads a test's strings as prose only where they are a title, a message, a description or feature text", () => {
		const violations = violationsIn(
			TEST_SOURCE,
			'const reply = "I need to ask host 9.";\nfunction within(what: string) { throw new Error(`${what}: late`); }\nwithin("the store is honest");\nit.each([1])("folding %i reports it", () => {});\nconst named = { description: "Steps that mint a ping." };\nactionNotOK(`reads at ${level ?? "our ceiling"}`);',
		);
		expect(linesOf(violations)).toEqual([
			[3, BANNED_WORD],
			[4, BANNED_WORD],
			[5, BANNED_WORD],
			[6, FIRST_PERSON],
		]);
	});

	it("doesn't read a test title its test passes as input", () => {
		expect(violationsIn(TEST_SOURCE, 'it("Given I test", () => {\n\texpect(parse("Given I test")).toBe("test");\n});')).toEqual([]);
	});

	it("reads a template nested in a substitution as part of its sentence", () => {
		const violations = violationsIn(SOURCE, 'const named = `step ${name}${passed ? ` folding as ${other}` : ""}`;');
		expect(matchesOf(violations)).toEqual([[BANNED_WORD, "folding"]]);
	});

	it("doesn't read a licence notice a derived file carries", () => {
		const header =
			"/**\n * Copyright (c) Microsoft Corporation.\n *\n * Unless required by applicable law or agreed to in writing, we distribute our software\n *\n * Derived from upstream. Changed: it folds the tab.\n */";
		expect(linesOf(violationsIn(SOURCE, header))).toEqual([[6, BANNED_WORD]]);
	});

	it("doesn't read fenced code", () => {
		expect(violationsIn(MARKDOWN, "Text.\n\n```ts\n// the run knows nothing\n```\n\n~~~\nnothing\n~~~")).toEqual([]);
	});
});

describe("feature text", () => {
	it("reads a feature's sentences and headings, and leaves its steps and the invocations it declares", () => {
		const violations = violationsIn(
			FEATURE,
			`export const features = {
	Walk: [
		'given ours as "x"',
		"${FEATURE_HEADING.wayfare}: Ours queues",
		"waypoint Ours waits with variable n is 0",
		"Ours waits",
		"Ours queues",
		"Ours is checked.",
		"When I have ours",
		"Feature: Ours recurses",
	],
};`,
		);
		expect(linesOf(violations)).toEqual([
			[4, FIRST_PERSON],
			[8, FIRST_PERSON],
			[10, FIRST_PERSON],
		]);
	});

	it("leaves a wayfare heading whose name a waypoint declares", () => {
		const content = `${FEATURE_HEADING.wayfare}: Our data\\nwaypoint Our data with variable d exists\\nensure Our data`;
		expect(violationsIn(SOURCE, `const feature = { path: "/f.feature", content: "${content}" };`)).toEqual([]);
	});

	it("reads a line that opens with markup or a quoted sentence, and a step's quoted argument that holds a sentence", () => {
		const violations = violationsIn(
			FEATURE,
			`export const features = {
	Walk: [
		"**The store** is honest",
		'"Every address asks its visitors to sign in — once"',
		'ask model "local" prompt "Say what the test run reported. Name our record."',
	],
};`,
		);
		expect(linesOf(violations)).toEqual([
			[3, BANNED_WORD],
			[4, EM_DASH],
			[5, FIRST_PERSON],
		]);
	});

	it("reads a builder's prose arguments as prose, its statements as steps, and its other arguments as a step's values", () => {
		const violations = violationsIn(
			FEATURE,
			`export const features = {
	Walk: [
		scenario({ scenario: "The store is honest" }),
		annotate({ role: "folds whether it holds", note: "It is our finding." }),
		given({ what: "x", value: '"The store is honest"', confidence: "honest since then" }),
		notThat({ statement: "given ours as 1" }),
	],
};
const clauseSuffix = (clause: string) => { throw new Error(\`clause \${clause} lacks our opening\`); };`,
		);
		expect(linesOf(violations)).toEqual([
			[3, BANNED_WORD],
			[4, BANNED_WORD],
			[4, FIRST_PERSON],
			[9, FIRST_PERSON],
		]);
	});

	it("reads every feature a conditional export holds", () => {
		expect(linesOf(violationsIn(FEATURE, 'export const features = ready ? { Walk: ["The store is honest."] } : {};'))).toEqual([[1, BANNED_WORD]]);
	});

	it("reads a unit test's feature text a line at a time, through every declaration a runner names", () => {
		expect(linesOf(violationsIn(SOURCE, 'const content = "given ours as 1\\nOurs is set.";\nawait passWithDefaults(content, []);'))).toEqual([[1, FIRST_PERSON]]);
		const twice =
			'it("a", async () => {\n\tconst feature = { path: "/a", content: "given ours as 1" };\n\tawait passWithDefaults([feature], []);\n});\nit("b", async () => {\n\tconst feature = { path: "/b", content: "given us as 2" };\n\tawait passWithDefaults([feature], []);\n});';
		expect(violationsIn(SOURCE, twice)).toEqual([]);
	});

	it("reads a plain feature file as feature text", () => {
		expect(linesOf(violationsIn(PLAIN_FEATURE, `We set up the variables.\ngiven x as 1\nFeature: First feature\nWhen I have a test`))).toEqual([[1, FIRST_PERSON]]);
	});
});

describe("other files", () => {
	it("reads a script's comments and strings", () => {
		expect(rulesOf(violationsIn(SCRIPT, '// Errors if our version lacks a suffix.\nconsole.log("We graduate it.");'))).toEqual([FIRST_PERSON, FIRST_PERSON]);
	});

	it("reads a shell script's comments as Markdown and the text it echoes, and not its first line", () => {
		const violations = violationsIn(
			SHELL,
			'#!/bin/sh\n# With our filter the whole base runs.\n#\n# Ask the agent to run it.\necho "agent: our config.json is missing in $BASE" >&2',
		);
		expect(linesOf(violations)).toEqual([
			[2, FIRST_PERSON],
			[5, FIRST_PERSON],
		]);
	});

	it("reads a test group's configuration descriptions", () => {
		const violations = violationsIn(CONFIGURATION, '{\n\t"description": "An instance this run launches.",\n\t"name": "the run"\n}');
		expect(linesOf(violations)).toEqual([[2, THE_RUN]]);
	});
});

describe("proseOf", () => {
	it("reads comments through the compiler, so a comment marker inside a string isn't a comment", () => {
		expect(proseOf(SOURCE, '#!/usr/bin/env node\n/// <reference types="node" />\nconst u = "a // b";\n// A note.\nconst v = 1; /* A trailing note. */')).toEqual([
			{ line: 3, text: "a // b", kind: "string" },
			{ line: 4, text: "A note.", kind: "comment" },
			{ line: 5, text: "A trailing note.", kind: "comment" },
		]);
	});

	it("numbers each line of a JSDoc block and a template", () => {
		expect(proseOf(SOURCE, "/**\n * First line.\n * Second line.\n */\nconst t = `One line\nanother line`;")).toEqual([
			{ line: 2, text: "First line.", kind: "comment" },
			{ line: 3, text: "Second line.", kind: "comment" },
			{ line: 5, text: "One line", kind: "string" },
			{ line: 6, text: "another line", kind: "string" },
		]);
	});

	it("reads a template's substitution as a placeholder within its line", () => {
		const [segment] = proseOf(SOURCE, "const t = `Our ${count} records`;");
		expect(segment?.text).toMatch(/^Our \$\{…\} records$/);
		expect(rulesOf(violationsIn(SOURCE, "const t = `Our ${count} records`;"))).toEqual([FIRST_PERSON]);
	});

	it("reads a literal haibun quotes as a whole without its quotes", () => {
		expect(proseOf(SOURCE, "const text = '\"A note this run holds.\"';")).toEqual([{ line: 1, text: "A note this run holds.", kind: "string" }]);
	});

	it("reads a Markdown line outside fenced code", () => {
		expect(proseOf(MARKDOWN, "# Title\n\n```\ncode line\n```\nA closing line.")).toEqual([
			{ line: 1, text: "# Title", kind: "markdown" },
			{ line: 6, text: "A closing line.", kind: "markdown" },
		]);
	});
});

describe("allowance", () => {
	it("removes the violation an entry names by file, rule and the text that contains it", () => {
		const allow = (file: string, rule: TProseRuleId, text: string): TAllowance => ({ entries: [{ file, rule, text, reason: "The sample allows it." }], persons: [] });
		expect(linesOf(violationsIn(ALLOWED_FILE, "The store is honest.\n\nThe page is honest.", allow(ALLOWED_FILE, BANNED_WORD, "The store is honest")))).toEqual([[3, BANNED_WORD]]);
		expect(violationsIn(ALLOWED_FILE, "The store is honest.", allow("docs/other.md", BANNED_WORD, "The store is honest"))).toHaveLength(1);
		expect(violationsIn(ALLOWED_FILE, "The store is honest.", allow(ALLOWED_FILE, THE_RUN, "The store is honest"))).toHaveLength(1);
		expect(violationsIn(ALLOWED_FILE, "The store is honest.", allow(ALLOWED_FILE, BANNED_WORD, "The store"))).toHaveLength(1);
	});

	it("removes each violation of the rule in the file where the entry states no text", () => {
		const whole: TAllowance = { entries: [{ file: ALLOWED_FILE, rule: BANNED_WORD, reason: "The sample allows the whole file." }], persons: [] };
		const text = "The store is honest.\n\nThe page is honest.";
		expect(violationsIn(ALLOWED_FILE, text, whole)).toEqual([]);
		expect(violationsIn("docs/other.md", text, whole)).toHaveLength(2);
	});

	it("checks an allowance for entries, each with a file, a rule, the text and a reason, and for persons, each a name", () => {
		const entry = { file: "a.md", rule: EM_DASH, text: "x", reason: "y" };
		expect(allowanceFrom({ $schema: "./schema.json", entries: [entry], persons: ["Wren"] }, "allowed.json")).toEqual({ entries: [entry], persons: ["Wren"] });
		expect(() => allowanceFrom({ $schema: 7, entries: [], persons: [] }, "allowed.json")).toThrow(schemaPathRefusal("allowed.json"));
		expect(() => allowanceFrom({ entries: [{ ...entry, rule: "other" }], persons: [] }, "allowed.json")).toThrow(entryRefusal("allowed.json", 0));
		expect(() => allowanceFrom({ entries: [{ ...entry, text: "" }], persons: [] }, "allowed.json")).toThrow(entryRefusal("allowed.json", 0));
		expect(() => allowanceFrom({ entries: [{ ...entry, extra: 1 }], persons: [] }, "allowed.json")).toThrow(entryRefusal("allowed.json", 0));
		expect(() => allowanceFrom({ entries: [], persons: [""] }, "allowed.json")).toThrow(personsRefusal("allowed.json"));
		expect(() => allowanceFrom({ entries: [], persons: [], extra: 1 }, "allowed.json")).toThrow(unknownAllowanceKeysRefusal("allowed.json", ["extra"]));
		expect(() => allowanceFrom([], "allowed.json")).toThrow(notAllowanceRefusal("allowed.json"));
	});
});

describe("proseViolations", () => {
	const made: string[] = [];
	afterEach(() => {
		for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
	});
	/** A repository in a temporary directory, holding each file at its path. */
	const repository = (files: Record<string, string>): string => {
		const root = mkdtempSync(join(tmpdir(), "prose-rules-"));
		made.push(root);
		execFileSync("git", ["init", "-q"], { cwd: root, env: gitEnv() });
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		return root;
	};

	it("reads the prose files under a root that the repository's listing holds, apart from links and excluded paths", () => {
		const root = repository({
			".gitignore": "node_modules\nbuild\ncapture\n",
			"docs/a.md": DASH_SAMPLE,
			"src/b.ts": "//Ours",
			"src/c.txt": DASH_SAMPLE,
			"scripts/d.sh": `# ${DASH_SAMPLE}`,
			"node_modules/d.md": DASH_SAMPLE,
			"build/e.md": DASH_SAMPLE,
			"capture/f.md": DASH_SAMPLE,
			"docs/excluded.md": DASH_SAMPLE,
		});
		symlinkSync(join(root, "docs/a.md"), join(root, "docs/link.md"));
		const files = proseViolations([root], { exclude: [/^docs\/excluded\.md$/] });
		expect(files.map(({ path, violations }) => [path, rulesOf(violations)])).toEqual([
			["docs/a.md", [EM_DASH]],
			["scripts/d.sh", [EM_DASH]],
			["src/b.ts", [FIRST_PERSON]],
		]);
	});

	it("reads each file once under several roots, where one root is under another and a file is given by itself", () => {
		const root = repository({ "docs/a.md": DASH_SAMPLE, "docs/more/b.md": DASH_SAMPLE, "src/c.ts": "//Ours", "notes.md": DASH_SAMPLE });
		const files = proseViolations([join(root, "src"), join(root, "docs"), join(root, "docs/more"), join(root, "notes.md"), join(root, "docs/a.md")], {});
		expect(files.map(({ path, violations }) => [path, rulesOf(violations)])).toEqual([
			["docs/a.md", [EM_DASH]],
			["docs/more/b.md", [EM_DASH]],
			["notes.md", [EM_DASH]],
			["src/c.ts", [FIRST_PERSON]],
		]);
	});

	it("removes an allowed violation, and throws for an entry that doesn't match one", () => {
		const root = repository({ "docs/a.md": DASH_SAMPLE });
		const allowance = (text: string): TAllowance => ({ ...NO_ALLOWANCE, entries: [{ file: "docs/a.md", rule: EM_DASH, text, reason: "The sample shows an allowed dash." }] });
		expect(proseViolations([root], { allowance: allowance(DASH_SAMPLE) })).toEqual([]);
		expect(() => proseViolations([root], { allowance: allowance("c—d") })).toThrow(staleEntriesRefusal(allowance("c—d").entries));
	});

	it("matches haibun-core-prose-allowed.schema.json, so an editor checks a prose allowance file as allowanceFrom reads it", async () => {
		const schema = `${JSON.stringify(ProseAllowanceSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}\n`;
		await expect(schema).toMatchFileSnapshot("../../../haibun-core-prose-allowed.schema.json");
	});
});
