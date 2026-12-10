import ts from "typescript";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { adapterAssertionFindings, ASSERTS_A_TYPE, codeKindFindings, kindOf, privateImportFindings, testTimerWaitFindings, UNPOSITIONED } from "./code-kinds.js";
import { parsedSources } from "./repository-files.js";

const PIPELINE = "src/area/pipelines/read.ts";
const ADAPTER = "src/area/adapters/store.ts";
const PORTS = "src/area/ports.ts";
const ROOT = "src/area/root.ts";
const STEPPER = "src/area/area-stepper.ts";
const VIEW = "src/components/shu-list.ts";
const CONTROLLER = "src/area/controllers/list-controller.ts";
const FEATURE = "src/area/features/visit.ts";
const PACKAGE = "@example/area";
/** The package's export map: an old subpath that aliases its adapter through the source condition, and every other subpath as itself. */
const PACKAGES = {
	[PACKAGE]: { directory: "src/area", exports: { "./old/store.js": { "haibun-source": "./adapters/store.js", default: "./build/adapters/store.js" }, "./*": "./*" } },
};

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A repository holding each file with its source, and the findings of `file` in it. */
function findingsOf(file: string, sources: Record<string, string>): string[] {
	const repository = mkdtempSync(join(tmpdir(), "haibun-code-kinds-"));
	made.push(repository);
	for (const [path, source] of Object.entries(sources)) {
		mkdirSync(join(repository, dirname(path)), { recursive: true });
		writeFileSync(join(repository, path), source);
	}
	return codeKindFindings(repository, { sources: parsedSources(repository, [file]), packages: PACKAGES }).map(({ finding }) => finding);
}
const withPorts = (sources: Record<string, string>) => ({ [PORTS]: "export type TStore = { read(): string };\n", [ADAPTER]: "export const store = 1;\n", ...sources });

describe("the kind of a file", () => {
	it("is determined by its kind directory, nearest first, or by its name", () => {
		expect(kindOf("src/area/domains/note.ts")).toBe("domain");
		expect(kindOf("src/area/derivations/title.ts")).toBe("derivation");
		expect(kindOf("src/area/machines/turn.ts")).toBe("machine");
		expect(kindOf(PIPELINE)).toBe("pipeline");
		expect(kindOf("src/area/adapters/http/client.ts")).toBe("adapter");
		expect(kindOf(PORTS)).toBe("port");
		expect(kindOf(ROOT)).toBe("composition root");
		expect(kindOf(STEPPER)).toBe("stepper");
		expect(kindOf(VIEW)).toBe("view");
		expect(kindOf(CONTROLLER)).toBe("controller");
		expect(kindOf(FEATURE)).toBe("feature");
		expect(kindOf("src/lib/util.ts")).toBeUndefined();
	});

	it("is a composition root where the file is a program's entry point, which also imports the pipeline it starts", () => {
		const imported = 'import { store } from "./area/adapters/store.js";\nimport { read } from "./area/pipelines/read.js";\n';
		const sources = { [ADAPTER]: "export const store = 1;\n", [PIPELINE]: "export const read = 1;\n" };
		expect(findingsOf("src/bin.ts", { ...sources, "src/bin.ts": `#!/usr/bin/env node\n${imported}` })).toEqual([]);
		expect(findingsOf("src/root.ts", { ...sources, "src/root.ts": imported })).toEqual(["imports a pipeline: ./area/pipelines/read.js"]);
	});
});

describe("a file's findings against the kinds", () => {
	it("name a file outside a kind position, without reading its imports", () => {
		expect(findingsOf("src/lib/util.ts", { "src/lib/util.ts": 'import { readFileSync } from "node:fs";\n' })).toEqual([UNPOSITIONED]);
	});

	it("name a value import of a kind the row doesn't list", () => {
		expect(findingsOf(PIPELINE, withPorts({ [PIPELINE]: 'import { store } from "../adapters/store.js";\n' }))).toEqual(["imports an adapter: ../adapters/store.js"]);
	});

	it("don't name a type import, which every row allows", () => {
		expect(
			findingsOf(PIPELINE, withPorts({ [PIPELINE]: 'import type { store } from "../adapters/store.js";\nimport { type store as s } from "../adapters/store.js";\n' })),
		).toEqual([]);
	});

	it("don't name an import of a kind the row lists, such as a stepper's import of its area's composition root", () => {
		const sources = withPorts({
			[STEPPER]: 'import { read } from "./pipelines/read.js";\nimport { ports } from "./root.js";\n',
			[PIPELINE]: "export const read = 1;\n",
			[ROOT]: 'import { store } from "./adapters/store.js";\nexport const ports = store;\n',
		});
		expect(findingsOf(STEPPER, sources)).toEqual([]);
		expect(findingsOf(ROOT, sources)).toEqual([]);
	});

	it("don't name a stepper's import of a domain, or of an enclosing area's composition root", () => {
		const nested = "src/area/inner/inner-stepper.ts";
		const sources = {
			[nested]: 'import { NOTE } from "../domains/note.js";\nimport { ports } from "../root.js";\n',
			"src/area/domains/note.ts": 'export const NOTE = "note";\n',
			[ROOT]: "export const ports = 1;\n",
		};
		expect(findingsOf(nested, sources)).toEqual([]);
	});

	it("name a stepper's import of a port's value, or of another area's composition root", () => {
		const sources = withPorts({ [STEPPER]: 'import { ports } from "./ports.js";\nimport { other } from "../other/root.js";\n', "src/other/root.ts": "export const other = 1;\n" });
		expect(findingsOf(STEPPER, sources)).toEqual(["imports a port: ./ports.js", "imports another area's composition root: ../other/root.js"]);
	});

	it("don't name an import of the file's own kind, apart from a stepper's import of another stepper", () => {
		const shared = { "src/components/shu-element.ts": "export class ShuElement {}\n", "src/area/other-stepper.ts": "export const other = 1;\n" };
		expect(findingsOf(VIEW, { ...shared, [VIEW]: 'import { ShuElement } from "./shu-element.js";\n' })).toEqual([]);
		expect(findingsOf(STEPPER, { ...shared, [STEPPER]: 'import { other } from "./other-stepper.js";\n' })).toEqual(["imports a stepper: ./other-stepper.js"]);
	});

	it("don't name a view's import of a controller, a domain or a derivation, and name its import of a pipeline, a port's value or an adapter", () => {
		const view = "src/area/components/shu-list.ts";
		const sources = withPorts({
			[view]: [
				'import { ListController } from "../controllers/list-controller.js";',
				'import { NOTE } from "../domains/note.js";',
				'import { title } from "../derivations/title.js";',
				'import { read } from "../pipelines/read.js";',
				'import { ports } from "../ports.js";',
				'import { store } from "../adapters/store.js";',
			].join("\n"),
			[CONTROLLER]: "export class ListController {}\n",
			"src/area/domains/note.ts": 'export const NOTE = "note";\n',
			"src/area/derivations/title.ts": "export const title = 1;\n",
			[PIPELINE]: "export const read = 1;\n",
		});
		expect(findingsOf(view, sources)).toEqual(["imports a pipeline: ../pipelines/read.js", "imports a port: ../ports.js", "imports an adapter: ../adapters/store.js"]);
	});

	it("don't name a controller's import of a pipeline or of its area's composition root, and name its import of another area's root", () => {
		const sources = withPorts({
			[CONTROLLER]: 'import { read } from "../pipelines/read.js";\nimport { ports } from "../root.js";\nimport { other } from "../../other/root.js";\n',
			[PIPELINE]: "export const read = 1;\n",
			[ROOT]: "export const ports = 1;\n",
			"src/other/root.ts": "export const other = 1;\n",
		});
		expect(findingsOf(CONTROLLER, sources)).toEqual(["imports another area's composition root: ../../other/root.js"]);
	});

	it("don't name a composition root's import of a machine, which it builds the area's instances from, or of a domain", () => {
		const sources = {
			[ROOT]: 'import { panes } from "./machines/panes.js";\nimport { NOTE } from "./domains/note.js";\n',
			"src/area/machines/panes.ts": "export const panes = 1;\n",
			"src/area/domains/note.ts": 'export const NOTE = "note";\n',
		};
		expect(findingsOf(ROOT, sources)).toEqual([]);
	});

	it("don't name a port's or an adapter's import of a domain", () => {
		const domain = { "src/area/domains/note.ts": 'export const NOTE = "note";\n' };
		const imported = 'import { NOTE } from "./domains/note.js";\n';
		expect(findingsOf(PORTS, { ...domain, [PORTS]: imported })).toEqual([]);
		expect(findingsOf(ADAPTER, { ...domain, [ADAPTER]: imported.replace("./", "../") })).toEqual([]);
	});

	it("don't name a feature's import of a stepper, a domain or a derivation, and name its import of a pipeline", () => {
		const sources = {
			[FEATURE]: [
				'import { Area } from "../area-stepper.js";',
				'import { NOTE } from "../domains/note.js";',
				'import { title } from "../derivations/title.js";',
				'import { read } from "../pipelines/read.js";',
			].join("\n"),
			[STEPPER]: "export class Area {}\n",
			"src/area/domains/note.ts": 'export const NOTE = "note";\n',
			"src/area/derivations/title.ts": "export const title = 1;\n",
			[PIPELINE]: "export const read = 1;\n",
		};
		expect(findingsOf(FEATURE, sources)).toEqual(["imports a pipeline: ../pipelines/read.js"]);
	});

	it("resolve a workspace package's import to its source", () => {
		expect(findingsOf(VIEW, withPorts({ [VIEW]: `import { store } from "${PACKAGE}/adapters/store.js";\n` }))).toEqual([`imports an adapter: ${PACKAGE}/adapters/store.js`]);
	});

	it("resolve an import through an alias of the package's export map to the file of the kind it names", () => {
		expect(findingsOf(VIEW, withPorts({ [VIEW]: `import { store } from "${PACKAGE}/old/store.js";\n` }))).toEqual([`imports an adapter: ${PACKAGE}/old/store.js`]);
	});

	it("name I/O outside an adapter, and allow it in one", () => {
		const io =
			'import { readFileSync } from "node:fs";\nimport pg from "pg";\nimport { PGlite } from "@electric-sql/pglite-04";\nexport const read = () => fetch("https://example.com");\n';
		expect(findingsOf(PIPELINE, { [PIPELINE]: io })).toEqual([
			"performs I/O through node:fs",
			"performs I/O through pg",
			"performs I/O through @electric-sql/pglite-04",
			"performs I/O through fetch",
		]);
		expect(findingsOf(ADAPTER, { [ADAPTER]: io })).toEqual([]);
	});

	it("name a global I/O call through the global object, and not a property, a member, a type or a name the file binds", () => {
		const source = [
			"export const a = () => globalThis.setTimeout(() => undefined, 1);",
			"export const b = (client: { fetch(): void }) => client.fetch();",
			"export type TTimer = ReturnType<typeof setInterval>;",
			"export interface IFetcher { fetch(address: string): void }",
			"export const c = (fetch: () => void) => fetch();",
		].join("\n");
		expect(findingsOf(PIPELINE, { [PIPELINE]: source })).toEqual(["performs I/O through setTimeout"]);
	});
});

describe("an adapter's type assertions", () => {
	const assertionsOf = (file: string, source: string): string[] => {
		const repository = mkdtempSync(join(tmpdir(), "haibun-code-kinds-"));
		made.push(repository);
		mkdirSync(join(repository, dirname(file)), { recursive: true });
		writeFileSync(join(repository, file), source);
		return adapterAssertionFindings(parsedSources(repository, [file])).map(({ finding }) => finding);
	};

	it("finds each type an adapter asserts, a chain through unknown once, and leaves `as const` and other kinds alone", () => {
		const source = "const a = JSON.parse('1') as number;\nconst b = JSON.parse('2') as unknown as string;\nconst c = [1] as const;\n";
		expect(assertionsOf(ADAPTER, source)).toEqual([ASSERTS_A_TYPE, ASSERTS_A_TYPE]);
		expect(assertionsOf(PIPELINE, source)).toEqual([]);
	});
});

describe("the imports of a module private to an adapter", () => {
	const WRITER = "src/area/adapters/writer.ts";
	const privateOf = (sources: Record<string, string>): string[] => {
		const repository = mkdtempSync(join(tmpdir(), "haibun-code-kinds-"));
		made.push(repository);
		for (const [path, source] of Object.entries(sources)) {
			mkdirSync(join(repository, dirname(path)), { recursive: true });
			writeFileSync(join(repository, path), source);
		}
		const scope = { sources: parsedSources(repository, Object.keys(sources)), packages: PACKAGES };
		return privateImportFindings(repository, scope, { [WRITER]: [ADAPTER] }).map(({ file, finding }) => `${file} ${finding}`);
	};

	it("refuses an import of a store's writer from a module other than its adapter, and leaves its adapter's import and a type import alone", () => {
		const sources = {
			[WRITER]: "export const write = 1;\nexport type TWritten = number;\n",
			[ADAPTER]: 'import { write } from "./writer.js";\nexport const store = write;\n',
			[PIPELINE]: 'import { write } from "../adapters/writer.js";\nimport type { TWritten } from "../adapters/writer.js";\nexport const read = write;\n',
		};
		expect(privateOf(sources)).toEqual([`${PIPELINE} imports a module private to its adapter: ../adapters/writer.js`]);
	});
});

describe("a timer wait in a test", () => {
	const waitsIn = (text: string) =>
		testTimerWaitFindings(new Map([["src/a.test.ts", ts.createSourceFile("src/a.test.ts", text, ts.ScriptTarget.Latest, true)]])).map(({ line }) => line);

	it("is a setTimeout with a delay, and not one that yields a turn of the event loop", () => {
		expect(waitsIn("await new Promise((r) => setTimeout(r, 50));\nawait new Promise((r) => setTimeout(r, 0));\nsetTimeout(done);\n")).toEqual([1]);
	});

	it.each([
		["a call of globalThis.setTimeout", "await new Promise((r) => globalThis.setTimeout(r, 50));\n"],
		["a page's waitForTimeout", "await page.waitForTimeout(100);\n"],
		[
			"a call of a function that wraps setTimeout with its delay",
			"const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nawait sleep(40);\nawait sleep(0);\n",
		],
	])("is also %s", (_form, text) => {
		expect(waitsIn(text).length).toBeGreaterThan(0);
	});

	it("doesn't count a pause for step a test states as text", () => {
		expect(waitsIn("const line = 'pause for 30 ms';\n")).toEqual([]);
	});

	it("counts each call of a wrapper that waits, and not a wrapper that yields a turn", () => {
		const waiting = "const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));\nawait sleep(40);\nawait sleep(10);\n";
		expect(waitsIn(waiting)).toEqual([1, 2, 3]);
		expect(waitsIn("const settle = () => new Promise((r) => setTimeout(r, 0));\nawait settle();\n")).toEqual([]);
	});
});
