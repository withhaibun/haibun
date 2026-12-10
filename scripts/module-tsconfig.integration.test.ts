/** Each module builds with the shared settings, and references the modules its code imports, so `tsc -b` builds them first; and each
 *  module's test script depends on the scripts of the modules its code and tests import, so a change reruns each module it reaches. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { trackedFiles } from "@haibun/core/lib/test/group-rules.js";

const REPOSITORY = join(import.meta.dirname, "..");
const MODULES = "modules";
/** The settings every module builds with, which exclude its tests and test fakes from its build. */
const SETTINGS = "../tsconfig.settings.json";
const HAIBUN_IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*)["']@haibun\/([\w-]+)/g;
/** The folders of a module's code that its build compiles or runs: its source, and the scripts of its bundles. */
const BUILT = ["src", "scripts"];
/** The code a module's build leaves out, as the shared settings exclude it: its tests and test fakes. */
const UNBUILT = /\.test\.tsx?$|\.test-fake\.ts$/;

/** Each module's tsconfig, read as TypeScript reads it, which allows comments. */
const tsconfigs = readdirSync(join(REPOSITORY, MODULES), { withFileTypes: true })
	.filter((entry) => entry.isDirectory() && readdirSync(join(REPOSITORY, MODULES, entry.name)).includes("tsconfig.json"))
	.map((entry) => ({ module: entry.name, config: ts.readConfigFile(join(REPOSITORY, MODULES, entry.name, "tsconfig.json"), ts.sys.readFile).config }));

/** The other modules a module imports, by their folder: from its built code, or, with `withTests`, from all its code and tests. */
const importedModules = (module: string, withTests = false): string[] => {
	const folders = withTests ? ["**"] : BUILT;
	const tracked = folders.flatMap((folder) => ["ts", "tsx"].flatMap((extension) => trackedFiles(REPOSITORY, `:(glob)${MODULES}/${module}/${folder}/**/*.${extension}`)));
	const imported = tracked
		.filter((file) => withTests || !UNBUILT.test(file))
		.flatMap((file) => [...readFileSync(join(REPOSITORY, file), "utf8").matchAll(HAIBUN_IMPORT)].map((m) => String(m[1])));
	return [...new Set(imported)].filter((name) => name !== module).sort();
};

describe("each module's build", () => {
	it("extends the shared settings and keeps their exclusions, so a module builds without its tests and test fakes", () => {
		expect(tsconfigs.length).toBeGreaterThan(0);
		for (const { module, config } of tsconfigs) {
			expect(config.extends, `${module} extends the settings`).toBe(SETTINGS);
			expect(config.exclude, `${module} doesn't replace the settings' exclusions`).toBeUndefined();
		}
	});

	it("references exactly the modules its code imports, so tsc -b builds what a module reads before the module", () => {
		for (const { module, config } of tsconfigs) {
			const references: { path: string }[] = config.references === undefined ? [] : config.references;
			const referenced = references.map(({ path }) => path.replace(/^\.\.\//, "")).sort();
			expect(referenced, `${module}'s tsconfig references`).toEqual(importedModules(module));
		}
	});
});

/** The wireit scripts of the root manifest: each module's unit tests run as `test:<module>`. */
const testScripts: Record<string, { dependencies?: string[] }> = JSON.parse(readFileSync(join(REPOSITORY, "package.json"), "utf8")).wireit;

describe("each module's test script", () => {
	it("depends on the test scripts of the modules its code and tests import, so a change reruns each module it reaches", () => {
		for (const { module } of tsconfigs) {
			const script = testScripts[`test:${module}`];
			expect(script, `the root manifest runs ${module}'s tests as test:${module}`).toBeDefined();
			const expected = importedModules(module, true)
				.filter((name) => testScripts[`test:${name}`] !== undefined)
				.map((name) => `test:${name}`);
			expect(script?.dependencies ?? [], `test:${module}'s dependencies`).toEqual(expected);
		}
	});
});
