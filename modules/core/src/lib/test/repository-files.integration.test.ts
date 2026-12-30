import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { gitEnv } from "../adapters/listed-files.js";
import { importsOf, parsedSource, parsedText, resolvedSource, sourceFiles, workspacePackages } from "./repository-files.js";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A git repository holding each file with its contents. */
function aRepository(files: Record<string, string>): string {
	const repository = mkdtempSync(join(tmpdir(), "haibun-repository-"));
	made.push(repository);
	execFileSync("git", ["init", "--quiet"], { cwd: repository, env: gitEnv() });
	for (const [path, contents] of Object.entries(files)) {
		mkdirSync(join(repository, dirname(path)), { recursive: true });
		writeFileSync(join(repository, path), contents);
	}
	return repository;
}

describe("a repository's source files", () => {
	it("are the TypeScript files under the roots, apart from declarations, test modules and what git ignores", () => {
		const repository = aRepository({
			".gitignore": "src/generated/\n",
			"src/a.ts": "",
			"src/view.tsx": "",
			"src/a.test.ts": "",
			"src/a.test-fake.ts": "",
			"src/test/kit.ts": "",
			"src/types.d.ts": "",
			"src/generated/b.ts": "",
			"src/notes.md": "",
			"other/c.ts": "",
		});
		expect(sourceFiles(repository, ["src"])).toEqual(["src/a.ts", "src/view.tsx"]);
	});

	it("resolve a relative or workspace specifier to a source file, and don't resolve an external one", () => {
		const repository = aRepository({
			"modules/one/package.json": '{ "name": "@example/one" }',
			"modules/one/index.ts": "",
			"modules/one/src/lib/a.ts": "",
			"modules/one/src/lib/b.ts": "",
		});
		const packages = workspacePackages(repository, "modules");
		expect(packages).toEqual({ "@example/one": { directory: "modules/one" } });
		expect(resolvedSource(repository, "modules/one/src/lib/a.ts", "./b.js", packages)).toBe("modules/one/src/lib/b.ts");
		expect(resolvedSource(repository, "modules/one/src/lib/a.ts", "@example/one/build/lib/b.js", packages)).toBe("modules/one/src/lib/b.ts");
		expect(resolvedSource(repository, "modules/one/src/lib/a.ts", "@example/one", packages)).toBe("modules/one/index.ts");
		expect(resolvedSource(repository, "modules/one/src/lib/a.ts", "zod", packages)).toBeUndefined();
	});

	it("resolve a workspace specifier through its package's export map, by the source condition, an exact subpath or the longest wildcard", () => {
		const exports = {
			".": "./build/main.js",
			"./old/a.js": { types: "./build/types.d.ts", "haibun-source": "./src/lib/steps/a.js", default: "./build/lib/steps/a.js" },
			"./lib/*": { "haibun-source": "./src/lib/*", default: "./build/lib/*" },
			"./*": "./build/*",
		};
		const repository = aRepository({
			"modules/one/package.json": JSON.stringify({ name: "@example/one", exports }),
			"modules/one/src/main.ts": "",
			"modules/one/src/lib/steps/a.ts": "",
			"modules/one/src/lib/b.ts": "",
			"modules/one/src/c.ts": "",
		});
		const packages = workspacePackages(repository, "modules");
		const resolved = (specifier: string) => resolvedSource(repository, "modules/one/src/c.ts", specifier, packages);
		expect(resolved("@example/one")).toBe("modules/one/src/main.ts");
		expect(resolved("@example/one/old/a.js")).toBe("modules/one/src/lib/steps/a.ts");
		expect(resolved("@example/one/lib/b.js")).toBe("modules/one/src/lib/b.ts");
		expect(resolved("@example/one/c.js")).toBe("modules/one/src/c.ts");
		expect(resolved("@example/one/lib/a.js")).toBeUndefined();
	});

	it("import modules statically, dynamically and by re-export, each stated as importing values or only types", () => {
		const repository = aRepository({
			"src/a.ts": [
				'import { a } from "./values.js";',
				'import type { T } from "./types.js";',
				'import { type U, type V } from "./named-types.js";',
				'export type { W } from "./re-types.js";',
				'export { b } from "./re-values.js";',
				'export const c = () => import("./later.js");',
			].join("\n"),
		});
		expect(importsOf(parsedSource(repository, "src/a.ts")).map(({ specifier, typeOnly, line }) => [specifier, typeOnly, line])).toEqual([
			["./values.js", false, 1],
			["./types.js", true, 2],
			["./named-types.js", true, 3],
			["./re-types.js", true, 4],
			["./re-values.js", false, 5],
			["./later.js", false, 6],
		]);
	});

	it("are each parsed once while they hold the same text, and again once their text changes", () => {
		const repository = aRepository({ "src/a.ts": "export const a = 1;\n" });
		const first = parsedSource(repository, "src/a.ts");
		expect(parsedSource(repository, "src/a.ts")).toBe(first);
		expect(parsedText("src/a.ts", "export const a = 1;\n")).toBe(first);
		writeFileSync(join(repository, "src/a.ts"), "export const b = 2;\n");
		const changed = parsedSource(repository, "src/a.ts");
		expect(changed).not.toBe(first);
		expect(changed.text).toBe("export const b = 2;\n");
	});
});
