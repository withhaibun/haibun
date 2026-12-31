import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ORIGIN_IN } from "../domains/declared-at.js";
import { sourcePathOf } from "../domains/source-link.js";
import { gitEnv } from "./listed-files.js";
import { testTempDir } from "../test/temp-dir.js";
import {
	checkoutsOf,
	fileOfSource,
	isListedByGit,
	isServableSource,
	lineLocation,
	originLocation,
	resolveOrigin,
	sourcePathOfFile,
	sourceText,
	stepLocation,
	unstatedRepositoryRefusal,
} from "./source-files.js";
import { statedTopOf } from "./workspace-lib.js";

/** A module core builds, whose built file and source map the watch build writes. */
const BUILT = join(import.meta.dirname, "../../../build/lib/domains/resource-domains.js");
const DECLARING = "declareDomain(";

describe("the origin of a declaration", () => {
	it("names a built module's source as its package names it, at the source's line, so a built path doesn't reach a record", () => {
		const builtLines = readFileSync(BUILT, "utf-8").split("\n");
		const line = builtLines.findIndex((text) => text.includes(DECLARING)) + 1;
		const origin = resolveOrigin({ module: `file://${BUILT}`, line, column: (builtLines[line - 1] ?? "").indexOf(DECLARING) + 1 });
		expect(origin).toMatchObject({
			in: ORIGIN_IN.module,
			module: "@haibun/core/lib/domains/resource-domains.ts",
			sourcePath: "@haibun/core/modules/core/src/lib/domains/resource-domains.ts",
		});
		const source = originLocation(origin);
		expect(source.fromRepository).toBe("modules/core/src/lib/domains/resource-domains.ts");
		expect(readFileSync(source.path, "utf-8").split("\n")[source.lineNumber - 1], "the source line of the call").toContain(DECLARING);
	});
});

describe("the source a file is stated as", () => {
	const file = join(import.meta.dirname, "source-files.integration.test.ts");
	const source = { package: "@haibun/core", path: "modules/core/src/lib/adapters/source-files.integration.test.ts" };
	it("is its package and its path in its repository, and names the file again in a checkout that holds it", () => {
		expect(sourcePathOfFile(file)).toBe(sourcePathOf(source));
		expect(fileOfSource(source, checkoutsOf([]))).toBe(file);
	});
	it("names no file for another package's name at the same path, a missing file, or a checkout that isn't held", () => {
		const checkouts = checkoutsOf([]);
		expect([
			fileOfSource({ ...source, package: "@haibun/other" }, checkouts),
			fileOfSource({ ...source, path: "modules/core/missing.ts" }, checkouts),
			fileOfSource(source, new Set()),
			sourcePathOfFile("/features/sent-as-text.feature"),
		]).toEqual([undefined, undefined, undefined, undefined]);
	});
});

describe("the place of a package's file in the repository the package states", () => {
	/** A package in the directory `dir` of a folder that no checkout holds, with the file `src/a.ts`. */
	const packageAt = (dir: string, stated: Record<string, unknown>): string => {
		const at = join(testTempDir("stated-"), dir);
		mkdirSync(join(at, "src"), { recursive: true });
		writeFileSync(join(at, "package.json"), JSON.stringify({ name: "@x/a", ...stated }));
		writeFileSync(join(at, "src", "a.ts"), "export const a = 1;\n");
		return join(at, "src", "a.ts");
	};
	const repository = { url: "https://example.org/x.git", directory: "modules/a" };

	it("is stated the same outside a checkout, in the repository's layout and where the package is installed, and git lists the file in neither", () => {
		for (const dir of ["modules/a", "node_modules/@x/a"]) {
			const file = packageAt(dir, { repository });
			expect(lineLocation({ path: file, lineNumber: 1 }), dir).toEqual({ path: file, lineNumber: 1, package: "@x/a", fromRepository: "modules/a/src/a.ts" });
			expect([isServableSource(file, new Set([resolve(file, "../../../..")])), isListedByGit(file)], dir).toEqual([false, false]);
		}
	});

	it("counts from the top of the repository's layout, and an installed package isn't in one", () => {
		const [laidOut, installed] = ["modules/a", "node_modules/@x/a"].map((dir) => packageAt(dir, { repository })) as [string, string];
		expect([statedTopOf(dirname(laidOut)), statedTopOf(dirname(installed))]).toEqual([resolve(laidOut, "../../../.."), undefined]);
	});

	it("isn't stated where the package doesn't state its repository, and a declaration there is refused with the field to state", () => {
		const file = packageAt("modules/a", {});
		expect([lineLocation({ path: file, lineNumber: 1 }), sourcePathOfFile(file)]).toEqual([undefined, undefined]);
		writeFileSync(file, "class A {\n\tsteps = declareSteps({\n\t\ta: {},\n\t});\n}\n");
		expect(() => stepLocation(file, ["A"], "a")).toThrow(unstatedRepositoryRefusal(file));
	});
});

describe("a file below a linked directory", () => {
	it("is stated by the directory the link reaches, before the file is written and after", () => {
		const top = realpathSync(mkdtempSync(join(tmpdir(), "source-files-")));
		try {
			execFileSync("git", ["init", "-q"], { cwd: top, env: gitEnv() });
			mkdirSync(join(top, "kept"));
			symlinkSync(join(top, "kept"), join(top, "linked"));
			writeFileSync(join(top, "package.json"), JSON.stringify({ name: "linked-sources", repository: {} }));
			const file = join(top, "linked", "new.feature");
			const named = sourcePathOf({ package: "linked-sources", path: "kept/new.feature" });
			expect(sourcePathOfFile(file)).toBe(named);
			writeFileSync(file, "Feature: as written\n");
			expect([sourcePathOfFile(file), sourcePathOfFile(join(top, "kept", "new.feature"))]).toEqual([named, named]);
		} finally {
			rmSync(top, { recursive: true, force: true });
		}
	});
});

describe("the text an instance serves of a source", () => {
	it("is a feature's text now, and a feature made after git's list was read is served, while a file git ignores isn't", () => {
		const top = realpathSync(mkdtempSync(join(tmpdir(), "source-files-")));
		const checkouts = new Set([top]);
		const [first, later, ignored] = ["first.feature", "later.feature", "ignored.feature"].map((name) => join(top, name)) as [string, string, string];
		try {
			execFileSync("git", ["init", "-q"], { cwd: top, env: gitEnv() });
			writeFileSync(join(top, ".gitignore"), "ignored.feature\n");
			for (const file of [first, ignored]) writeFileSync(file, "Feature: as written\n");
			expect([first, ignored].map((file) => isServableSource(file, checkouts))).toEqual([true, false]);
			expect(sourceText(first)).toBe("Feature: as written\n");
			for (const file of [first, later]) writeFileSync(file, "Feature: as edited\n");
			expect(sourceText(first)).toBe("Feature: as edited\n");
			expect(isServableSource(later, checkouts)).toBe(true);
			Object.defineProperty(process, "permission", { value: { has: (scope: string) => scope !== "child" }, configurable: true });
			expect(isServableSource(first, checkouts), "a process that may not start git serves no file by its listing").toBe(false);
		} finally {
			Reflect.deleteProperty(process, "permission");
			rmSync(top, { recursive: true, force: true });
		}
	});
});
