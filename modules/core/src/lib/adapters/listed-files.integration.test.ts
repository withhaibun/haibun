// Tests that a command run through runInRepository reads the repository it names, not the repository the hook's environment holds.
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnv, runInRepository } from "./listed-files.js";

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
