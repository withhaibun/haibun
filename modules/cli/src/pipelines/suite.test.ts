import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vitest } from "vitest";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { fileSystem } from "../adapters/processes.js";
import type { TSuite } from "../ports.js";
import { runSuite, suiteConfigFiles, suiteConfigs } from "./suite.js";

/** A directory that holds a suite of two configs, `tests` by its directory and `profile/config-reopened.json` by its file, and a config. */
function aSuite(configs: unknown = ["tests", "profile/config-reopened.json"]): string {
	const root = testTempDir("suite-");
	mkdirSync(join(root, "tests"));
	mkdirSync(join(root, "profile"));
	writeFileSync(join(root, "tests", "config.json"), JSON.stringify({ steppers: [] }));
	writeFileSync(join(root, "profile", "config-reopened.json"), JSON.stringify({ steppers: [], filter: ["b-"] }));
	writeFileSync(join(root, "e2e.json"), JSON.stringify({ configs }));
	return root;
}

/** A run of each config, which records its arguments and directory and fails with 3 for each config `failing` names. */
const runs = (ran: string[], failing: readonly string[] = []): TSuite => ({
	run: (args, cwd) => {
		ran.push(`${cwd}: ${args.join(" ")}`);
		return Promise.resolve(failing.some((config) => args[0]?.endsWith(config)) ? 3 : 0);
	},
});

describe("a suite", () => {
	it("is a JSON file that states configs, each by its path from the suite's directory, and any other file a command names first is a config", () => {
		const root = aSuite();
		expect(suiteConfigs(join(root, "e2e.json"), fileSystem)).toEqual([join(root, "tests"), join(root, "profile/config-reopened.json")]);
		expect(suiteConfigs(join(root, "tests", "config.json"), fileSystem)).toBeUndefined();
		expect(suiteConfigs(join(root, "tests"), fileSystem)).toBeUndefined();
		expect(suiteConfigFiles(join(root, "e2e.json"), fileSystem)).toEqual([join(root, "tests/config.json"), join(root, "profile/config-reopened.json")]);
		expect(() => suiteConfigFiles(join(root, "tests", "config.json"), fileSystem)).toThrow(/isn't a suite/);
	});

	it("refuses configs that aren't a list of paths, and a path that doesn't name a config", () => {
		expect(() => suiteConfigs(join(aSuite("tests"), "e2e.json"), fileSystem)).toThrow(/states "configs", which isn't a list of configs/);
		expect(() => suiteConfigs(join(aSuite([]), "e2e.json"), fileSystem)).toThrow(/isn't a list of configs/);
		expect(() => suiteConfigs(join(aSuite(["tests", "absent"]), "e2e.json"), fileSystem)).toThrow(/lists .*absent, which doesn't name a config/);
	});

	it("runs each config in the order it lists, from the command's directory, with the filter and options the command gives", async () => {
		const ran: string[] = [];
		const args = ["--once", "e2e.json", "agent-", "--with-steppers=debugger-stepper"];
		expect(await runSuite("e2e.json", ["tests", "profile/config-reopened.json"], args, "/from", { suite: runs(ran) })).toBe(0);
		expect(ran).toEqual(["/from: tests --once agent- --with-steppers=debugger-stepper", "/from: profile/config-reopened.json --once agent- --with-steppers=debugger-stepper"]);
	});

	it("stops at the first config that fails, with its code", async () => {
		const ran: string[] = [];
		expect(await runSuite("e2e.json", ["tests", "profile/config-reopened.json"], ["e2e.json"], "/from", { suite: runs(ran, ["tests"]) })).toBe(3);
		expect(ran).toEqual(["/from: tests"]);
	});

	it("prints the configs it lists as a JSON array with --list, in place of running them", async () => {
		const ran: string[] = [];
		const info = vitest.spyOn(console, "info").mockImplementation(() => undefined);
		expect(await runSuite("e2e.json", ["tests", "profile/config-reopened.json"], ["e2e.json", "--list"], "/from", { suite: runs(ran) })).toBe(0);
		expect(info).toHaveBeenCalledWith('["tests","profile/config-reopened.json"]');
		expect(ran).toEqual([]);
		info.mockRestore();
	});
});
