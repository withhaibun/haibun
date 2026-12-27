// Tests that a command run through runInRepository reads the repository it names, not the repository the hook's environment holds.
import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnv, listedFiles, listsNewFile, runInRepository } from "./listed-files.js";

describe("runInRepository", () => {
	it("reads the repository the command names, not the hook's, where the environment holds another repository's", () => {
		const here = mkdtempSync(join(tmpdir(), "listed-files-"));
		const elsewhere = mkdtempSync(join(tmpdir(), "listed-files-"));
		const stated = { dir: process.env.GIT_DIR, workTree: process.env.GIT_WORK_TREE };
		try {
			for (const dir of [here, elsewhere]) execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
			process.env.GIT_DIR = join(elsewhere, ".git");
			process.env.GIT_WORK_TREE = elsewhere;
			expect(runInRepository("git", here, ["rev-parse", "--show-toplevel"])).toBe(realpathSync(here));
		} finally {
			for (const [name, value] of [
				["GIT_DIR", stated.dir],
				["GIT_WORK_TREE", stated.workTree],
			] as const) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
			rmSync(here, { recursive: true, force: true });
			rmSync(elsewhere, { recursive: true, force: true });
		}
	});
});

describe("the settings a git command is run with", () => {
	it("are those stated here, and not those of the command that ran the hook, which it exports", () => {
		const here = mkdtempSync(join(tmpdir(), "listed-files-"));
		vi.stubEnv("GIT_CONFIG_PARAMETERS", "'core.fsmonitor'='true'");
		try {
			execFileSync("git", ["init", "-q"], { cwd: here, env: gitEnv() });
			expect(runInRepository("git", here, ["config", "core.fsmonitor"])).toBe("false");
		} finally {
			vi.unstubAllEnvs();
			rmSync(here, { recursive: true, force: true });
		}
	});
});

describe("a directory without a repository of its own", () => {
	it("isn't read as a part of the repository above it", () => {
		const outer = mkdtempSync(join(tmpdir(), "listed-files-"));
		try {
			execFileSync("git", ["init", "-q"], { cwd: outer, env: gitEnv() });
			const inner = join(outer, "inner");
			mkdirSync(inner);
			expect(() => listedFiles(inner, [""])).toThrow(inner);
			expect(() => listsNewFile(inner, "a.txt")).toThrow(inner);
		} finally {
			rmSync(outer, { recursive: true, force: true });
		}
	});
});

describe("a directory that holds a repository's own files under no .git", () => {
	it("isn't a repository git reads, so a program that a configuration written there names isn't run", () => {
		const written = mkdtempSync(join(tmpdir(), "listed-files-"));
		try {
			for (const dir of ["objects", "refs"]) mkdirSync(join(written, dir));
			writeFileSync(join(written, "HEAD"), "ref: refs/heads/main\n");
			writeFileSync(join(written, "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = true\n");
			expect(() => runInRepository("git", written, ["rev-parse", "--git-dir"])).toThrow(written);
		} finally {
			rmSync(written, { recursive: true, force: true });
		}
	});
});

describe("whether git would list a new file", () => {
	it("is stated for a path git doesn't ignore, and never for one in git's own directory, in any case", () => {
		const here = mkdtempSync(join(tmpdir(), "listed-files-"));
		try {
			expect(() => listsNewFile(here, "a.ts"), "outside a checkout").toThrow(here);
			runInRepository("git", here, ["init", "--quiet"]);
			writeFileSync(join(here, ".gitignore"), "*.key\nbuild\n");
			const listed = (paths: string[]) => paths.filter((path) => listsNewFile(here, path));
			expect(listed(["a.ts", ":a.ts", "src/new/a.ts", "a.key", "build/a.ts", ".git/hooks/pre-commit", ".GIT/config", "src/.git"])).toEqual(["a.ts", ":a.ts", "src/new/a.ts"]);
		} finally {
			rmSync(here, { recursive: true, force: true });
		}
	});
});
