import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { buildInMemory, lazyLoadsStatic, nodeEnvDefine } from "./bundles.ts";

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

describe("an entry that records its own module URL", () => {
	/** Builds an entry that records `import.meta.url` in `format`, as a bundle script builds it, and returns its output. */
	async function recording(format: "esm" | "iife"): Promise<string> {
		dir = mkdtempSync(join(tmpdir(), "module-url-"));
		writeFileSync(join(dir, "tsconfig.json"), "{}");
		writeFileSync(join(dir, "entry.ts"), "(globalThis as { recorded?: string }).recorded = import.meta.url;\n");
		const { outputs } = await buildInMemory(dir, { entryPoints: [{ out: "entry", in: "entry.ts" }], outdir: "out", format, splitting: false, sourcemap: false });
		return Object.values(outputs).join("\n");
	}

	it("reads it in an esm bundle, and reads it as undefined in an iife bundle, which a page loads without a module URL", async () => {
		expect(await recording("esm")).toContain("import.meta.url");
		const script = await recording("iife");
		expect(script).not.toContain("import.meta");
		expect(script).toContain("recorded=void 0");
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
});
