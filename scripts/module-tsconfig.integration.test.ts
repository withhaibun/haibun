/** Each module builds with the shared settings, and references the modules its code imports, so `tsc -b` builds them first; each
 *  module's test script depends on the scripts of the modules its code and tests import, so a change reruns each module it reaches;
 *  and every tracked TypeScript file is in one of the projects `npm run compile` builds, so lint reads each file of the repository. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import * as ts from "@haibun/core/lib/adapters/typescript-source.js";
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

/** A config's own value, as its file states it. */
function configOf(file: string): { extends?: string; exclude?: string[]; references?: { path: string }[] } {
	return ts.jsonOf(file, readFileSync(join(REPOSITORY, file), "utf8")) as ReturnType<typeof configOf>;
}

/** Each module's tsconfig, read as TypeScript reads it, which allows comments. */
const tsconfigs = readdirSync(join(REPOSITORY, MODULES), { withFileTypes: true })
	.filter((entry) => entry.isDirectory() && readdirSync(join(REPOSITORY, MODULES, entry.name)).includes("tsconfig.json"))
	.map((entry) => ({ module: entry.name, config: configOf(join(MODULES, entry.name, "tsconfig.json")) }));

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

/** Each project `npm run compile` builds, with the files each holds: the root manifest's references, walked as `tsc -b` walks them. */
const compiledProjects = (): { project: string; files: string[] }[] => {
	const seen = new Map<string, { project: string; files: string[] }>();
	const pending = ["tsconfig.json", "tsconfig.tests.json"];
	while (pending.length > 0) {
		const config = String(pending.pop());
		if (seen.has(config)) continue;
		const parsed = ts.projectConfigOf(join(REPOSITORY, config));
		seen.set(config, { project: config, files: parsed.fileNames.map((file) => relative(REPOSITORY, file)) });
		for (const reference of parsed.projectReferences ?? []) {
			const target = resolve(dirname(join(REPOSITORY, config)), reference.path);
			pending.push(relative(REPOSITORY, statSync(target).isDirectory() ? join(target, "tsconfig.json") : target));
		}
	}
	return [...seen.values()];
};

describe("the projects `npm run compile` builds", () => {
	const projects = compiledProjects();

	it("hold every tracked TypeScript file, so lint reads each file of the repository", () => {
		const compiled = new Set(projects.flatMap(({ files }) => files));
		const outside = trackedFiles(REPOSITORY, ["*.ts", "*.tsx"]).filter((file) => !compiled.has(file));
		expect(projects.length, "the projects the root manifest and the tests project reach").toBeGreaterThan(10);
		expect(outside, `tracked files in no project: ${outside.join(", ")}`).toEqual([]);
	});
});
