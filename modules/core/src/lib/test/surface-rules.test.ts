/**
 * The rules over a repository's text: a downstream application's name, apart from the file that states the names, a safety
 * check over a class expression stated as an absence, a read of pages without a bound, and a stepper's steps declared without
 * declareSteps.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import ts from "typescript";
import { gitEnv } from "../adapters/listed-files.js";
import {
	absenceCheckFindings,
	downstreamNameFindings,
	MOUNTS_ROUTE_OUTSIDE_SURFACE,
	MUTATES_PROCESS_ENV,
	processEnvFindings,
	callPrimitiveFindings,
	type TCallPrimitives,
	IMPORTS_CALL_CONTEXT_WHOLE,
	IMPORTS_CALL_PRIMITIVE,
	RE_EXPORTS_CALL_CONTEXT,
	READS_PROCESS_ENV,
	routeSurfaceFindings,
	unboundedReadFindings,
	untypedStepsFindings,
	UNTYPED_STEPS,
	UNRESOLVED_LINK,
	unresolvedLinkFindings,
} from "./surface-rules.js";

const repository = mkdtempSync(join(tmpdir(), "haibun-surface-"));
execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnv() });
mkdirSync(join(repository, "features"));
/** The lines of a feature the rules read, each joined from its words, so this file doesn't state the checks it holds. */
const FEATURE = [
	["set none from exactly", "0 individuals of SeqPath"],
	["not that individual", "Step:s1 is a Note"],
	["every Note is a prov:Entity"],
	["Acme ships it"],
	["set refuted from not that individual", "Step:s1 is a Note"],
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
			"src/writes.ts": `import { runOutsideStep, runWritingIn, runDelegatedWrites, readingAsStated } from "${CONTEXT}";`,
			"src/boundary.ts": `import { callerAt, runInCall } from "${CONTEXT}"; runInCall(callerAt({ held, principal }), run);`,
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
		const boundary = ["src/boundary.ts"];
		const allowed: TCallPrimitives = {
			runInCall: boundary,
			callerAt: boundary,
			runAuthorizedWith: [],
			readerAt: [],
			runReadingAsTheInstance: [],
			recordingTheCall: [],
			runOutsideStep: [],
			runWritingIn: [],
			writingAsCycle: [],
			runDelegatedWrites: [],
			readingAsStated: [],
			resumingCall: [],
			runAttributedTo: [],
			runAsOf: [],
			runInTurn: [],
		};
		expect(callPrimitiveFindings(sources, allowed).map(({ file, finding }) => `${file}: ${finding}`)).toEqual([
			`src/builds.ts: ${IMPORTS_CALL_PRIMITIVE}: callerAt`,
			`src/indirect.ts: ${IMPORTS_CALL_PRIMITIVE}: runInCall`,
			`src/quoted.ts: ${IMPORTS_CALL_PRIMITIVE}: runInCall`,
			...["runReadingAsTheInstance", "runAuthorizedWith", "readerAt", "recordingTheCall"].map((primitive) => `src/widens.ts: ${IMPORTS_CALL_PRIMITIVE}: ${primitive}`),
			`src/whole.ts: ${IMPORTS_CALL_CONTEXT_WHOLE}`,
			`src/whole.ts: ${IMPORTS_CALL_CONTEXT_WHOLE}`,
			`src/re-exports.ts: ${RE_EXPORTS_CALL_CONTEXT}`,
			...["runOutsideStep", "runWritingIn", "runDelegatedWrites", "readingAsStated"].map((primitive) => `src/writes.ts: ${IMPORTS_CALL_PRIMITIVE}: ${primitive}`),
		]);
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

	it("finds a downstream name apart from the file that states the names", () => {
		const found = downstreamNameFindings(repository, ["features"], { names: ["Acme"], statedIn: "features/rules.test.ts" }, []);
		expect(found.map(({ file, line }) => `${file}:${line}`)).toEqual(["features/a.feature:4"]);
	});

	it("finds a read of pages without a bound, apart from an export and a test", () => {
		const unbounded = "readInPages(read, { offset: 0 }, Number.POSITIVE_INFINITY, 500);";
		const texts: Record<string, string> = {
			"src/reads.ts": unbounded,
			"src/bounded.ts": "readInPages(read, { offset: 0 }, LIMIT, 500);",
			"src/graph/pipelines/export-import.ts": unbounded,
			"src/reads.test.ts": unbounded,
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
		expect(unboundedReadFindings(sources).map(({ file, finding }) => `${file} ${finding}`)).toEqual(["src/reads.ts reads pages of records without a bound"]);
	});

	it("finds a stepper's steps set from an object literal or checked with satisfies, and leaves those declareSteps declares", () => {
		const texts: Record<string, string> = {
			"src/literal.ts": "class A { steps = { a: { gwta: 'a' } }; }",
			"src/satisfied.ts": "class B { steps = { b: { gwta: 'b' } } as const satisfies TStepperSteps; }",
			"src/declared-satisfied.ts": "class C { steps = declareSteps({ c: { gwta: 'c' } }) satisfies TStepperSteps; }",
			"src/declared.test.ts": "class D { steps = declareSteps({ d: { gwta: 'd' } }); }",
			"src/given.ts": "class E { steps = given; }",
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
		expect(untypedStepsFindings(sources).map(({ file }) => file)).toEqual(["src/literal.ts", "src/satisfied.ts", "src/declared-satisfied.ts"]);
		expect(new Set(untypedStepsFindings(sources).map(({ finding }) => finding))).toEqual(new Set([UNTYPED_STEPS]));
	});

	it("finds route mounting, .app access, and Hono construction outside allowed routeMounters", () => {
		const texts: Record<string, string> = {
			"src/allowed.ts": "webserver.addRoute('get', '/ok', P, fn); webserver.addAll('/mcp', P, fn); new Hono(); webserver.app.use('/x', mw);",
			"src/add-route.ts": "webserver.addRoute('get', '/bad', P, fn);",
			"src/add-route-if-absent.ts": "webserver.addRouteIfAbsent('get', '/bad', P, fn);",
			"src/add-all.ts": "webserver.addAll('/bad', P, fn);",
			"src/add-rpc.ts": "webserver.addRpcMethods('bad.', P, methods);",
			"src/static.ts": "webserver.checkAddStaticFolder('a', '/a', P);",
			"src/index-folder.ts": "webserver.checkAddIndexFolder('a', '/a', P);",
			"src/known-folder.ts": "webserver.addKnownStaticFolder('/tmp', '/a', P);",
			"src/use.ts": "router.use('/x', mw);",
			"src/app-access.ts": "const x = webserver.app; const y = webserver['app'];",
			"src/new-hono.ts": "const h = new Hono(); const h2 = new mod.Hono();",
			"src/clean.ts": "const ok = 1;",
		};
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
		const findings = routeSurfaceFindings(sources, ["src/allowed.ts"]);
		expect(new Set(findings.map(({ file }) => file))).toEqual(
			new Set([
				"src/add-route.ts",
				"src/add-route-if-absent.ts",
				"src/add-all.ts",
				"src/add-rpc.ts",
				"src/static.ts",
				"src/index-folder.ts",
				"src/known-folder.ts",
				"src/use.ts",
				"src/app-access.ts",
				"src/new-hono.ts",
			]),
		);
		expect(new Set(findings.map(({ finding }) => finding))).toEqual(new Set([MOUNTS_ROUTE_OUTSIDE_SURFACE]));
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
		const sources = new Map(Object.entries(texts).map(([file, text]) => [file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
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
