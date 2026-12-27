import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { buildInMemory, ensureBuilt, lazyLoadsStatic, nodeEnvDefine, splitBundleRefusal, testsForChangedSources, type TBundle, workerEntryRefusal } from "./bundles.ts";

const DEV_MODE = join(import.meta.dirname, "../../../core/src/lib/domains/dev-mode.ts");

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Builds `entry` as a single file, with or without the plugin, from sources written to a folder of its own. */
async function singleFile(sources: Record<string, string>, plugins: (typeof lazyLoadsStatic)[]): Promise<string> {
	dir = mkdtempSync(join(tmpdir(), "lazy-loads-"));
	for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, name), text);
	const { outputFiles } = await build({ entryPoints: [join(dir, "entry.ts")], bundle: true, write: false, format: "iife", plugins });
	return outputFiles.map((file) => file.text).join("\n");
}

const SOURCES = {
	"entry.ts": 'type TLoaded = typeof import("./loaded.ts");\nvoid import("./loaded.ts").then(({ value }: TLoaded) => console.log(value));\n',
	"loaded.ts": 'export const value = "loaded";\n',
};

describe("a single-file bundle's lazy loads", () => {
	it("import a module a source loads for what it defines for its effect alone, and resolve the load as the source does", async () => {
		const sources = { "entry.ts": 'void import("./loaded.ts").then(() => undefined);\n', "loaded.ts": 'console.log("defined");\n' };
		const loadedStatically = await singleFile(sources, [lazyLoadsStatic]);
		expect(loadedStatically).not.toContain("__esm");
		expect(loadedStatically).not.toContain("__export");
		expect(loadedStatically).toContain('"defined"');
	});

	it("read the module a source loads lazily from a static import, so the bundle doesn't wrap it in an initializer", async () => {
		const wrapped = await singleFile(SOURCES, []);
		const loadedStatically = await singleFile(SOURCES, [lazyLoadsStatic]);
		expect(wrapped).toContain("__esm");
		expect(loadedStatically).not.toContain("__esm");
		expect(loadedStatically).toContain('"loaded"');
	});
});

describe("a package module that builds a URL from its own module URL", () => {
	it("keeps import.meta.url, which a module script reads as its document's URL where a page inlines it", async () => {
		dir = mkdtempSync(join(tmpdir(), "module-url-"));
		const lib = join(dir, "node_modules", "@scope", "contexts", "lib");
		mkdirSync(lib, { recursive: true });
		writeFileSync(
			join(dir, "node_modules", "@scope", "contexts", "package.json"),
			JSON.stringify({ name: "@scope/contexts", version: "1.0.0", type: "module", main: "./lib/index.js" }),
		);
		writeFileSync(join(lib, "index.js"), 'export const at = new URL("../contexts/v2.jsonld", import.meta.url).href;\n');
		writeFileSync(join(dir, "tsconfig.json"), "{}");
		writeFileSync(join(dir, "entry.ts"), 'import { at } from "@scope/contexts";\nconsole.log(at);\n');
		const { outputs } = await buildInMemory(dir, { entryPoints: [{ out: "entry", in: "entry.ts" }], outdir: "out", splitting: false, sourcemap: false });
		expect(Object.values(outputs).join("\n")).toContain('new URL("../contexts/v2.jsonld",import.meta.url)');
	});
});

describe("a browser bundle's development check", () => {
	it("reads the NODE_ENV the build carries, in a page that has no process", async () => {
		const entry = `import { isDev } from ${JSON.stringify(DEV_MODE)}; globalThis.result = isDev();`;
		const { outputFiles } = await build({ stdin: { contents: entry, resolveDir: import.meta.dirname }, bundle: true, write: false, format: "iife", define: nodeEnvDefine() });
		const page: { result?: boolean } = {};
		runInNewContext(outputFiles.map((file) => file.text).join("\n"), page);
		expect(page.result).toBe(process.env.NODE_ENV !== "production");
	});

	it("is the same whatever other NODE_ENV the process that builds has, so a test's build is the page's own", () => {
		const built = (env: string | undefined) => {
			vi.stubEnv("NODE_ENV", env);
			return nodeEnvDefine();
		};
		try {
			expect(built("test")).toEqual(built(undefined));
			expect(built("production")).not.toEqual(built(undefined));
		} finally {
			vi.unstubAllEnvs();
		}
	});
});

describe("the tests that a changed source selects", () => {
	it("are read from a build in memory, so nothing that serves the built bundle has its files changed", async () => {
		dir = mkdtempSync(join(tmpdir(), "selected-tests-"));
		for (const [name, text] of Object.entries({ ...SOURCES, "tsconfig.json": "{}", "apart.ts": "export {};\n" })) writeFileSync(join(dir, name), text);
		const bundle: TBundle = { entryPoints: [{ out: "entry", in: "entry.ts" }], outdir: "build", splitting: false, sourcemap: false, testedBy: ["entry.test.ts"] };
		expect(await testsForChangedSources(dir, [bundle], ["loaded.ts"], dir)).toEqual(["entry.test.ts"]);
		expect(await testsForChangedSources(dir, [bundle], ["apart.ts"], dir)).toEqual([]);
		expect(existsSync(join(dir, "build"))).toBe(false);
	});
});

describe("a bundle that a test builds where a source changed", () => {
	const bundle: TBundle = { entryPoints: [{ out: "entry", in: "entry.ts" }], outdir: "build", splitting: false, sourcemap: false };
	const touched = () => {
		const later = new Date(Date.now() + 60_000);
		utimesSync(join(dir, "loaded.ts"), later, later);
	};

	it("replaces the built file whole, so a process that is reading it reads one build", async () => {
		dir = mkdtempSync(join(tmpdir(), "ensured-"));
		for (const [name, text] of Object.entries({ ...SOURCES, "tsconfig.json": "{}" })) writeFileSync(join(dir, name), text);
		await ensureBuilt(dir, [bundle]);
		const before = readFileSync(join(dir, "build/entry.js"), "utf8");
		const reading = openSync(join(dir, "build/entry.js"), "r");
		try {
			writeFileSync(join(dir, "loaded.ts"), `${SOURCES["loaded.ts"]}\nglobalThis.later = "the later build";\n`);
			touched();
			await ensureBuilt(dir, [bundle]);
			expect(readFileSync(reading, "utf8")).toBe(before);
		} finally {
			closeSync(reading);
		}
		expect(readFileSync(join(dir, "build/entry.js"), "utf8")).toContain("the later build");
		expect(readdirSync(join(dir, "build")).sort()).toEqual(["entry.js", "metafiles"]);
	});

	it("isn't one that loads chunks, as the page that a server serves does", async () => {
		dir = mkdtempSync(join(tmpdir(), "ensured-"));
		await expect(ensureBuilt(dir, [{ ...bundle, splitting: { chunkDir: "chunks" } }])).rejects.toThrow(splitBundleRefusal("build"));
	});

	it("holds the code of a worker, with what it imports, as the text its module returns, and states the worker's sources with its own", async () => {
		dir = mkdtempSync(join(tmpdir(), "worker-source-"));
		writeFileSync(join(dir, "tsconfig.json"), "{}");
		writeFileSync(join(dir, "twice.ts"), "export const twice = (n: number): number => n * 2;\n");
		writeFileSync(join(dir, "sum.worker.ts"), 'import { twice } from "./twice.ts";\nglobalThis.placed = twice(21);\n');
		writeFileSync(join(dir, "sum.worker-source.ts"), 'const WORKER_ENTRY = "./sum.worker.ts";\nexport const workerSource = (): string => { throw new Error(WORKER_ENTRY); };\n');
		writeFileSync(join(dir, "entry.ts"), 'import { workerSource } from "./sum.worker-source.ts";\nglobalThis.code = workerSource();\n');
		const bundle = { entryPoints: [{ out: "entry", in: "entry.ts" }], outdir: "out", splitting: false as const, sourcemap: false };
		const { metafile, outputs } = await buildInMemory(dir, bundle);
		const page: { code?: string; placed?: number } = {};
		new Function("globalThis", Object.values(outputs).join("\n"))(page);
		new Function("globalThis", page.code ?? "")(page);
		expect(page.placed).toBe(42);
		expect(Object.keys(metafile.inputs)).toEqual(expect.arrayContaining(["sum.worker.ts", "twice.ts"]));
		writeFileSync(join(dir, "sum.worker-source.ts"), 'export const workerSource = (): string => "";\n');
		await expect(buildInMemory(dir, bundle)).rejects.toThrow(workerEntryRefusal(join(dir, "sum.worker-source.ts")));
	});
});
