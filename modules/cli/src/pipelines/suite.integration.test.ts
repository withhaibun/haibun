import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vitest } from "vitest";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { fileSystem } from "../adapters/processes.js";
import { SuiteSchema } from "@haibun/core/lib/records/domains/suite.js";
import { PROCESSORS_PER_INSTANCE } from "../domains/suite.js";
import type { TSuite, TSuiteRun } from "../ports.js";
import { notASuite, runSuite, sharesFilesRefusal, suiteConfigFiles, suiteEntryMismatch, suiteListsNotConfig, suiteOf, configEndedRefusal } from "./suite.js";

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

/** The option that states the port a test stepper opens. */
const PORT_OPTION = "HAIBUN_O_TESTSTEPPER_PORT";
/** The port the test stepper listens on where its option is unset. */
const PORT_UNSET = 8000;

/** The runs of a suite's configs, `concurrency` at once, whose steppers each declare PORT_OPTION. Each run records its arguments and
 *  directory, holds until the test releases it, and fails with 3 for each config `failing` names. `instanceCapacity` is what the host holds for
 *  the instances its configs run, which a test narrows where it is about the instances a lane declares. */
function runs(
	ran: string[],
	{ failing = [], concurrency = 1, instanceCapacity = Number.POSITIVE_INFINITY }: { failing?: readonly string[]; concurrency?: number; instanceCapacity?: number } = {},
) {
	const started: { config: string; release: () => void }[] = [];
	const run: TSuiteRun = (args, cwd) => {
		ran.push(`${cwd}: ${args.join(" ")}`);
		const config = String(args[0]);
		return new Promise((resolve) => started.push({ config, release: () => resolve(failing.some((named) => config.endsWith(named)) ? 3 : 0) }));
	};
	const suite: TSuite = { concurrency, rehearsalConcurrency: concurrency, instanceCapacity, portOptions: () => Promise.resolve([{ option: PORT_OPTION, unset: PORT_UNSET }]) };
	/** Releases each run that has started and not ended, until the suite ends. */
	const releasing = async <T>(running: Promise<T>): Promise<T> => {
		let ended = false;
		const result = running.finally(() => {
			ended = true;
		});
		while (!ended) {
			await new Promise((resolve) => setImmediate(resolve));
			started.splice(0).forEach(({ release }) => release());
		}
		return result;
	};
	return { suite, run, started, releasing };
}

/** A directory of configs, each by its path with the port it states, or without a port where the value is undefined. */
function configsWithPorts(ports: Record<string, number | undefined>): string {
	const root = testTempDir("suite-ports-");
	for (const [config, port] of Object.entries(ports)) {
		const file = join(root, config.endsWith(".json") ? config : join(config, "config.json"));
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, JSON.stringify({ steppers: [], ...(port === undefined ? {} : { moduleOptions: { [PORT_OPTION]: String(port) } }) }));
	}
	return root;
}

describe("a suite", () => {
	it("is a JSON file that states configs, each by its path from the suite's directory, and any other file a command names first is a config", () => {
		const root = aSuite();
		expect(suiteOf(join(root, "e2e.json"), fileSystem)).toEqual({ configs: [join(root, "tests"), join(root, "profile/config-reopened.json")] });
		expect(suiteOf(join(root, "tests", "config.json"), fileSystem)).toBeUndefined();
		expect(suiteOf(join(root, "tests"), fileSystem)).toBeUndefined();
		expect(suiteConfigFiles(join(root, "e2e.json"), fileSystem)).toEqual([join(root, "tests/config.json"), join(root, "profile/config-reopened.json")]);
		expect(() => suiteConfigFiles(join(root, "tests", "config.json"), fileSystem)).toThrow(notASuite(join(root, "tests", "config.json")));
	});

	it("refuses configs that aren't a list of paths, a suite that states a key its schema doesn't, and a path that doesn't name a config", () => {
		const recorded = aSuite();
		writeFileSync(join(recorded, "e2e.json"), JSON.stringify({ records: { store: "capture/records.sqlite", quads: 1_000 }, configs: ["tests"] }));
		const recordedFile = join(recorded, "e2e.json");
		expect(() => suiteOf(recordedFile, fileSystem), "a suite's store is its repository's, which the suite doesn't state").toThrow(suiteEntryMismatch(recordedFile));
		expect(() => suiteOf(recordedFile, fileSystem), "the schema names the stated key").toThrow(/records/);
		const tests = aSuite("tests");
		expect(() => suiteOf(join(tests, "e2e.json"), fileSystem)).toThrow(suiteEntryMismatch(join(tests, "e2e.json")));
		const empty = aSuite([]);
		expect(() => suiteOf(join(empty, "e2e.json"), fileSystem)).toThrow(suiteEntryMismatch(join(empty, "e2e.json")));
		const absent = aSuite(["tests", "absent"]);
		expect(() => suiteOf(join(absent, "e2e.json"), fileSystem)).toThrow(suiteListsNotConfig(join(absent, "e2e.json"), [join(absent, "absent")]));
	});

	it("runs each config with the filter and options the command gives, from the command's directory", async () => {
		const ran: string[] = [];
		const root = configsWithPorts({ tests: 8100 });
		const { suite, run, releasing } = runs(ran);
		const args = ["--once", "e2e.json", "agent-", "--with-steppers=debugger-stepper"];
		expect(await releasing(runSuite("e2e.json", [join(root, "tests")], args, root, {}, { fs: fileSystem, suite }, run))).toBe(0);
		expect(ran).toEqual([`${root}: ${join(root, "tests")} --once agent- --with-steppers=debugger-stepper`]);
	});

	it("runs configs whose ports differ by more than the derived span at once, up to its concurrency, and the configs of one directory in the order it lists", async () => {
		const root = configsWithPorts({ a: 8100, b: 8200, "c/config.json": 8300, "c/config-reopened.json": 8300, d: 8400 });
		const configs = ["a", "b", "c/config.json", "c/config-reopened.json", "d"].map((config) => join(root, config));
		const ran: string[] = [];
		const { suite, run, started } = runs(ran, { concurrency: 3 });
		const running = runSuite("e2e.json", configs, ["e2e.json"], root, {}, { fs: fileSystem, suite }, run);
		// c's lane declares two instances, the most, so it starts first.
		await vitest.waitFor(() => expect(started.map(({ config }) => config)).toEqual([configs[2], configs[0], configs[1]]));
		started.splice(0).forEach(({ release }) => release());
		await vitest.waitFor(() => expect(started.map(({ config }) => config)).toEqual([configs[3], configs[4]]));
		started.splice(0).forEach(({ release }) => release());
		expect(await running).toBe(0);
	});

	it("runs the configs of a rehearsal at once, up to its concurrency, though they share a port and a directory, and loads no stepper for their ports", async () => {
		const root = configsWithPorts({ "c/config.json": 8300, "c/config-reopened.json": 8300, d: 8310 });
		const configs = ["c/config.json", "c/config-reopened.json", "d"].map((config) => join(root, config));
		const { suite, run, started } = runs([], { concurrency: 1 });
		const loaded = vitest.fn(suite.portOptions);
		const running = runSuite(
			"e2e.json",
			configs,
			["e2e.json", "--dry-run", "--once"],
			root,
			{},
			{ fs: fileSystem, suite: { ...suite, rehearsalConcurrency: 3, portOptions: loaded } },
			run,
		);
		await vitest.waitFor(() => expect(started.map(({ config }) => config)).toEqual(configs));
		started.splice(0).forEach(({ release }) => release());
		expect(await running).toBe(0);
		expect(loaded).not.toHaveBeenCalled();
	});

	it("runs lanes one after another where a port lies within the derived span of another, the default of an unset option included", async () => {
		const root = configsWithPorts({ a: 8100, b: 8120, c: undefined, d: 8010 });
		const configs = ["a", "b", "c", "d"].map((config) => join(root, config));
		const ran: string[] = [];
		const { suite, run, started } = runs(ran, { concurrency: 1 + configs.length });
		const running = runSuite("e2e.json", configs, ["e2e.json"], root, {}, { fs: fileSystem, suite }, run);
		const [a, b, c, d] = configs;
		await vitest.waitFor(() =>
			expect(
				started.map((run) => run.config),
				"b lies within the span of a, and d within the span of c's default",
			).toEqual([a, c]),
		);
		started.splice(0).forEach(({ release }) => release());
		await vitest.waitFor(() => expect(started.map((run) => run.config)).toEqual([b, d]));
		started.splice(0).forEach(({ release }) => release());
		expect(await running).toBe(0);
	});

	it("runs lanes one after another where their configs write one directory, as two configs that run one test group do", async () => {
		const root = testTempDir("suite-writes-");
		const written = { a: "../shared", b: "../shared", c: "../other" };
		const ports = { a: 8100, b: 8300, c: 8500 };
		for (const [config, writes] of Object.entries(written)) {
			mkdirSync(join(root, config), { recursive: true });
			writeFileSync(
				join(root, config, "config.json"),
				JSON.stringify({ steppers: [], writes: [writes], moduleOptions: { [PORT_OPTION]: String(ports[config as keyof typeof ports]) } }),
			);
		}
		const configs = ["a", "b", "c"].map((config) => join(root, config));
		const { suite, run, started } = runs([], { concurrency: configs.length });
		const running = runSuite("e2e.json", configs, ["e2e.json"], root, {}, { fs: fileSystem, suite }, run);
		const [a, b, c] = configs;
		await vitest.waitFor(() =>
			expect(
				started.map((run) => run.config),
				"b writes the directory a writes",
			).toEqual([a, c]),
		);
		started.splice(0).forEach(({ release }) => release());
		await vitest.waitFor(() => expect(started.map((run) => run.config)).toEqual([b]));
		started.splice(0).forEach(({ release }) => release());
		expect(await running).toBe(0);
	});

	it("counts a port an instance config under a lane states, and not the default of a port an instance config leaves unset", async () => {
		const root = configsWithPorts({ a: 8100, "a/stated/config.json": 8040, "a/launched/config.json": undefined, b: undefined, d: 8060 });
		const configs = ["a", "b", "d"].map((config) => join(root, config));
		const ran: string[] = [];
		const { suite, run, started } = runs(ran, { concurrency: 3 });
		const running = runSuite("e2e.json", configs, ["e2e.json"], root, {}, { fs: fileSystem, suite }, run);
		const [a, b, d] = configs;
		await vitest.waitFor(() =>
			expect(
				started.map((run) => run.config),
				"a's launched instance doesn't count b's default 8000, and its stated 8040 lies within the span of d's 8060",
			).toEqual([a, b]),
		);
		started.splice(0).forEach(({ release }) => release());
		await vitest.waitFor(() => expect(started.map((run) => run.config)).toEqual([d]));
		started.splice(0).forEach(({ release }) => release());
		expect(await running).toBe(0);
	});

	it("starts the lane that declares most instances first, and holds its instances' processors until it ends", async () => {
		// a declares two instances, its own and the instance config under its directory; b and c declare one each. The host holds four
		// processors, two per instance, so a runs alone though three lanes would fit, and b and c wait for what a gives back when it ends.
		const root = configsWithPorts({ a: 8100, "a/instance/config.json": undefined, b: 8300, c: 8500 });
		const configs = ["a", "b", "c"].map((config) => join(root, config));
		const ran: string[] = [];
		const { suite, run, started } = runs(ran, { concurrency: 3, instanceCapacity: 2 * PROCESSORS_PER_INSTANCE });
		const running = runSuite("e2e.json", configs, ["e2e.json"], root, {}, { fs: fileSystem, suite }, run);
		const [a, b, c] = configs;
		await vitest.waitFor(() => expect(started.map((run) => run.config)).toEqual([a]));
		started.forEach(({ release }) => release());
		await vitest.waitFor(() => expect(started.map((run) => run.config)).toEqual([a, b, c]));
		started.forEach(({ release }) => release());
		expect(await running).toBe(0);
	});

	it("reads a port the environment states for every config, so the configs run one after another", async () => {
		const root = configsWithPorts({ a: 8100, b: 8200 });
		const ran: string[] = [];
		const { suite, run, started } = runs(ran, { concurrency: 2 });
		const running = runSuite("e2e.json", [join(root, "a"), join(root, "b")], ["e2e.json"], root, { [PORT_OPTION]: "8300" }, { fs: fileSystem, suite }, run);
		await vitest.waitFor(() => expect(started).toHaveLength(1));
		started.splice(0).forEach(({ release }) => release());
		await vitest.waitFor(() => expect(started).toHaveLength(1));
		started.splice(0).forEach(({ release }) => release());
		expect(await running).toBe(0);
	});

	it("runs the configs of other directories after one fails, leaves the later configs of its directory unrun, and returns its code once every lane ends", async () => {
		const root = configsWithPorts({ a: 8100, "a/config-later.json": 8100, b: 8100, c: 8300 });
		const ran: string[] = [];
		const { suite, run, releasing } = runs(ran, { failing: ["a"] });
		const error = vitest.spyOn(console, "error").mockImplementation(() => undefined);
		const configs = ["a", "a/config-later.json", "b", "c"].map((config) => join(root, config));
		expect(await releasing(runSuite("e2e.json", configs, ["e2e.json"], root, {}, { fs: fileSystem, suite }, run))).toBe(3);
		expect(ran).toEqual([`${root}: ${join(root, "a")}`, `${root}: ${join(root, "b")}`, `${root}: ${join(root, "c")}`]);
		expect(error).toHaveBeenCalledWith(expect.stringContaining(sharesFilesRefusal(join(root, "a/config-later.json"), join(root, "a"))));
		expect(error).toHaveBeenCalledWith(expect.stringContaining(configEndedRefusal(join(root, "a"), 3)));
		error.mockRestore();
	});

	it("states a config that reads what a config of another directory leaves, runs it after that one, and leaves it unrun where that one fails", async () => {
		const root = configsWithPorts({ reader: 8100, writer: 8300 });
		writeFileSync(join(root, "reader", "config.json"), JSON.stringify({ steppers: [], informedBy: ["../writer/config.json"], moduleOptions: { [PORT_OPTION]: "8100" } }));
		const [reader, writer] = [join(root, "reader"), join(root, "writer")];
		const [error, info] = [vitest.spyOn(console, "error").mockImplementation(() => undefined), vitest.spyOn(console, "info").mockImplementation(() => undefined)];
		const suiteOfBoth = async (failing: string[]) => {
			const ran: string[] = [];
			const { suite, run, releasing } = runs(ran, { failing, concurrency: 2 });
			return { code: await releasing(runSuite("e2e.json", [reader, writer], ["e2e.json"], root, {}, { fs: fileSystem, suite }, run)), ran };
		};
		expect(await suiteOfBoth([])).toEqual({ code: 0, ran: [`${root}: ${writer}`, `${root}: ${reader}`] });
		expect(info.mock.calls[0]?.[0], "before a config starts").toBe(`e2e.json: ${reader} runs after ${writer} (${join(writer, "config.json")}), whose writes it reads`);
		expect(await suiteOfBoth(["writer"])).toEqual({ code: 3, ran: [`${root}: ${writer}`] });
		expect(error).toHaveBeenCalledWith(expect.stringContaining(sharesFilesRefusal(reader, writer)));
		error.mockRestore();
		info.mockRestore();
	});

	it("prints the configs it lists as a JSON array with --list, in place of running them", async () => {
		const ran: string[] = [];
		const info = vitest.spyOn(console, "info").mockImplementation(() => undefined);
		const { suite, run } = runs(ran);
		expect(await runSuite("e2e.json", ["tests", "profile/config-reopened.json"], ["e2e.json", "--list"], "/from", {}, { fs: fileSystem, suite }, run)).toBe(0);
		expect(info).toHaveBeenCalledWith('["tests","profile/config-reopened.json"]');
		expect(ran).toEqual([]);
		info.mockRestore();
	});

	it("matches haibun-cli-suite.schema.json, so an editor checks a suite file as suiteOf reads it", async () => {
		const schema = `${JSON.stringify(SuiteSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}\n`;
		await expect(schema).toMatchFileSnapshot("../../haibun-cli-suite.schema.json");
	});
});
