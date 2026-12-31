// Tests moduleRootOf, dependencyRoots and dependencyState. Most cases create a temporary git repository, so their
// results don't depend on this workspace's files.
import { bundleOutputKey, featureImportsKey } from "../domains/digest.js";
import { testTempDir } from "../test/temp-dir.js";
import { describe, it, expect, vitest } from "vitest";
import { execFileSync } from "node:child_process";
import nodeFS from "node:fs";
import path from "node:path";
import { gitEnv, listedFiles } from "./listed-files.js";
import {
	ACTUALITIES_FILE,
	dependencyRoots,
	dependencyState,
	dependsOnMissingRefusal,
	gitRevParseFailedSaid,
	missingDependencyRefusal,
	moduleDirsOf,
	moduleRootOf,
	rootHashes,
	sameSourceKeyRefusal,
	sourceReach,
	sourcesDigest,
	tsconfigUnreadableLead,
	type TRootHashes,
} from "./dependency-state.js";
import { conditionMapWithoutTargetRefusal } from "./workspace-lib.js";

/** The state of `roots` with a reach that holds no stepper, so each root's digest holds every file. */
const wholeState = (roots: readonly string[]) =>
	dependencyState(roots, { steppers: new Map(), bases: new Set(), features: new Map(), backgrounds: new Set<string>(), bundles: new Map(), served: new Map() });

/** Creates a temporary git repository with the given files and returns its real path. The files aren't committed,
 *  because the state is read from the working tree. */
function aRepository(files: Record<string, string>): string {
	const dir = testTempDir("haibun-state-");
	execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
	for (const [file, content] of Object.entries(files)) {
		nodeFS.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		nodeFS.writeFileSync(path.join(dir, file), content);
	}
	return dir;
}

describe("the state of a group's dependencies", () => {
	it("is the same for the same content, and differs when a file's content changes", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n", ".gitignore": "capture\n" });
		const before = await wholeState([repo]);
		expect(await wholeState([repo])).toEqual(before);
		nodeFS.writeFileSync(path.join(repo, "features/a.feature"), "Feature: a, changed\n");
		expect(await wholeState([repo])).not.toEqual(before);
	});

	it("is read without running a program that the repository's own configuration names, since a caller may name any directory of the host", async () => {
		const repo = aRepository({ "a.txt": "a\n", ".gitattributes": "*.txt filter=own\n" });
		const [program, ran] = [path.join(testTempDir("haibun-program-"), "program.sh"), path.join(testTempDir("haibun-ran-"), "ran")];
		nodeFS.writeFileSync(program, `#!/bin/sh\necho "$0" >> '${ran}'\ncat\n`, { mode: 0o755 });
		for (const setting of ["core.fsmonitor", "filter.own.clean"]) execFileSync("git", ["config", setting, program], { cwd: repo, env: gitEnv() });
		await wholeState([repo]);
		listedFiles(repo, [""]);
		expect(nodeFS.existsSync(ran)).toBe(false);
	});

	it("reads each root once across the calls that share its hashed roots, and reads it again for a call that doesn't", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n" });
		const reach = { steppers: new Map(), bases: new Set<string>(), features: new Map(), backgrounds: new Set<string>(), bundles: new Map(), served: new Map() };
		const hashed: TRootHashes = rootHashes();
		const before = await dependencyState([repo], reach, undefined, hashed);
		nodeFS.writeFileSync(path.join(repo, "features/a.feature"), "Feature: a, changed\n");
		expect(await dependencyState([repo], reach, undefined, hashed), "the files of the root are as the first read found them").toEqual(before);
		expect(hashed.roots.size).toBe(1);
		expect(await dependencyState([repo], reach), "a call without shared roots reads the present files").not.toEqual(before);
	});

	it("reads a root once for groups that exclude different directories, and each digest leaves out its own", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n", "other/b.txt": "b\n" });
		const reach = { steppers: new Map(), bases: new Set<string>(), features: new Map(), backgrounds: new Set<string>(), bundles: new Map(), served: new Map() };
		const hashed = rootHashes();
		const [plain, noFeatures, noOther] = [
			await dependencyState([repo], reach, undefined, hashed),
			await dependencyState([repo], reach, [path.join(repo, "features")], hashed),
			await dependencyState([repo], reach, [path.join(repo, "other")], hashed),
		];
		expect(hashed.roots.size).toBe(1);
		expect(noFeatures).toEqual(await dependencyState([repo], reach, [path.join(repo, "features")]));
		expect(noOther).toEqual(await dependencyState([repo], reach, [path.join(repo, "other")]));
		expect(new Set([plain, noFeatures, noOther].map((state) => JSON.stringify(state))).size).toBe(3);
	});

	it("is the same for the same repositories checked out at other directories, in either order of their roots", async () => {
		const files = (name: string) => ({ [`${name}/features/a.feature`]: `Feature: ${name}\n` });
		const [first, second] = [aRepository({ ...files("one"), ...files("two") }), aRepository({ ...files("one"), ...files("two") })];
		const roots = (repo: string) => [path.join(repo, "one"), path.join(repo, "two")];
		expect(await wholeState(roots(first))).toEqual(await wholeState(roots(second)));
		expect(await wholeState(roots(first)), "the roots in another order").toEqual(await wholeState(roots(second).reverse()));
	});

	it("throws where two roots have one path in their repositories, since one digest would replace the other", async () => {
		const [first, second] = [aRepository({ "a.feature": "Feature: a\n" }), aRepository({ "b.feature": "Feature: b\n" })];
		await expect(wholeState([first, second])).rejects.toThrow(sameSourceKeyRefusal("."));
	});

	it("includes a file the repository would track, whether or not it is committed", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n" });
		const before = await wholeState([repo]);
		nodeFS.writeFileSync(path.join(repo, "features/b.feature"), "Feature: b\n");
		expect(await wholeState([repo])).not.toEqual(before);
	});

	it("excludes the files the repository ignores, because they are derived output", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n", ".gitignore": "capture\nbuild\n" });
		const before = await wholeState([repo]);
		nodeFS.mkdirSync(path.join(repo, "capture"));
		nodeFS.writeFileSync(path.join(repo, "capture/run.log"), "a run's output");
		nodeFS.mkdirSync(path.join(repo, "build"));
		nodeFS.writeFileSync(path.join(repo, "build/a.js"), "compiled");
		expect(await wholeState([repo])).toEqual(before);
	});

	it("excludes the file an actuality writes about itself, so recording an outcome or a duration doesn't change the state", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n" });
		const before = await wholeState([repo]);
		nodeFS.writeFileSync(path.join(repo, ACTUALITIES_FILE), "{}\n");
		expect(await wholeState([repo])).toEqual(before);
	});

	it("is undefined for a directory that isn't in a repository, rather than the empty state", async () => {
		const dir = testTempDir("haibun-norepo-");
		nodeFS.writeFileSync(path.join(dir, "a.feature"), "Feature: a\n");
		expect(await wholeState([dir])).toBeUndefined();
	});

	it("is undefined for an installed module whose files the repository ignores, rather than the state of an empty root", async () => {
		const repo = aRepository({ ".gitignore": "node_modules\n", "node_modules/@x/m/package.json": "{}", "node_modules/@x/m/index.js": "1" });
		expect(await wholeState([path.join(repo, "node_modules/@x/m")])).toBeUndefined();
	});

	it("includes a symbolic link by its target path, so a link to a directory adds to the state rather than throwing", async () => {
		const repo = aRepository({ "features/a.feature": "Feature: a\n" });
		nodeFS.mkdirSync(path.join(repo, "elsewhere"));
		nodeFS.symlinkSync("elsewhere", path.join(repo, "there"));
		const before = await wholeState([repo]);
		expect(before).toBeDefined();
		nodeFS.unlinkSync(path.join(repo, "there"));
		nodeFS.symlinkSync("features", path.join(repo, "there"));
		expect(await wholeState([repo]), "a link with another target changes the state").not.toEqual(before);
	});

	it("reads a root that is a file alone, so a change beside it doesn't change its state", async () => {
		const repo = aRepository({ "GUIDE.md": "# A guide\n", "other.md": "# Another\n" });
		const guide = path.join(repo, "GUIDE.md");
		const before = await wholeState([guide]);
		expect(Object.keys({ ...before })).toEqual(["GUIDE.md"]);
		nodeFS.writeFileSync(path.join(repo, "other.md"), "changed");
		expect(await wholeState([guide])).toEqual(before);
		nodeFS.writeFileSync(guide, "changed");
		expect(await wholeState([guide])).not.toEqual(before);
	});

	it("throws when git can't run in a directory, rather than treating the failure as a missing repository", async () => {
		const repo = aRepository({ "a.feature": "Feature: a\n" });
		const gone = path.join(repo, "gone");
		await expect(wholeState([gone])).rejects.toThrow(gitRevParseFailedSaid(gone));
		nodeFS.rmSync(path.join(repo, ".git", "HEAD"));
		await expect(wholeState([repo]), "a checkout git can't read").rejects.toThrow(gitRevParseFailedSaid(repo));
	});
});

describe("the dependency roots of a group", () => {
	it("returns the module directory of a path as the nearest directory that contains a package.json", () => {
		const repo = aRepository({ "package.json": "{}", "src/deep/file.ts": "" });
		expect(moduleRootOf(path.join(repo, "src/deep/file.ts"))).toBe(repo);
		expect(moduleRootOf(path.join(repo, "src"))).toBe(repo);
	});

	it("returns each base, the sources of each listed stepper's module and each dependsOn path once", () => {
		const repo = aRepository({ "package.json": "{}", "tests/config.json": "{}", "tests/features/a.feature": "Feature: a\n", "fixtures/x.json": "{}" });
		const configDir = path.join(repo, "tests");
		// `haibun` and `variables-stepper` are two steppers of the core module. A remote stepper runs in another instance.
		const roots = dependencyRoots(
			{ steppers: ["haibun-stepper", "variables-stepper", { remote: "http://elsewhere" }], dependsOn: ["../fixtures"] },
			[configDir],
			configDir,
			configDir,
		);
		const core = roots.filter((r) => r.endsWith(path.join("modules", "core", "src")));
		expect(core.length, "the core module's sources once for its two steppers").toBe(1);
		expect(roots).toContain(configDir);
		expect(roots).toContain(path.join(repo, "fixtures"));
		expect(roots, "in sorted order").toEqual([...roots].sort());
	});

	it("follows a linked dependency of a stepper's module to its sources, leaves an installed one out, and refuses one that isn't installed", () => {
		const repo = aRepository({
			"package.json": "{}",
			"app/package.json": JSON.stringify({ dependencies: { linked: "*", installed: "1.0.0" } }),
			"app/build/x-stepper.js": "",
			"linked/package.json": "{}",
			"linked/tsconfig.json": JSON.stringify({ compilerOptions: { rootDir: "src" } }),
			"linked/src/index.ts": "",
			"node_modules/installed/package.json": "{}",
		});
		nodeFS.symlinkSync(path.join(repo, "linked"), path.join(repo, "node_modules", "linked"));
		const roots = dependencyRoots({ steppers: ["./app/build/x-stepper"] }, [], repo, repo);
		expect(roots).toContain(nodeFS.realpathSync(path.join(repo, "linked", "src")));
		expect(
			roots.some((root) => root.includes("installed")),
			"an installed package isn't a root",
		).toBe(false);
		nodeFS.writeFileSync(path.join(repo, "app/package.json"), JSON.stringify({ dependencies: { missing: "*" } }));
		expect(() => dependencyRoots({ steppers: ["./app/build/x-stepper"] }, [], repo, repo)).toThrow(missingDependencyRefusal(path.join(repo, "app"), "missing"));
	});

	it("resolves a stepper named by a relative path against the working directory, and resolves a link to its real path", () => {
		const repo = aRepository({ "package.json": "{}", "build/x-stepper.js": "", "tests/config.json": "{}" });
		nodeFS.symlinkSync("build", path.join(repo, "linked"));
		const configDir = path.join(repo, "tests");
		const fromTests = dependencyRoots({ steppers: ["../linked/x-stepper"] }, [configDir], configDir, configDir);
		const fromRepo = dependencyRoots({ steppers: ["./linked/x-stepper"] }, [configDir], configDir, repo);
		expect(fromTests).toEqual(fromRepo);
		expect(fromTests).toContain(repo);
	});

	it("returns the rootDir a module's tsconfig.json declares, so a change to a document outside it doesn't change the state", async () => {
		const repo = aRepository({
			"package.json": "{}",
			"tsconfig.json": JSON.stringify({ compilerOptions: { rootDir: "src", outDir: "build" } }),
			"src/x-stepper.ts": "",
			"docs/readme.md": "",
			"tests/config.json": "{}",
			".gitignore": "build\n",
		});
		nodeFS.mkdirSync(path.join(repo, "build"));
		nodeFS.writeFileSync(path.join(repo, "build/x-stepper.js"), "");
		const configDir = path.join(repo, "tests");
		const roots = dependencyRoots({ steppers: ["../build/x-stepper"] }, [configDir], configDir, configDir);
		expect(roots).toContain(path.join(repo, "src"));
		expect(roots, "the whole module isn't a root").not.toContain(repo);
		const before = await wholeState(roots);
		nodeFS.writeFileSync(path.join(repo, "docs/readme.md"), "changed");
		expect(await wholeState(roots), "a document outside rootDir doesn't change the state").toEqual(before);
		nodeFS.writeFileSync(path.join(repo, "src/x-stepper.ts"), "changed");
		expect(await wholeState(roots), "a source under rootDir changes the state").not.toEqual(before);
	});

	it("throws when a module's tsconfig.json can't be read as JSON, rather than depending on the whole module", () => {
		const repo = aRepository({ "package.json": "{}", "tsconfig.json": "{ not json", "build/x-stepper.js": "", "tests/config.json": "{}" });
		const configDir = path.join(repo, "tests");
		expect(() => dependencyRoots({ steppers: ["../build/x-stepper"] }, [configDir], configDir, configDir)).toThrow(tsconfigUnreadableLead(path.join(repo, "tsconfig.json")));
	});

	it("finds a dependsOn named by its package from the config's directory", () => {
		const repo = aRepository({ "package.json": JSON.stringify({ name: "@scope/app" }), "tests/config.json": "{}", "fixtures/x.json": "{}" });
		const configDir = path.join(repo, "tests");
		expect(dependencyRoots({ steppers: [], dependsOn: ["@scope/app/fixtures"] }, [configDir], configDir, configDir)).toContain(path.join(repo, "fixtures"));
	});

	it("throws for a dependsOn path that doesn't exist, rather than verifying without it", () => {
		const repo = aRepository({ "tests/config.json": "{}" });
		const configDir = path.join(repo, "tests");
		expect(() => dependencyRoots({ steppers: [], dependsOn: ["../fixtures"] }, [configDir], configDir, configDir)).toThrow(
			dependsOnMissingRefusal("../fixtures", path.join(repo, "fixtures")),
		);
	});

	it("throws when a module's package.json dependencies are malformed", () => {
		const repo = aRepository({ "package.json": "{}", "app/package.json": JSON.stringify({ dependencies: "not-a-map" }), "app/build/x-stepper.js": "" });
		expect(() => dependencyRoots({ steppers: ["./app/build/x-stepper"] }, [], repo, repo)).toThrow();
	});

	it("narrows a module root's digest to the source files its steppers and features statically import", async () => {
		const repo = aRepository({
			"package.json": "{}",
			"tsconfig.json": JSON.stringify({ compilerOptions: { rootDir: "src", outDir: "build" } }),
			"src/x-stepper.ts": 'import { helper } from "./helper.js";\nexport const x = helper;\n',
			"src/helper.ts": "export const helper = 1;\n",
			"src/unrelated.ts": "export const unrelated = 2;\n",
			"tests/config.json": "{}",
			".gitignore": "build\n",
		});
		nodeFS.mkdirSync(path.join(repo, "build"));
		nodeFS.writeFileSync(path.join(repo, "build/x-stepper.js"), "");
		const configDir = path.join(repo, "tests");
		const specl = { steppers: ["../build/x-stepper"] };
		const roots = dependencyRoots(specl, [configDir], configDir, configDir);
		const state = () => dependencyState(roots, sourceReach([{ key: "X", entry: "../build/x-stepper", pages: false }], [configDir], configDir));

		const before = await state();
		nodeFS.writeFileSync(path.join(repo, "src/unrelated.ts"), "export const unrelated = 999;\n");
		expect(await state(), "an unimported sibling file doesn't change the group's state").toEqual(before);

		nodeFS.writeFileSync(path.join(repo, "src/helper.ts"), "export const helper = 2;\n");
		expect(await state(), "a transitively imported file changes the group's state").not.toEqual(before);
	});

	/** A module at `app` of a new repository whose stepper imports a helper, with `tsconfigs` as its tsconfig files, built. */
	function aBuiltModule(tsconfigs: Record<string, object>): string {
		const repo = aRepository({
			"app/package.json": JSON.stringify({ name: "app" }),
			...Object.fromEntries(Object.entries(tsconfigs).map(([name, content]) => [`app/${name}`, JSON.stringify(content)])),
			"app/src/x-stepper.ts": 'import { helper } from "./helper.js";\nexport const x = helper;\n',
			"app/src/helper.ts": "export const helper = 1;\n",
			"app/src/unrelated.ts": "export const unrelated = 2;\n",
			"app/src/rules.n3": "{ ?a ?b ?c } => { ?a ?b ?c } .\n",
			"app/docs/readme.md": "",
			"tests/config.json": "{}",
			".gitignore": "build\nnode_modules\n",
		});
		nodeFS.mkdirSync(path.join(repo, "app/build"));
		nodeFS.writeFileSync(path.join(repo, "app/build/x-stepper.js"), "");
		return repo;
	}
	const DIRS = { compilerOptions: { rootDir: "src", outDir: "build" } };

	/** How a change to each file of `aBuiltModule`'s module changes the state of a config that names its stepper as `stepper`, which loads
	 *  pages where `pages` states it. */
	async function changesOf(repo: string, stepper: string, pages = false) {
		const configDir = path.join(repo, "tests");
		const specl = { steppers: [stepper] };
		const reach = () => sourceReach([{ key: "X", entry: stepper, pages }], [configDir], configDir);
		const state = () => dependencyState(dependencyRoots(specl, [configDir], configDir, configDir), reach());
		const changes = async (file: string) => {
			const before = await state();
			nodeFS.appendFileSync(path.join(repo, file), "\n");
			return JSON.stringify(await state()) !== JSON.stringify(before);
		};
		return {
			unimported: await changes("app/src/unrelated.ts"),
			document: await changes("app/docs/readme.md"),
			rules: await changes("app/src/rules.n3"),
			imported: await changes("app/src/helper.ts"),
		};
	}
	/** A source the stepper doesn't import and a document outside the sources leave the state as it was; a file that isn't a source, such as
	 *  a rule file a module reads as it runs, and an imported source change it. */
	const NARROWED = { unimported: false, document: false, rules: true, imported: true };

	it("narrows a module whose stepper a config names through a link under node_modules, as an application names a framework's", async () => {
		const repo = aBuiltModule({ "tsconfig.json": DIRS });
		nodeFS.mkdirSync(path.join(repo, "tests/node_modules"), { recursive: true });
		nodeFS.symlinkSync(path.join(repo, "app"), path.join(repo, "tests/node_modules/app"));
		expect(await changesOf(repo, "./node_modules/app/build/x-stepper")).toEqual(NARROWED);
	});

	it("reads a module's browser bundles for a stepper that loads pages alone, since a page reads its sources through a bundle that an import doesn't name", async () => {
		const repo = aBuiltModule({ "tsconfig.json": DIRS });
		nodeFS.mkdirSync(path.join(repo, "app/scripts"));
		nodeFS.writeFileSync(path.join(repo, "app/scripts/bundles.ts"), "");
		expect(await changesOf(repo, "../app/build/x-stepper"), "a stepper that doesn't load pages").toEqual(NARROWED);
		expect(await changesOf(repo, "../app/build/x-stepper", true), "a module that hasn't built its bundles reads its sources whole").toEqual({ ...NARROWED, unimported: true });
		nodeFS.mkdirSync(path.join(repo, "app/build/metafiles/build"), { recursive: true });
		const metafile = { outputs: { "build/page.js": { inputs: { "src/helper.ts": {}, "../node_modules/lit/index.js": {} } }, "build/page.js.map": { inputs: {} } } };
		nodeFS.writeFileSync(path.join(repo, "app/build/metafiles/build/page.meta.json"), JSON.stringify(metafile));
		expect(await changesOf(repo, "../app/build/x-stepper", true), "a built bundle reads the inputs its metafile names").toEqual(NARROWED);
	});

	it("keys the sources of each output of a built bundle apart, and names each output's key by its file's name", async () => {
		const repo = aBuiltModule({ "tsconfig.json": DIRS });
		nodeFS.mkdirSync(path.join(repo, "app/scripts"));
		nodeFS.writeFileSync(path.join(repo, "app/scripts/bundles.ts"), "");
		nodeFS.mkdirSync(path.join(repo, "app/build/metafiles/build/page"), { recursive: true });
		const outputs = {
			"build/page/page.js": { inputs: { "src/helper.ts": {}, "../node_modules/lit/index.js": {} } },
			"build/page/page.js.map": { inputs: {} },
			"build/page/chunks/view-ABC123.js": { inputs: { "src/unrelated.ts": {} } },
			"build/page/chunks/chunk-XYZ789.js": { inputs: { "../node_modules/lit/index.js": {} } },
		};
		nodeFS.writeFileSync(path.join(repo, "app/build/metafiles/build/page/page.meta.json"), JSON.stringify({ outputs }));
		const configDir = path.join(repo, "tests");
		const stepper = "../app/build/x-stepper";
		const reach = (pages: boolean) => sourceReach([{ key: "X", entry: stepper, pages }], [configDir], configDir);
		const [ofPage, ofView] = [bundleOutputKey("../app/build/page", "../app/src/helper.ts"), bundleOutputKey("../app/build/page", "../app/src/unrelated.ts")];
		expect(Object.fromEntries(reach(true).served), "an output that holds no source of the repository has no key").toEqual({ "page.js": [ofPage], "view-ABC123.js": [ofView] });
		expect([...reach(false).bundles.keys()], "a config whose steppers load no page reads no bundle").toEqual([]);
		const state = () => dependencyState(dependencyRoots({ steppers: [stepper] }, [configDir], configDir, configDir), reach(true));
		const before = await state();
		nodeFS.appendFileSync(path.join(repo, "app/src/unrelated.ts"), "\n");
		const after = await state();
		expect(Object.keys(after ?? {}).filter((key) => after?.[key] !== before?.[key])).toEqual([ofView]);
	});

	it("keys each stepper's sources apart, so a change to a source one stepper alone imports changes that stepper's digest alone", async () => {
		const repo = aBuiltModule({ "tsconfig.json": DIRS });
		nodeFS.writeFileSync(path.join(repo, "app/src/y-stepper.ts"), 'import { unrelated } from "./unrelated.js";\nexport const y = unrelated;\n');
		const configDir = path.join(repo, "tests");
		const steppers = [
			{ key: "X", entry: "../app/build/x-stepper", pages: false },
			{ key: "Y", entry: "../app/src/y-stepper.ts", pages: false },
		];
		const state = async () =>
			dependencyState(dependencyRoots({ steppers: steppers.map(({ entry }) => entry) }, [configDir], configDir, configDir), sourceReach(steppers, [configDir], configDir));
		const before = await state();
		nodeFS.appendFileSync(path.join(repo, "app/src/unrelated.ts"), "\n");
		const after = await state();
		expect(Object.keys(after ?? {}).filter((key) => after?.[key] !== before?.[key])).toEqual(["Y"]);
	});

	it("reads a module's directories from its build's tsconfig where tsconfig.json states only the options its builds share", async () => {
		const repo = aBuiltModule({ "tsconfig.json": { compilerOptions: {} }, "tsconfig.build.json": DIRS });
		expect(await changesOf(repo, "../app/build/x-stepper")).toEqual(NARROWED);
	});
});

describe("the sources a config's bases reach", () => {
	/** A module whose tsconfig declares its source and output directories, with a source, a run's capture and a build's declaration file. */
	const aModule = (): string => {
		const repo = aRepository({
			"package.json": JSON.stringify({ name: "app" }),
			"tsconfig.json": JSON.stringify({ compilerOptions: { rootDir: "src", outDir: "build" } }),
			"src/a.ts": "export const a = 1;\n",
			"src/capture/inner.ts": "",
			"capture/run/output.ts": "",
			"build/a.d.ts": "",
		});
		return repo;
	};

	it("holds the sources under a base and leaves out the capture directories and the module's output directory, which are derived", () => {
		const repo = aModule();
		const { bases } = sourceReach([], [repo], repo);
		expect([...bases].map((file) => path.relative(repo, file))).toEqual([path.join("src", "a.ts")]);
	});

	it("keys what each feature's file imports apart from what every feature reads, so a change to a source one feature imports changes that feature's imports alone", async () => {
		const repo = aRepository({
			"package.json": JSON.stringify({ name: "app" }),
			"features/a.feature.ts": 'import { helper } from "./support/helper.js";\nimport { shared } from "../shared.js";\nexport const features = { a: [helper, shared] };\n',
			"features/b.feature.ts": "export const features = { b: [] };\n",
			"features/support/helper.ts": 'export const helper = "h";\n',
			"backgrounds/page.feature.ts": 'import { shared } from "../shared.js";\nexport const backgrounds = { page: [shared] };\n',
			"shared.ts": 'export const shared = "s";\n',
		});
		const [ofA, ofB] = [featureImportsKey("/features/a.feature.ts"), featureImportsKey("/features/b.feature.ts")];
		const { features, bases, backgrounds } = sourceReach([], [repo], repo);
		expect([...(features.get("/features/a.feature.ts") ?? [])].map((file) => path.relative(repo, file)).sort(), "a's file imports its helper and the shared source").toEqual([
			path.join("features", "support", "helper.ts"),
			"shared.ts",
		]);
		expect([...(features.get("/features/b.feature.ts") ?? [])], "b's file imports nothing").toEqual([]);
		expect([...bases].map((file) => path.relative(repo, file)).sort(), "the base's sources outside its features and backgrounds, which every feature reads").toEqual(["shared.ts"]);
		expect([...backgrounds].map((file) => path.relative(repo, file)).sort(), "the backgrounds and what they import").toEqual([
			path.join("backgrounds", "page.feature.ts"),
			"shared.ts",
		]);
		const state = () => dependencyState([repo], sourceReach([], [repo], repo), [path.join(repo, "features")]);
		const changed = async (file: string) => {
			const before = await state();
			nodeFS.appendFileSync(path.join(repo, file), "\n");
			const after = await state();
			return Object.keys(after ?? {}).filter((key) => after?.[key] !== before?.[key]);
		};
		expect(Object.keys((await state()) ?? {}).sort(), "the root, and the imports of each source in the features directory").toEqual(
			[".", ofA, ofB, featureImportsKey("/features/support/helper.ts")].sort(),
		);
		expect(await changed("features/support/helper.ts"), "a source a alone imports").toEqual([ofA]);
		expect(await changed("shared.ts"), "a source of the base outside its features and backgrounds, which a's file imports too").toEqual(["."]);
		const ofBackgrounds = () => sourcesDigest(sourceReach([], [repo], repo).backgrounds, repo);
		const before = ofBackgrounds();
		expect(await changed("backgrounds/page.feature.ts"), "a background's source, which a feature reads through the lines it expands to").toEqual([]);
		expect(ofBackgrounds(), "the digest of the backgrounds' sources states the change").not.toBe(before);
		expect(await changed("features/b.feature.ts"), "a feature's own file, whose digest a caller holds apart").toEqual([]);
	});

	it("leaves out a package that isn't installed, and throws where a package's exports don't read, rather than leaving its files out", () => {
		const repo = aModule();
		nodeFS.writeFileSync(path.join(repo, "src/a.ts"), 'import "@t/absent";\nexport const a = 1;\n');
		expect([...sourceReach([], [repo], repo).bases].map((file) => path.relative(repo, file))).toEqual([path.join("src", "a.ts")]);
		nodeFS.mkdirSync(path.join(repo, "node_modules/@t/broken"), { recursive: true });
		nodeFS.writeFileSync(path.join(repo, "node_modules/@t/broken/package.json"), JSON.stringify({ name: "@t/broken", exports: { "./x": {} } }));
		nodeFS.writeFileSync(path.join(repo, "src/a.ts"), 'import "@t/broken/x";\nexport const a = 1;\n');
		expect(() => sourceReach([], [repo], repo)).toThrow(conditionMapWithoutTargetRefusal("@t/broken", "./x"));
	});

	it("reads each module's tsconfig once and resolves each directory's module once, however often either is requested", () => {
		const repo = aModule();
		const read = vitest.spyOn(nodeFS, "readFileSync");
		const checked = vitest.spyOn(nodeFS, "existsSync");
		try {
			const first = moduleDirsOf(repo);
			for (let i = 0; i < 5; i++) expect(moduleDirsOf(repo)).toBe(first);
			expect(read.mock.calls.filter(([file]) => String(file).endsWith("tsconfig.json"))).toHaveLength(1);
			const deep = path.join(repo, "src", "x", "y", "z.ts");
			expect(moduleRootOf(deep)).toBe(repo);
			const askedOnce = checked.mock.calls.length;
			for (let i = 0; i < 5; i++) expect(moduleRootOf(deep)).toBe(repo);
			expect(checked.mock.calls.length - askedOnce, "a repeated request checks only that the location exists").toBeLessThanOrEqual(5 * 2);
		} finally {
			read.mockRestore();
			checked.mockRestore();
		}
	});
});
