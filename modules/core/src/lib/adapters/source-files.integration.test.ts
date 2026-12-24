import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ORIGIN_IN } from "../domains/declared-at.js";
import { sourcePathOf } from "../domains/source-link.js";
import { gitEnv } from "./listed-files.js";
import { checkoutsOf, fileOfSource, isServableSource, originLocation, resolveOrigin, sourcePathOfFile, sourceText } from "./source-files.js";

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

describe("a file below a linked directory", () => {
	it("is stated by the directory the link reaches, before the file is written and after", () => {
		const top = realpathSync(mkdtempSync(join(tmpdir(), "source-files-")));
		try {
			execFileSync("git", ["init", "-q"], { cwd: top, env: gitEnv() });
			mkdirSync(join(top, "kept"));
			symlinkSync(join(top, "kept"), join(top, "linked"));
			writeFileSync(join(top, "package.json"), JSON.stringify({ name: "linked-sources" }));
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
