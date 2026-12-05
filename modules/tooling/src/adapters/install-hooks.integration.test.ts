import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installHooks } from "../../bin/install-hooks.mjs";

const tempDirs: string[] = [];
afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
	}
});

/** The environment without git's variables. A commit hook sets them for its own repository. */
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", env }).trim();
const configOf = (cwd: string, key: string) => {
	try {
		return git(cwd, "config", "--get", key);
	} catch {
		return undefined;
	}
};

const DRIVER = "entries";

/** A repository whose .gitattributes names a merge driver for the actualities file, with one commit and a linked worktree beside it. */
function aRepositoryWithWorktree(): { main: string; linked: string } {
	const dir = mkdtempSync(join(tmpdir(), "install-hooks-"));
	tempDirs.push(dir);
	const main = join(dir, "main");
	git(dir, "init", "-q", main);
	writeFileSync(join(main, ".gitattributes"), `actualities.json merge=${DRIVER}\n`);
	git(main, "add", ".gitattributes");
	git(main, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "start");
	const linked = join(dir, "linked");
	git(main, "worktree", "add", "-q", "-b", "w", linked);
	return { main, linked };
}

describe("install-hooks", () => {
	it("sets a linked worktree's hooks and merge driver in its own configuration, and leaves the main checkout's as they were", () => {
		const { main, linked } = aRepositoryWithWorktree();
		const driver = import.meta.filename;
		installHooks(main, "/main/hooks", driver);
		installHooks(linked, "/linked/hooks", driver);
		expect(configOf(main, "core.hooksPath")).toBe("/main/hooks");
		expect(configOf(linked, "core.hooksPath")).toBe("/linked/hooks");
		expect(configOf(linked, `merge.${DRIVER}.driver`), "the driver .gitattributes names").toBe(`node "${driver}" %O %A %B`);
	});

	it("doesn't register the merge driver where the driver isn't installed", () => {
		const { main } = aRepositoryWithWorktree();
		installHooks(main, "/main/hooks", join(main, "absent.js"));
		expect(configOf(main, "core.hooksPath")).toBe("/main/hooks");
		expect(configOf(main, `merge.${DRIVER}.driver`)).toBeUndefined();
	});
});
