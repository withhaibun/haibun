import { testTempDir } from "../../test/temp-dir.js";
import nodeFS, { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

import { basesFrom, Refused } from "../../domains/util.js";
import { TFileSystem } from "../../adapters/workspace-lib.js";
import type { TRunPolicyConfig } from "../../../run-policy/domains/run-policy.js";
import { runOfFeatures } from "../../records/domains/suite.js";
import { baseWithoutFeaturesRefusal, featureFiles, kirejiExportRefusal, noFeatureRefusal, shouldProcess } from "./feature-files.js";

/** The files of each directory, by name. */
type TMockFiles = Record<string, Record<string, string>>;

class MockFS {
	constructor(private files: TMockFiles) {}

	existsSync(where: string) {
		return !!this.files[where];
	}
	readFileSync(where: string) {
		const e = where.split("/");
		const name = e[3];
		const content = name === undefined ? undefined : this.files[e.slice(0, 3).join("/")]?.[name];
		if (content === undefined) throw new Error(`${where} isn't a file`);
		return content;
	}
	statSync(where: string) {
		return { isDirectory: () => !!this.files[where] };
	}
	readdirSync(where: string): string[] {
		return Object.keys(this.files[where] || {});
	}
}

const nfs = (files: TMockFiles) => <TFileSystem>(new MockFS(files) as unknown);

describe("the feature files of a file system", () => {
	// A base must offer features. Every refusal below is the same claim: given bases that don't hold a feature are an error,
	// whether the directory is missing, empty, or holds backgrounds alone.
	const feature = (base: string, dir: "features" | "backgrounds", name: string) => ({ base, path: `/${dir}/${name}.feature`, name: `/${dir}/${name}`, content: "#" });

	it.each([
		["the directory does not exist", ["/"], { existsSync: () => false }],
		["it doesn't hold features or backgrounds", ["/"], { existsSync: () => true, statSync: () => ({ isDirectory: () => true }), readdirSync: () => [] }],
		["it holds backgrounds and doesn't hold features", ["/0"], nfs({ "/0/backgrounds": { "a.feature": "#" } })],
		["the bases don't hold a file", ["/,x"], { existsSync: () => true, statSync: () => ({ isDirectory: () => true }), readdirSync: () => [] }],
		["the bases don't hold a feature", basesFrom("/0,/1"), nfs({ "/0/backgrounds": { "a.feature": "#" }, "/1/backgrounds": { "a.feature": "#" } })],
		["the first base doesn't hold a file", basesFrom("/0,/1"), nfs({ "/1/backgrounds": { "a.feature": "#" } })],
		["the second base doesn't hold a file", basesFrom("/0,/1"), nfs({ "/0/backgrounds": { "a.feature": "#" } })],
	])("refuses when %s", async (_, bases, fs) => {
		await expect(featureFiles(fs as TFileSystem).collect(bases as string[], [], undefined)).rejects.toThrow();
	});

	it.each([
		["one base with features", ["/0"], { "/0/features": { "a.feature": "#" } }, { features: [feature("/0", "features", "a")], backgrounds: [] }],
		[
			"one base with both",
			["/0"],
			{ "/0/features": { "a.feature": "#" }, "/0/backgrounds": { "b.feature": "#" } },
			{ features: [feature("/0", "features", "a")], backgrounds: [feature("/0", "backgrounds", "b")] },
		],
		[
			"two bases, each with features",
			basesFrom("/0,/1"),
			{ "/0/features": { "a.feature": "#" }, "/1/features": { "b.feature": "#" } },
			{ features: [feature("/0", "features", "a"), feature("/1", "features", "b")], backgrounds: [] },
		],
		[
			"two bases, one holding the features and the other the backgrounds",
			basesFrom("/0,/1"),
			{ "/0/backgrounds": { "a.feature": "#" }, "/1/features": { "b.feature": "#" } },
			{ features: [feature("/1", "features", "b")], backgrounds: [feature("/0", "backgrounds", "a")] },
		],
	])("collects %s", async (_, bases, files, expected) => {
		expect(await featureFiles(nfs(files)).collect(bases as string[], [], undefined)).toEqual(expected);
	});

	it("reads the backgrounds of each base without its features, where the first base holds features alone", async () => {
		const files = { "/0/features": { "a.feature": "#" }, "/1/backgrounds": { "b.feature": "#" } };
		expect(await featureFiles(nfs(files)).backgrounds(basesFrom("/0,/1"), undefined)).toEqual([feature("/1", "backgrounds", "b")]);
	});

	it("collects a base that names a file as one feature, whatever its extension, where the filter takes it", async () => {
		const dir = testTempDir("file-base-");
		const guide = join(dir, "GUIDE.md");
		writeFileSync(guide, `# A guide\n\n    given example as "test"\n`);
		const collected = await featureFiles(nodeFS).collect([guide], ["GUIDE"], undefined);
		expect(collected.features.map(({ base, path, content }) => ({ base, path, content }))).toEqual([{ base: dir, path: "/GUIDE.md", content: readFileSync(guide, "utf-8") }]);
		await expect(featureFiles(nodeFS).collect([guide], ["other"], undefined), "a filter that doesn't take the file doesn't collect a feature").rejects.toThrow(
			noFeatureRefusal([guide], ["other"]),
		);
	});

	it("selects by a feature's path from its base, so neither a filter nor a run policy reads the directories that hold the base", async () => {
		const files = { "/smoke/features": { "r_health.feature": "#", "w_write.feature": "#" } };
		const collecting = (filter: string[], policy?: TRunPolicyConfig) =>
			featureFiles(nfs(files))
				.collect(["/smoke"], filter, policy)
				.then(({ features }) => features.map(({ path }) => path));
		await expect(collecting(["smoke"])).rejects.toThrow(baseWithoutFeaturesRefusal("/smoke", ["smoke"]));
		expect(await collecting(["/features/w_write.feature"]), "a feature's whole path selects it").toEqual(["/features/w_write.feature"]);
		expect(await collecting([], { place: "prod", dirFilters: [{ dir: "*", access: "r" }] })).toEqual(["/features/r_health.feature"]);
	});

	it("names the filter where it doesn't match a feature a base holds, so the base doesn't read as empty", async () => {
		const collecting = featureFiles(nfs({ "/b/features": { "graph.feature": "#" } })).collect(["/b"], ["ask-vc"], undefined);
		await expect(collecting).rejects.toThrow(baseWithoutFeaturesRefusal("/b", ["ask-vc"]));
	});
});

describe("the name a kireji module exports for its directory", () => {
	/** A base that holds a feature, and a kireji module in its `dir` directory that exports `exported`. */
	const baseWith = (dir: "features" | "backgrounds", exported: string): string => {
		const base = testTempDir("kireji-export-");
		for (const name of ["features", "backgrounds"]) mkdirSync(join(base, name));
		writeFileSync(join(base, "features", "plain.feature"), "#");
		writeFileSync(join(base, dir, "one.feature.ts"), `export const ${exported} = { "A feature": ["a step"] };\n`);
		return base;
	};

	it.each(["features", "backgrounds"] as const)("takes a %s directory's module that exports %s", async (dir) => {
		const collected = await featureFiles(nodeFS).collect([baseWith(dir, dir)], undefined, undefined);
		expect(collected[dir].map(({ path }) => path)).toContain(`/${dir}/one.feature.ts`);
	});

	it.each([
		["backgrounds", "features"],
		["features", "backgrounds"],
	] as const)("refuses a %s directory's module that exports %s, naming the export its directory takes", async (dir, exported) => {
		const base = baseWith(dir, exported);
		const refusal = await featureFiles(nodeFS)
			.collect([base], undefined, undefined)
			.catch((e: unknown) => e);
		expect(refusal).toBeInstanceOf(Refused);
		expect((refusal as Refused).message).toContain(kirejiExportRefusal(join(base, dir, "one.feature.ts"), dir, true));
	});
});

describe("shouldProcess", () => {
	it.each([
		["a call without a type or a filter takes everything", "hi.feature", undefined, undefined, true],
		["a filter matching the name takes it", "hi.feature", undefined, ["hi"], true],
		["a filter matching a directory of features takes each feature in it", "/features/smoke/hi.feature", "feature", ["smoke"], true],
		["a type the file is not is refused", "hi.feature", "wrong", undefined, false],
		["a filter the name does not match is refused", "hi.feature", undefined, ["wrong"], false],
	])("%s", (_, path, type, filter, expected) => {
		expect(shouldProcess(path as string, type as string | undefined, filter as string[] | undefined)).toBe(expected);
	});

	it("takes each feature runOfFeatures names and no other, whatever characters its path has", () => {
		const named = ["/features/one.feature", "/features/a, b (c)+.feature"];
		const others = ["/features/one.feature.ts", "/lib/features/one.feature", "/features/one-feature", "/features/a.feature", "/features/a, b ccc.feature"];
		const { filter } = runOfFeatures("tests/config.json", named);
		expect([...named, ...others].filter((path) => shouldProcess(path, "feature", filter.split(",")))).toEqual(named);
	});
});
