/**
 * The rules over a repository's text: a downstream application's name, apart from the file that states the names, a safety
 * check over a class expression stated as an absence, a read of pages without a bound, and a stepper's steps declared without
 * declareSteps.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import * as ts from "../adapters/typescript-source.js";
import { gitEnv } from "../adapters/listed-files.js";
import {
	absenceCheckFindings,
	boundRefusalFindings,
	BUILDS_BOUND_REFUSAL,
	downstreamNameFindings,
	MOUNTS_ROUTE_OUTSIDE_SURFACE,
	MUTATES_PROCESS_ENV,
	processEnvFindings,
	callerKindFindings,
	callPrimitiveFindings,
	COMPARES_LEVELS,
	levelComparisonFindings,
	LISTED_UNUSED,
	variableReadFindings,
	STATES_CALLER_KIND,
	type TCallPrimitives,
	IMPORTS_CALL_CONTEXT_WHOLE,
	IMPORTS_CALL_PRIMITIVE,
	RE_EXPORTS_CALL_CONTEXT,
	READS_CLASS_NAME,
	READS_PROCESS_ENV,
	RESTATES_STEPPER,
	routeSurfaceFindings,
	stepperNameFindings,
	UNHELD_LINK,
	UNHELD_ON_BRANCH,
	UNRESOLVED_LINK,
	unresolvedLinkFindings,
} from "./surface-rules.js";

const repository = mkdtempSync(join(tmpdir(), "haibun-surface-"));
execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnv() });
mkdirSync(join(repository, "features"));
/** The lines of a feature the rules read, each joined from its words, so this file doesn't state the checks it holds. */
const FEATURE = [
	["given none as exactly", "0 individuals of SeqPath"],
	["not that individual", "Step:s1 is a Note"],
	["every Note is a prov:Entity"],
	["Acme ships it"],
	["given refuted as not that individual", "Step:s1 is a Note"],
];
writeFileSync(join(repository, "features", "a.feature"), FEATURE.map((words) => words.join(" ")).join("\n"));
writeFileSync(join(repository, "features", "rules.test.ts"), "names Acme");
afterAll(() => rmSync(repository, { recursive: true }));

describe("the rules over a repository's text", () => {
	it("finds each call primitive imported outside its boundaries, however the call is built, and leaves a narrow helper and a listed boundary", () => {
		const CONTEXT = "@haibun/core/lib/capability-context.js";
		const texts: Record<string, string> = {
			"src/builds.ts": `import { callerAt } from "${CONTEXT}"; const call = callerAt({ held: [], principal: undefined });`,
			"src/indirect.ts": `import { inCall, runInCall } from "../domains/capability-context.js"; const c = { ...inCall(), held: ["*"] }; runInCall(c, run);`,
			"src/quoted.ts": `import { runInCall as run } from "${CONTEXT}"; run({ ...inCall(), "held": ["*"], ["principal"]: p, ...patch }, go);`,
			"src/widens.ts": `import { runReadingAsTheInstance, runAuthorizedWith, readerAt, recordingTheCall } from "${CONTEXT}";`,
			"src/whole.ts": `import * as context from "${CONTEXT}"; const loaded = import("${CONTEXT}");`,
			"src/re-exports.ts": `export { runInCall } from "${CONTEXT}";`,
			"src/narrows.ts": `import { runNested, runReadingAt, type TCallContext } from "${CONTEXT}"; import type { runInCall } from "${CONTEXT}"; runNested(run);`,
			"src/writes.ts": `import { runUnrecorded, runWritingIn, runDelegatedWrites, readingAsStated } from "${CONTEXT}";`,
			"src/boundary.ts": `import { callerAt, runInCall } from "${CONTEXT}"; runInCall(callerAt({ held, principal }), run);`,
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		const boundary = { "src/boundary.ts": "the boundary of a call", "src/narrows.ts": "imports the type of it alone" };
		const allowed: TCallPrimitives = {
			runInCall: boundary,
			callerAt: boundary,
			runAuthorizedWith: {},
			runAnothersText: {},
			readerAt: {},
			runReadingAsTheInstance: {},
			recordingTheCall: {},
			runUnrecorded: {},
			runAsPart: {},
			runReadingHostFields: {},
			runReadingEveryTypeAt: {},
			startedCall: {},
			holdingGrants: {},
			runWritingIn: {},
			writingAsCycle: {},
			runDelegatedWrites: {},
			runAsTaken: {},
			readingAsStated: {},
			resumingCall: {},
			runAttributedTo: {},
			runAsOf: {},
			runAsOfTime: {},
			runInTurn: {},
			runAsInstance: {},
			runAssuming: {},
			runInvoked: {},
			verifiedCallerAt: {},
			admitNamedConnection: {},
			mountedStore: {},
		};
		expect(callPrimitiveFindings(sources, allowed).map(({ file, finding }) => `${file}: ${finding}`)).toEqual([
			`src/builds.ts: ${IMPORTS_CALL_PRIMITIVE}: callerAt`,
			`src/indirect.ts: ${IMPORTS_CALL_PRIMITIVE}: runInCall`,
			`src/quoted.ts: ${IMPORTS_CALL_PRIMITIVE}: runInCall`,
			...["runReadingAsTheInstance", "runAuthorizedWith", "readerAt", "recordingTheCall"].map((primitive) => `src/widens.ts: ${IMPORTS_CALL_PRIMITIVE}: ${primitive}`),
			`src/whole.ts: ${IMPORTS_CALL_CONTEXT_WHOLE}`,
			`src/whole.ts: ${IMPORTS_CALL_CONTEXT_WHOLE}`,
			`src/re-exports.ts: ${RE_EXPORTS_CALL_CONTEXT}`,
			...["runUnrecorded", "runWritingIn", "runDelegatedWrites", "readingAsStated"].map((primitive) => `src/writes.ts: ${IMPORTS_CALL_PRIMITIVE}: ${primitive}`),
			`src/narrows.ts: ${LISTED_UNUSED}: runInCall`,
			`src/narrows.ts: ${LISTED_UNUSED}: callerAt`,
		]);
	});

	it("finds a call's kind stated outside the call context, however it is stated, and leaves a read of it and the call context itself", () => {
		const KIND = ["caller", "Kind"].join("");
		const texts: Record<string, string> = {
			"src/literal.ts": `runInCall({ ...call, ${KIND}: "direct" }, run);`,
			"src/quoted.ts": `const c = { "${KIND}": kind };`,
			"src/shorthand.ts": `const ${KIND} = "direct"; const c = { ...call, ${KIND} };`,
			"src/assigns.ts": `call.${KIND} = "direct"; call["${KIND}"] = "direct";`,
			"src/reads.ts": `const { ${KIND}, agent } = attribution; const manual = call.${KIND} === "direct";`,
			"src/lib/domains/capability-context.ts": `const ACTUALITY_CALL = { ${KIND}: "instance" };`,
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		expect(callerKindFindings(sources).map(({ file }) => file)).toEqual(["src/literal.ts", "src/quoted.ts", "src/shorthand.ts", "src/assigns.ts", "src/assigns.ts"]);
		expect(new Set(callerKindFindings(sources).map(({ finding }) => finding))).toEqual(new Set([STATES_CALLER_KIND]));
	});

	it("finds the refusal of a count past its bound built by hand, and leaves the builder, a bound that isn't a count and a test", () => {
		const byHand = "const refused = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(read), held: String(MOST) };";
		const texts: Record<string, string> = {
			"src/reads.ts": byHand,
			"src/built.ts": "const refused = boundRefusal(EXCEEDED_BOUND.records, read, MOST, remedy);",
			"src/expiry.ts": "const refused = { cause: REFUSAL_CAUSE.exceeds, bound: exceeded.kind, stated: exceeded.value, held };",
			"src/domains/refusal-terms.ts": byHand,
			"src/reads.test.ts": byHand,
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		expect(boundRefusalFindings(sources)).toEqual([{ file: "src/reads.ts", finding: BUILDS_BOUND_REFUSAL, line: 1 }]);
	});

	it("finds a safety check stated as an absence, and leaves a positive check and an expected refutation a line reads", () => {
		expect(absenceCheckFindings(repository, ["features"], []).map(({ line, finding }) => `${line} ${finding}`)).toEqual([
			"1 states a safety check as an absence of a class expression's members",
			"2 states a safety check as a negated membership",
		]);
	});

	it("finds a relative link whose path is missing from the repository, and leaves a link that resolves, a URL, a fragment and a link quoted as code", () => {
		mkdirSync(join(repository, "docs"), { recursive: true });
		const document = [
			"[here](a.md) [there](missing.md) [a part](a.md#part) [elsewhere](https://example.com/x.md) [above](#top)",
			"`[quoted](gone.md)` and a span `[that](crosses",
			"a line.md)` ```",
			"[fenced](gone.md)",
			"```",
			"[moved](../features/gone.feature)",
		].join("\n");
		writeFileSync(join(repository, "docs", "a.md"), document);
		expect(unresolvedLinkFindings(repository, ["docs"], []).map(({ line, finding }) => `${line} ${finding}`)).toEqual([`1 ${UNRESOLVED_LINK}`, `6 ${UNRESOLVED_LINK}`]);
	});

	it("finds a link to a path the repository doesn't hold, through a symbolic link or outside its root", () => {
		mkdirSync(join(repository, "docs"), { recursive: true });
		const outside = mkdtempSync(join(tmpdir(), "outside-"));
		writeFileSync(join(outside, "b.md"), "");
		symlinkSync(outside, join(repository, "linked"));
		writeFileSync(join(repository, "docs", "a.md"), `[held](a.md)\n[linked](../linked/b.md)\n[outside](${relative(join(repository, "docs"), join(outside, "b.md"))})`);
		expect(unresolvedLinkFindings(repository, ["docs"], []).map(({ line, finding }) => `${line} ${finding}`)).toEqual([`2 ${UNHELD_LINK}`, `3 ${UNHELD_LINK}`]);
		rmSync(outside, { recursive: true });
	});

	it("finds a link to a file or a directory on GitHub that its branch doesn't hold, read from a checkout beside the repository, and leaves a branch no checkout fetched", () => {
		const parent = mkdtempSync(join(tmpdir(), "haibun-checkouts-"));
		const linking = join(parent, "linking");
		const linked = join(parent, "linked");
		const author = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
		const git = (cwd: string, ...args: string[]) => execFileSync("git", [...author, ...args], { cwd, env: gitEnv() });
		for (const dir of [linking, linked]) {
			mkdirSync(join(dir, "docs"), { recursive: true });
			git(dir, "init", "-q");
		}
		mkdirSync(join(linked, "kept"));
		for (const file of ["held.md", "kept/held.md"]) writeFileSync(join(linked, file), "");
		git(linked, "add", "held.md", "kept/held.md");
		git(linked, "commit", "-q", "-m", "held");
		git(linked, "remote", "add", "origin", "git@github.com:acme/linked.git");
		git(linked, "update-ref", "refs/remotes/origin/main", "HEAD");
		const at = (branch: string, path: string) => `[${path}](https://github.com/acme/linked/blob/${branch}/${path})`;
		const directory = (path: string) => `[${path}](https://github.com/acme/linked/tree/main/${path})`;
		const links = [at("main", "held.md"), at("main", "gone.md"), at("unfetched", "gone.md"), "[x](https://github.com/acme/other/blob/main/x.md)", at("main", "kept/held.md")];
		writeFileSync(join(linking, "docs", "a.md"), [...links, directory("kept"), directory("kept/"), directory("gone/")].join("\n"));
		expect(unresolvedLinkFindings(linking, ["docs"], []).map(({ line, finding }) => `${line} ${finding}`)).toEqual([`2 ${UNHELD_ON_BRANCH}`, `8 ${UNHELD_ON_BRANCH}`]);
		rmSync(parent, { recursive: true });
	});

	it("finds a link a markdown renderer doesn't follow: a compact IRI, and a record the document doesn't declare", () => {
		mkdirSync(join(repository, "docs"), { recursive: true });
		const links = ["[a row:requires](#Action:a)", "[done:actionStatus](schema:CompletedActionStatus)", "[spec:cites](#File:docs/a.md)"];
		writeFileSync(join(repository, "docs", "a.md"), `<a id="Action:a"></a> ${links.join("\n")}`);
		expect(unresolvedLinkFindings(repository, ["docs"], []).map(({ line, finding }) => `${line} ${finding.split(",")[0]}`)).toEqual([
			'2 "schema:CompletedActionStatus" is a compact IRI',
			'3 "#File:docs/a.md" names a record this document doesn\'t declare',
		]);
	});

	it("finds a downstream name apart from the file that states the names", () => {
		const found = downstreamNameFindings(repository, ["features"], { names: ["Acme"], statedIn: "features/rules.test.ts" }, []);
		expect(found.map(({ file, line }) => `${file}:${line}`)).toEqual(["features/a.feature:4"]);
	});

	it("finds route mounting, .app access, and Hono construction outside allowed routeMounters", () => {
		const texts: Record<string, string> = {
			"src/allowed.ts": "webserver.addRoute('get', '/ok', P, fn); webserver.addAll('/mcp', P, fn); new Hono(); webserver.app.use('/x', mw);",
			"src/add-route.ts": "webserver.addRoute('get', '/bad', P, fn);",
			"src/add-route-if-absent.ts": "webserver.addRouteIfAbsent('get', '/bad', P, fn);",
			"src/add-all.ts": "webserver.addAll('/bad', P, fn);",
			"src/add-rpc.ts": "webserver.addRpcMethods('bad.', P, methods);",
			"src/static.ts": "webserver.addFolder(a, '/a', P);",
			"src/use.ts": "router.use('/x', mw);",
			"src/app-access.ts": "const x = webserver.app; const y = webserver['app'];",
			"src/new-hono.ts": "const h = new Hono(); const h2 = new mod.Hono();",
			"src/clean.ts": "const ok = 1;",
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		const findings = routeSurfaceFindings(sources, ["src/allowed.ts"]);
		expect(new Set(findings.map(({ file }) => file))).toEqual(
			new Set(["src/add-route.ts", "src/add-route-if-absent.ts", "src/add-all.ts", "src/add-rpc.ts", "src/static.ts", "src/use.ts", "src/app-access.ts", "src/new-hono.ts"]),
		);
		expect(new Set(findings.map(({ finding }) => finding))).toEqual(new Set([MOUNTS_ROUTE_OUTSIDE_SURFACE]));
	});

	it("finds each stepper's name stated beside its one exported constant, and each class name read outside constructorName", () => {
		const texts: Record<string, string> = {
			"src/domains/stepper-names.ts": 'export const PAGE_STEPPER = "PageStepper"; const UNEXPORTED = "OtherStepper";',
			"src/second.ts": 'export const PAGES = "PageStepper";',
			"src/finds.ts": 'const page = findStepper(steppers, "PageStepper"); const found = steppers.find((s) => s.constructor.name === wanted);',
			"src/lib/domains/constructor-name.ts": "export const constructorName = (value: object): string => value.constructor.name;",
			"src/says.ts": 'throw new Error("PageStepper needs a port");',
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		expect(stepperNameFindings(sources, new Set(["PageStepper", "OtherStepper"])).map(({ file, finding }) => `${file}: ${finding}`)).toEqual([
			`src/domains/stepper-names.ts: ${RESTATES_STEPPER}: OtherStepper`,
			`src/second.ts: ${RESTATES_STEPPER}: PageStepper`,
			`src/finds.ts: ${RESTATES_STEPPER}: PageStepper`,
			`src/finds.ts: ${READS_CLASS_NAME}`,
		]);
	});

	it("finds each comparison of a level with a limit outside levelComparisons, however it is imported", () => {
		const texts: Record<string, string> = {
			"src/listed.ts": 'import { withinAccess } from "@haibun/core/lib/resources.js"; export const reads = withinAccess(level, limit);',
			"src/named.ts": 'import { levelsWithin } from "@haibun/core/lib/resources.js";',
			"src/whole.ts": 'import * as resources from "@haibun/core/lib/resources.js"; export const reads = resources.withinAccess(level, limit);',
			"src/decides.ts": 'import { isReadable, readableBy } from "@haibun/core/lib/resources.js"; export const reads = isReadable(readableBy(bound, level), record, posted);',
			"src/equals.ts": 'import { Access } from "@haibun/core/lib/resources.js"; export const isOpen = (record) => record.accessLevel !== Access.confidential;',
			"src/states.ts": 'import { Access } from "@haibun/core/lib/resources.js"; export const level = Access.confidential;',
			"src/compares.test.ts": 'import { Access } from "@haibun/core/lib/resources.js"; expect(level === Access.confidential).toBe(true);',
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		expect(
			levelComparisonFindings(sources, { "src/listed.ts": "which view a turn carries", "src/states.ts": "nothing" }).map(({ file, finding }) => `${file}: ${finding}`),
		).toEqual([
			`src/named.ts: ${COMPARES_LEVELS}: levelsWithin`,
			`src/whole.ts: ${COMPARES_LEVELS}: withinAccess`,
			`src/equals.ts: ${COMPARES_LEVELS}: Access.confidential`,
			`src/states.ts: ${LISTED_UNUSED}: a comparison of levels`,
		]);
	});

	it("finds a read of a variable outside the one file whose functions read it, and leaves a statement of its name", () => {
		const texts: Record<string, string> = {
			"src/reader.ts": 'export const OWNERS = "OWNERS"; export const owners = (env) => env[OWNERS];',
			"src/indexes.ts": 'import { OWNERS } from "./reader.js"; const held = heldEnvironment()[OWNERS];',
			"src/named.ts": "const held = env.OWNERS;",
			"src/quoted.ts": 'const held = env["OWNERS"];',
			"src/binds.ts": "const { [OWNERS]: held, ...rest } = env;",
			"src/says.ts": "export const refusal = `${OWNERS} isn't set`;",
			"src/reads.test.ts": "const held = env[OWNERS];",
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		expect(variableReadFindings(sources, { OWNERS: "src/reader.ts" }).map(({ file }) => file)).toEqual(["src/indexes.ts", "src/named.ts", "src/quoted.ts", "src/binds.ts"]);
	});

	it("allows process.env reads only in envReaders and refuses mutations anywhere", () => {
		const texts: Record<string, string> = {
			"src/entry-read.ts": "export const x = process.env.PORT;",
			"src/entry-mutates.ts": "process.env.PORT = '1'; delete process.env.OLD; Object.assign(process.env, { A: '1' });",
			"src/read-prop.ts": "export const a = process.env.SECRET;",
			"src/read-bracket.ts": "export const b = process['env'].SECRET;",
			"src/read-global.ts": "export const c = globalThis.process.env.SECRET;",
			"src/read-import.ts": "import { env } from 'node:process'; export const d = env.SECRET;",
			"src/read-ns-import.ts": "import * as proc from 'process'; export const e = proc.pid;",
			"src/type-only-import.ts": "import type { env } from 'node:process'; import { stdin } from 'process'; export { stdin };",
			"src/mutate-assign.ts": "process.env['X'] = '1'; process.env.X ??= '2';",
			"src/mutate-reflect.ts": "Object.defineProperty(process.env, 'X', { value: '1' }); Reflect.set(process.env, 'Y', '2'); Reflect.deleteProperty(process.env, 'Z');",
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.parseSource(file, text)]));
		const findings = processEnvFindings(sources, ["src/entry-read.ts", "src/entry-mutates.ts"]);
		const byFile = (file: string) => findings.filter((f) => f.file === file).map((f) => f.finding);
		expect(byFile("src/entry-read.ts")).toEqual([]);
		expect(byFile("src/type-only-import.ts")).toEqual([]);
		expect(byFile("src/entry-mutates.ts")).toEqual([MUTATES_PROCESS_ENV, MUTATES_PROCESS_ENV, MUTATES_PROCESS_ENV]);
		expect(byFile("src/read-prop.ts")).toEqual([READS_PROCESS_ENV]);
		expect(byFile("src/read-bracket.ts")).toEqual([READS_PROCESS_ENV]);
		expect(byFile("src/read-global.ts")).toEqual([READS_PROCESS_ENV]);
		expect(byFile("src/read-import.ts")).toEqual([READS_PROCESS_ENV]);
		expect(byFile("src/read-ns-import.ts")).toEqual([READS_PROCESS_ENV]);
		expect(byFile("src/mutate-assign.ts")).toEqual([MUTATES_PROCESS_ENV, MUTATES_PROCESS_ENV]);
		expect(byFile("src/mutate-reflect.ts")).toEqual([MUTATES_PROCESS_ENV, MUTATES_PROCESS_ENV, MUTATES_PROCESS_ENV]);
	});
});
