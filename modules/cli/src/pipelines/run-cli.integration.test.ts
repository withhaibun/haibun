import { AStepper, declareSteps, keepsPath } from "@haibun/core/lib/steps/domains/stepper.js";
import { EVENTS_CHANNEL, KEY_ENV } from "../domains/run.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { vitest, describe, it, expect } from "vitest";

import {
	BASE_PREFIX,
	CONTINUE_AFTER_ERROR,
	EVENT_TYPE,
	MODULE_OPTION_PREFIX,
	RECORDED_STATUS,
	STATUS,
	STAY,
	STAY_ALWAYS,
	STAY_FAILURE,
	STEP_DELAY,
} from "@haibun/core/lib/domains/protocol.js";
import { RECORDS_STORE_FILE } from "@haibun/core/lib/records/domains/suite.js";
import { recordedIn, recordRun } from "../test/recorded-runs.js";

const OTHER_OPTION = `${MODULE_OPTION_PREFIX}TESTSTEPSWITHOPTIONS_OTHER`;
import { HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS, passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import TestStepsWithOptions from "@haibun/core/lib/test/TestStepsWithOptions.js";
import { getDefaultOptions, getStepperOptionName, stringOrError } from "@haibun/core/lib/domains/util.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

import { MODULE_OPTION_NAME_SHAPE, SpeclSchema, type TSpecl } from "@haibun/core/lib/actuality.js";
import type { TProtoOptions, TWorld } from "@haibun/core/lib/world.js";
import { OPTION_RUN_POLICY, OPTION_DRY_RUN, type TRunPolicyConfig } from "@haibun/core/run-policy/domains/run-policy.js";
import * as lib from "./run-cli.js";
import * as command from "./run-command.js";
import { ConfigReader, extendsItselfRefusal, readsDotenv, repeatedStepperRefusal } from "./specl.js";
import { CATEGORY_STATES, OPTION_CATEGORY, baseRead, notAnOptionRefusal, processBaseEnvToOptionsAndErrors, stateFolder } from "@haibun/core/lib/domains/base-options.js";
import { shellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";
import { lineMatchesNoStepRefusal } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { cliPorts } from "../root.js";
import { fileSystem } from "../adapters/processes.js";
import { OPTION_LIST } from "../domains/suite.js";
import { PERMITTED_OUTPUT, type TGrants, type TPermittedOutput } from "../domains/permission.js";
import type { TCliPorts } from "../ports.js";
import type { TEvidence } from "@haibun/core/lib/actuality/domains/feature-trace.js";

// Mocks loadAndValidateRunPolicy so a test does not read test-policy.json.
vitest.mock("@haibun/core/run-policy/pipelines/policy-file.js", () => ({ loadAndValidateRunPolicy: vitest.fn() }));

const s = (s: string) => s.split(" ");

/** The CLI's ports in a process that holds its run's permissions, so a test runs the command line in this process. */
const heldPorts = () => ({ ...cliPorts(), permission: { ...cliPorts().permission, held: () => true } });

describe("envExample", () => {
	it("states each variable that sets an option of the config, commented, with what it holds above it and without a value", async () => {
		const loaded = () => Promise.resolve([TestStepsWithOptions]);
		const written = await lib.envExample({ ...getDefaultOptions(), steppers: [] }, loaded);
		expect(written).toContain(`# option exists\n# ${HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS}=\n`);
		expect(written).toContain("# HAIBUN_STAY=");
		const uncommented = written.split("\n").filter((line) => line !== "" && !line.startsWith("#"));
		expect(uncommented, "every line is a comment").toEqual([]);
	});
	it("lists the base options by category, each finer option under the base option it reads, and leaves out an internal option", async () => {
		class Finer extends AStepper {
			description = "A stepper whose options read a base option, state a category alone, and are internal.";
			options = {
				NAMED: { base: baseRead("STAY", (stay) => stay), desc: "what a run names", parse: stringOrError },
				ALONE: { base: OPTION_CATEGORY.run, desc: "what no base option states", parse: stringOrError },
				PASSED: { base: OPTION_CATEGORY.run, desc: "what a supervisor passes", internal: true, parse: stringOrError },
			};
			steps = declareSteps({});
		}
		const written = await lib.envExample({ ...getDefaultOptions(), steppers: [] }, () => Promise.resolve([Finer]));
		const [named, alone, passed] = ["NAMED", "ALONE", "PASSED"].map((name) => getStepperOptionName(Finer, name));
		const stay = `${BASE_PREFIX}STAY`;
		expect(written).toContain(`# ${stay}=\n\n# what a run names\n# ${lib.readsBaseNotice(stay)}\n# ${named}=\n`);
		expect(written.indexOf(`# --- ${OPTION_CATEGORY.hosts}: ${CATEGORY_STATES.hosts} ---`)).toBeLessThan(
			written.indexOf(`# --- ${OPTION_CATEGORY.run}: ${CATEGORY_STATES.run} ---`),
		);
		expect(written.indexOf(`# ${alone}=`)).toBeGreaterThan(written.indexOf(`# ${named}=`));
		expect(written).not.toContain(passed);
	});
});

describe("usageStatus", () => {
	it("exits with success code 0", async () => {
		await expect(lib.usageStatus({ ...getDefaultOptions(), steppers: [] }, cliPorts().steppers)).resolves.toBe(0);
	});
	it("exits with error code 1", async () => {
		await expect(lib.usageStatus({ ...getDefaultOptions(), steppers: [] }, cliPorts().steppers, "Test Error Message")).resolves.toBe(1);
	});
});

describe("options", () => {
	it("stepper options", async () => {
		const feature = { path: "/features/test.feature", content: `have a stepper option` };
		const protoConfig = { moduleOptions: { [HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS]: "true" }, options: TEST_BASE_OPTIONS };
		const result = await passWithDefaults([feature], [TestStepsWithOptions, LogicStepper], protoConfig);
		expect(result.ok).toBe(true);
		expect(result.featureResults.length).toBe(1);
		expect(itemAt(itemAt(result.featureResults, 0).stepResults, 0).products?.summary).toEqual("options");
	});
});

/** A config that doesn't set an option. */
const NO_CONFIG: TSpecl = { steppers: [] };

describe("processEnv", () => {
	it("takes module options from a base's config, and an environment variable replaces the config's value", () => {
		const specl = SpeclSchema.parse({ steppers: [], moduleOptions: { [HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS]: "from the config", [OTHER_OPTION]: "kept" } });
		const { moduleOptions } = processBaseEnvToOptionsAndErrors({ [HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS]: "from the environment" }, specl);
		expect(moduleOptions).toEqual({ [HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS]: "from the environment", [OTHER_OPTION]: "kept" });
		expect(() => SpeclSchema.parse({ steppers: [], moduleOptions: { EXISTS: "unnamed" } }), "and refuses a module option whose name lacks the module option prefix").toThrow(
			MODULE_OPTION_NAME_SHAPE,
		);
	});
	it("assigns boolean true", () => {
		const protoOptions = processBaseEnvToOptionsAndErrors({ [`HAIBUN_${CONTINUE_AFTER_ERROR}`]: "true" }, NO_CONFIG);
		expect(protoOptions.options[CONTINUE_AFTER_ERROR]).toBeDefined();
		expect(protoOptions.options[CONTINUE_AFTER_ERROR]).toBe(true);
	});
	it("assigns boolean false", () => {
		expect(processBaseEnvToOptionsAndErrors({ [`HAIBUN_${CONTINUE_AFTER_ERROR}`]: "false" }, NO_CONFIG).options[CONTINUE_AFTER_ERROR]).toBe(false);
	});
	it("errors for non-boolean value ", () => {
		expect(() => processBaseEnvToOptionsAndErrors({ HAIBUN_TRACE: "wtw" }, NO_CONFIG)).toThrow();
	});
	it("runs once when HAIBUN_ONCE or --once is set, so a script can set HAIBUN_ONCE for every run it chains", () => {
		const { options } = processBaseEnvToOptionsAndErrors({ HAIBUN_ONCE: "true" }, NO_CONFIG);
		expect(command.runsOnce({ once: false }, options), "the environment alone").toBe(true);
		expect(command.runsOnce({ once: true }, processBaseEnvToOptionsAndErrors({}, NO_CONFIG).options), "the command line alone").toBe(true);
		expect(command.runsOnce({ once: false }, processBaseEnvToOptionsAndErrors({}, NO_CONFIG).options), "without either").toBe(false);
		expect(command.runsOnce({ once: false }, processBaseEnvToOptionsAndErrors({ HAIBUN_ONCE: "false" }, NO_CONFIG).options), "the environment set to false").toBe(false);
		expect(() => processBaseEnvToOptionsAndErrors({ HAIBUN_ONCE: "yes" }, NO_CONFIG), "a value other than true or false").toThrow();
	});
	it("doesn't let a recorded pass skip a run that stays to serve, statements or a run whose dependencies can't be read", () => {
		const options = (env: Record<string, string>) => processBaseEnvToOptionsAndErrors(env, NO_CONFIG).options;
		const features = { statements: [] };
		expect(command.runsRegardless(features, options({}), true), "a run of features against its dependencies").toBeUndefined();
		expect(command.runsRegardless(features, options({ [`HAIBUN_${STAY}`]: STAY_FAILURE }), true), "a run that stays only after a failure").toBeUndefined();
		expect(command.runsRegardless(features, options({ [`HAIBUN_${STAY}`]: STAY_ALWAYS }), true), "a launched instance or a service").toBe(command.STAYING_RUN_NOT_RECORDED);
		expect(command.runsRegardless(features, options({}), false)).toBe(command.UNTRACKED_DIRECTORY_NOT_RECORDED);
		expect(command.runsRegardless({ statements: ["a line"] }, options({}), false)).toBe(command.STATEMENTS_NOT_RECORDED);
	});
	it("assigns int", () => {
		const { options } = processBaseEnvToOptionsAndErrors({ [`HAIBUN_${STEP_DELAY}`]: "1" }, NO_CONFIG);
		expect(options[STEP_DELAY]).toBe(1);
	});
	it("errors for string passed as int", () => {
		expect(() => processBaseEnvToOptionsAndErrors({ [`HAIBUN_${STEP_DELAY}`]: "x.2" }, NO_CONFIG)).toThrow();
	});
	it("errors for non option", () => {
		expect(() => processBaseEnvToOptionsAndErrors({ HAIBUN_WTW: "x.2" }, NO_CONFIG)).toThrow();
	});
});

const POLICY_BASE = "e2e-tests/policy-test";

describe("collect", () => {
	it("runs the statements as one feature, in the order given", async () => {
		const { features } = await lib.collect(cliPorts(), ["tests"], undefined, ["given one as 1", "given two as 2"]);
		expect(features).toHaveLength(1);
		expect(itemAt(features, 0)).toMatchObject({ content: `given one as 1\ngiven two as 2` });
	});
	it("runs the statements against a base that doesn't exist", async () => {
		const { features, backgrounds } = await lib.collect(cliPorts(), ["/nonexistent-base"], undefined, ["given one as 1"]);
		expect(itemAt(features, 0).content).toBe("given one as 1");
		expect(backgrounds).toEqual([]);
	});
	it("runs the filtered features before the statements, so the statements act on the state the features leave", async () => {
		const { features } = await lib.collect(cliPorts(), [POLICY_BASE], ["health"], ["given one as 1"]);
		expect(features.length).toBeGreaterThan(1);
		expect(features.at(-1)?.content, "the statements run after the features").toBe("given one as 1");
		expect(
			features.slice(0, -1).every((f) => f.path.includes("health")),
			"and only the features the filter selects run before them",
		).toBe(true);
	});
	it("collects only the filtered features when a statement isn't given", async () => {
		const { features } = await lib.collect(cliPorts(), [POLICY_BASE], ["health"], []);
		expect(features.every((f) => f.path.includes("health"))).toBe(true);
	});
});

describe("processArgs", () => {
	it("finds help", () => {
		const { showHelp } = command.processArgs(s("--help"));
		expect(showHelp).toBe(true);
	});
	it("specifies config", () => {
		const { configLoc } = command.processArgs(s("--config boo"));
		expect(configLoc).toBe("boo");
	});
	it("get config as filename", () => {
		const { configLoc } = command.processArgs(s("--config boo/config.json"));
		expect(configLoc).toBe("boo");
	});
	it("gets help and specifies config", () => {
		const { showHelp, configLoc } = command.processArgs(s("--config boo --help"));
		expect(configLoc).toBe("boo");
		expect(showHelp).toBe(true);
	});
	it("takes several statements in the order given", () => {
		const { statements } = command.processArgs(["--statement", "given one as 1", "--statement", "given two as 2"]);
		expect(statements).toEqual(["given one as 1", "given two as 2"]);
	});
	it("takes a statement joined to the option by an equals sign as one argument", () => {
		const { statements } = command.processArgs(["--statement=given one as 1"]);
		expect(statements).toEqual(["given one as 1"]);
	});
	it("refuses a statement option without a value, rather than running an empty feature", () => {
		expect(() => command.processArgs(["--statement"])).toThrow(command.optionNeedsStatementRefusal(command.OPTION_STATEMENT));
	});
	it("gets parameters", () => {
		expect(
			command.processArgs([command.OPTION_ONCE, command.OPTIONS_END, "foo", "--statement=given one as 1"]),
			"a word after the end of the options isn't read as one",
		).toMatchObject({ once: true, statements: [], params: ["foo", "--statement=given one as 1"] });
		const { params } = command.processArgs(s("foo bar"));
		expect(params).toEqual(["foo", "bar"]);
	});
	it("takes --once as an option rather than a base", () => {
		const { once, params } = command.processArgs(s("--once tests"));
		expect(once).toBe(true);
		expect(params).toEqual(["tests"]);
	});
	it("gets args and parameters", () => {
		const { showHelp, configLoc, params } = command.processArgs(s("--config boo --help foo bar"));
		expect(params).toEqual(["foo", "bar"]);
		expect(configLoc).toBe("boo");
		expect(showHelp).toBe(true);
	});
	it("parses --run-policy with two args", () => {
		const { policyConfig, params } = command.processArgs(s(`${OPTION_RUN_POLICY} prod smoke:r,api:a foo`));
		expect(policyConfig).toBeDefined();
		const config = policyConfig as NonNullable<typeof policyConfig>;
		expect(config.place).toBe("prod");
		expect(config.dirFilters).toEqual([
			{ dir: "smoke", access: "r" },
			{ dir: "api", access: "a" },
		]);
		expect(params).toEqual(["foo"]);
	});
	it(`returns undefined policyConfig when ${OPTION_RUN_POLICY} not specified`, () => {
		const { policyConfig } = command.processArgs(s("foo"));
		expect(policyConfig).toBeUndefined();
	});
	it("parses --dry-run flag", () => {
		const { dryRun, policyConfig } = command.processArgs(s(`${OPTION_DRY_RUN} ${OPTION_RUN_POLICY} prod smoke:r foo`));
		expect(dryRun).toBe(true);
		expect(policyConfig).toBeDefined();
	});
	it("parses --list as a rehearsal given --once", () => {
		expect(command.processArgs(s(OPTION_LIST))).toMatchObject({ list: true, dryRun: true, once: true });
		expect(command.processArgs(s("foo"))).toMatchObject({ list: false, once: false });
	});
	it("returns dryRun false by default", () => {
		const { dryRun } = command.processArgs(s("foo"));
		expect(dryRun).toBe(false);
	});
});

describe("runCli", () => {
	it("runs with --show-steppers", async () => {
		await expect(lib.runCli(s("--config modules/cli/test --show-steppers"), {}, heldPorts())).resolves.toBe(0);
	});
	it("applies its config's env to this process's own environment, and leaves the shell's environment as it was given, which a subprocess receives", async () => {
		const dir = testTempDir("config-env");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ env: { HAIBUN_TEST_CONFIG_STATED: "from the config" }, steppers: ["variables-stepper"] }));
		const shell: NodeJS.ProcessEnv = {};
		await expect(lib.runCli(s(`--config ${dir} --show-steppers`), shell, heldPorts())).resolves.toBe(0);
		expect(shell, "the shell's environment").toEqual({});
		expect(process.env.HAIBUN_TEST_CONFIG_STATED, "this process's environment").toBeUndefined();
	});
	it("fails without a config", async () => {
		await expect(lib.runCli(s("--config nowhere/noway"), {}, heldPorts())).resolves.toBe(1);
	});
	it("exits where a phase before its features fails, even where HAIBUN_STAY states always, since its features didn't start", async () => {
		const unresolved = ["--config", "modules/cli/test", "modules/cli/test/tests", "--statement", "no step states this line"];
		await expect(lib.runCli(unresolved, { [`HAIBUN_${STAY}`]: STAY_ALWAYS }, heldPorts())).resolves.toBe(1);
	});
	it("doesn't start the permitted process where its launcher's read of an option fails, and reports the option", async () => {
		const run = vitest.fn();
		const launcher = { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run } };
		const error = vitest.spyOn(console, "error").mockImplementation(() => undefined);
		await expect(lib.runCli(s("--config modules/cli/test modules/cli/test/tests"), { HAIBUN_NOT_AN_OPTION: "1" }, launcher)).resolves.toBe(1);
		expect(run).not.toHaveBeenCalled();
		expect(error.mock.calls.flat().join("\n")).toContain(notAnOptionRefusal("NOT_AN_OPTION"));
		error.mockRestore();
	});
	it("runs a basic test", async () => {
		await expect(lib.runCli(s("--config modules/cli/test modules/cli/test/tests"), {}, heldPorts())).resolves.toBe(0);
	});
	it("runs a kireji test with backgrounds and features", async () => {
		await expect(lib.runCli(s("--config modules/cli/test/kireji modules/cli/test/kireji"), {}, heldPorts())).resolves.toBe(0);
	});

	it("writes a supervised run's events to its supervisor and none to the console, and another run's to the console", async () => {
		const sinks = { supervisorSink: { write: vitest.fn() }, events: { write: vitest.fn() } };
		const run = async (given: NodeJS.ProcessEnv) => {
			for (const { write } of Object.values(sinks)) write.mockClear();
			await expect(lib.runCli(s("--config modules/cli/test modules/cli/test/tests"), given, { ...heldPorts(), ...sinks })).resolves.toBe(0);
			return Object.values(sinks).map(({ write }) => write.mock.calls.some(([text]) => JSON.parse(text).type === EVENT_TYPE.actuality));
		};
		expect(await run({ [EVENTS_CHANNEL]: "true" })).toEqual([true, false]);
		expect(sinks.events.write).not.toHaveBeenCalled();
		expect(await run({})).toEqual([false, true]);
	});

	it("names what the actuality captures by the key its supervisor gives", async () => {
		const [key, keys] = ["1700000000000", new Set<string>()];
		class KeepsKey extends AStepper {
			description = "Keeps the key of the world it is set in.";
			steps = declareSteps({});
			setWorld(world: TWorld, steppers: AStepper[]) {
				keys.add(world.tag.key);
				return super.setWorld(world, steppers);
			}
		}
		const ports: TCliPorts = { ...heldPorts(), steppers: async (names) => [...(await cliPorts().steppers(names)), KeepsKey] };
		await expect(lib.runCli(s("--config modules/cli/test modules/cli/test/tests"), { [KEY_ENV]: key }, ports)).resolves.toBe(0);
		expect([...keys]).toEqual([key]);
	});

	it("runs a kireji test with outcomes", async () => {
		await expect(lib.runCli(s("--config modules/cli/test/kireji-outcomes modules/cli/test/kireji-outcomes"), {}, heldPorts())).resolves.toBe(0);
	});
});

describe("RunConfig.policy", () => {
	it("injects appParameters into protoOptions.options.envVariables", () => {
		const protoOptions = { options: { envVariables: {} }, moduleOptions: {} } as TProtoOptions;
		const specl = { steppers: [], runPolicy: "test-policy.json", appParameters: { prod: { API_KEY: "secret-123", TIMEOUT: "5000" } } } as TSpecl;
		const policyConfig = { place: "prod", dirFilters: [] } as TRunPolicyConfig;

		new command.RunConfig(fileSystem, specl, process.cwd()).policy(policyConfig, protoOptions);

		expect(protoOptions.options.envVariables?.API_KEY).toBe("secret-123");
		expect(protoOptions.options.envVariables?.TIMEOUT).toBe("5000");
	});
});

describe("runBases", () => {
	it("names a base by its path, or by a package's export, which it finds from the directory its features run in", () => {
		expect(command.runBases("tests,@haibun/shu/waypoints/", fileSystem, process.cwd())).toEqual(["tests", join(process.cwd(), "node_modules/@haibun/shu/waypoints")]);
	});
});

describe("ConfigReader.ofBases with extends", () => {
	const BASE = {
		steppers: ["variables-stepper", "haibun-stepper"],
		options: { LOG_LEVEL: "debug" },
		moduleOptions: { [OTHER_OPTION]: "base" },
		dotenv: true,
		dependsOn: ["shared"],
	};
	/** A directory holding the base config in its parent folder and the given config beside its own folder. */
	const group = (own: Record<string, unknown>): string => {
		const root = testTempDir("extends-");
		mkdirSync(join(root, "shared"));
		mkdirSync(join(root, "group"));
		writeFileSync(join(root, "base.json"), JSON.stringify(BASE));
		writeFileSync(join(root, "group", "config.json"), JSON.stringify(own));
		return join(root, "group");
	};

	it("adds the config's steppers after the base's, and lets the config's keys replace the base's", () => {
		const specl = new ConfigReader(fileSystem).ofBases([
			group({ extends: "../base.json", steppers: ["logic-stepper"], options: { LOG_LEVEL: "info" }, moduleOptions: { [`${OTHER_OPTION}2`]: "own" } }),
		]);
		expect(specl.steppers).toEqual(["variables-stepper", "haibun-stepper", "logic-stepper"]);
		expect(specl.options).toEqual({ LOG_LEVEL: "info" });
		expect(specl.moduleOptions).toEqual({ [OTHER_OPTION]: "base", [`${OTHER_OPTION}2`]: "own" });
		expect(specl).not.toHaveProperty("extends");
	});

	it("takes the base's bases, filter and clears, and a config's own replace them", () => {
		const root = testTempDir("extends-run-");
		writeFileSync(join(root, "base.json"), JSON.stringify({ ...BASE, bases: [".", "@haibun/shu/waypoints"], filter: ["a-"], clears: ["capture/profile"] }));
		writeFileSync(join(root, "refined.json"), JSON.stringify({ extends: "./base.json", steppers: [], filter: ["b-"], clears: [] }));
		expect(new ConfigReader(fileSystem).ofBases([join(root, "refined.json")])).toMatchObject({ bases: [".", "@haibun/shu/waypoints"], filter: ["b-"], clears: [] });
	});

	it("reads a base's dependsOn path from the config that extends it", () => {
		expect(new ConfigReader(fileSystem).ofBases([group({ extends: "../base.json", steppers: [] })]).dependsOn).toEqual(["../shared"]);
	});

	it("reads the .env file of a run's directory only where the config or its base states dotenv", () => {
		expect(readsDotenv(new ConfigReader(fileSystem).ofBases([group({ extends: "../base.json", steppers: [] })]))).toBe(true);
		expect(readsDotenv(new ConfigReader(fileSystem).ofBases([group({ extends: "../base.json", steppers: [], dotenv: false })]))).toBe(false);
		expect(readsDotenv(NO_CONFIG)).toBe(false);
	});

	it("refuses a stepper the base lists", () => {
		const dir = group({ extends: "../base.json", steppers: ["haibun-stepper"] });
		expect(() => new ConfigReader(fileSystem).ofBases([dir])).toThrow(repeatedStepperRefusal(`${dir}/config.json`, ["haibun-stepper"], path.resolve(dir, "..", "base.json")));
	});

	it("extends a config named by its package's export, which it finds from its own directory", () => {
		const dir = group({ extends: "@haibun/cli/config.base.json", steppers: ["wayfare-stepper"] });
		mkdirSync(join(dir, "node_modules", "@haibun"), { recursive: true });
		symlinkSync(join(import.meta.dirname, "..", ".."), join(dir, "node_modules", "@haibun", "cli"));
		expect(new ConfigReader(fileSystem).ofBases([dir]).steppers).toEqual([
			"variables-stepper",
			"resources-stepper",
			"@haibun/logic/logic-stepper",
			"haibun-stepper",
			"wayfare-stepper",
		]);
	});

	it("refuses a config that extends itself", () => {
		const dir = group({ extends: "config.json", steppers: [] });
		const config = path.resolve(dir, "config.json");
		expect(() => new ConfigReader(fileSystem).ofBases([dir])).toThrow(extendsItselfRefusal(config, [config, config]));
	});
});

describe("a direct run of a config", () => {
	/** A config's directory, with features a-one and b-two and a profile its features would keep. */
	const aConfig = (config: Record<string, unknown>): string => {
		const dir = testTempDir("direct-");
		mkdirSync(join(dir, "features"));
		mkdirSync(join(dir, "capture", "profile"), { recursive: true });
		for (const name of ["a-one", "b-two"]) writeFileSync(join(dir, "features", `${name}.feature`), `Feature: ${name}\n`);
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], ...config }));
		return dir;
	};
	const ports = { ...heldPorts(), eventLoop: () => ({ summary: () => ({ maxMs: 0, p99Ms: 0, blocked: 0 }), stop: () => undefined }) };
	/** Runs the command line from `at`, as the process that holds a run's permissions starts in its config's directory, which ends with
	 *  `code`, and returns what it printed. */
	const ran = async (args: string[], code: number, at: string): Promise<{ printed: string }> => {
		const from = process.cwd();
		process.chdir(at);
		const printed: string[] = [];
		const info = vitest.spyOn(console, "info").mockImplementation((...line: unknown[]) => void printed.push(line.join(" ")));
		const error = vitest.spyOn(console, "error").mockImplementation((...line: unknown[]) => void printed.push(line.join(" ")));
		try {
			await expect(lib.runCli(args, {}, ports)).resolves.toBe(code);
			return { printed: printed.join("\n") };
		} finally {
			process.chdir(from);
			info.mockRestore();
			error.mockRestore();
		}
	};

	it("runs from the config's directory with the config's filter, and a rehearsal leaves what the config clears", async () => {
		const dir = aConfig({ filter: ["b-"], clears: ["capture/profile"] });
		const { printed } = await ran([dir, OPTION_DRY_RUN], 0, dir);
		expect(printed).toContain("b-two.feature");
		expect(printed).not.toContain("a-one.feature");
		expect(existsSync(join(dir, "capture", "profile"))).toBe(true);
	});

	it("leaves what the config clears for a rehearsal given --once and for --list", async () => {
		const dir = aConfig({ clears: ["capture/profile"] });
		await ran([dir, OPTION_DRY_RUN, command.OPTION_ONCE], 0, dir);
		await ran([dir, OPTION_LIST], 0, dir);
		expect(existsSync(join(dir, "capture", "profile"))).toBe(true);
	});

	it("runs the filter a command gives in place of the config's, and names a config by its file", async () => {
		const dir = aConfig({ filter: ["b-"] });
		const { printed } = await ran([join(dir, "config.json"), "a-", OPTION_DRY_RUN], 0, dir);
		expect(printed).toContain("a-one.feature");
		expect(printed).not.toContain("b-two.feature");
	});

	it("refuses a path a config clears outside its directory", async () => {
		const clearing = aConfig({ clears: ["../elsewhere"] });
		expect((await ran([clearing, OPTION_DRY_RUN], 1, clearing)).printed).toContain(lib.clearsOutsideRefusal("../elsewhere", clearing));
	});

	it("lists a config's features with --list as a rehearsal given --once does, and runs none", async () => {
		const dir = aConfig({ filter: ["b-"] });
		const { printed } = await ran([dir, OPTION_LIST], 0, dir);
		expect(printed).toContain("b-two.feature");
		expect(printed).not.toContain("a-one.feature");
		expect(printed, "a rehearsal lists its plan").toContain("Dry-run");
	});

	it("refuses a run that holds its permissions and starts outside its config's directory, since a run keeps its process's directory", async () => {
		const dir = aConfig({});
		expect((await ran([dir, OPTION_DRY_RUN], 1, process.cwd())).printed).toContain(lib.startFromOwnDirRefusal(dir));
	});
});

describe("the dependencies a launcher reads for the process it starts", () => {
	const VERIFIED = {
		file: "/actualities.json",
		machine: "m",
		conditions: "c",
		filter: "",
		digest: { ".": "d1" },
		bases: ".",
		sources: {},
		external: {},
		inputs: [],
		served: {},
		store: RECORDS_STORE_FILE,
	};
	const CURRENT: TEvidence = {
		listed: [],
		traces: [],
		present: { sources: {}, fingerprints: {} },
		outcome: RECORDED_STATUS.completed,
		untested: false,
		age: 0,
		external: { recorded: {}, present: {} },
	};
	const STALE = { ...CURRENT, listed: ["/features/a.feature"] };

	/** Launches a config named directly with `args`, from ports whose actualities read `evidence` and whose dependencies read `digests` in
	 *  turn, over a store that holds a passed run of the verification, and returns its status with the environments of the processes started,
	 *  and whether the store still holds that run as evidence. */
	async function launch(args: string[], evidence: TEvidence, digests: string[], given: NodeJS.ProcessEnv = {}) {
		const dir = testTempDir("launched-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		const verified = { ...VERIFIED, store: join(dir, RECORDS_STORE_FILE) };
		await recordRun(verified, join(dir, "config.json"), STATUS.completed, [{ path: "/features/a.feature", status: STATUS.completed }]);
		const started: NodeJS.ProcessEnv[] = [];
		const reads = [...digests];
		const ports = {
			...cliPorts(),
			actualities: {
				...cliPorts().actualities,
				verificationOf: () => Promise.resolve({ ...verified, digest: { ".": reads.shift() ?? "unread" } }),
				evidenceAgainst: () => evidence,
				lastResultsAgainst: () => [],
				handOver: () => "/scratch/handed.json",
				handedOver: () => verified,
			},
			permission: {
				...cliPorts().permission,
				held: () => false,
				run: (_args: readonly string[], _grants: TGrants, _cwd: string, env: NodeJS.ProcessEnv) => {
					if (env[command.GRANTS_REPORT] === undefined) started.push(env);
					return Promise.resolve(0);
				},
				reportedGrants: () => ({ grants: [] }),
			},
		};
		const status = await lib.runCli([path.relative(process.cwd(), dir), ...args], given, ports);
		return { status, started, kept: (await recordedIn(verified)) !== undefined, unread: reads };
	}

	it("hands its process the verification it read, so that process reads its dependencies without git", async () => {
		const { status, started, kept } = await launch([], STALE, ["d1", "d1"]);
		expect(status).toBe(0);
		expect(started.map((env) => env[command.VERIFICATION_HANDOFF])).toEqual(["/scratch/handed.json"]);
		expect(kept, "a run whose dependencies held keeps its record").toBe(true);
	});

	it("takes the verification a supervisor handed it in place of reading the dependencies, and hands it on", async () => {
		const handed = { [command.VERIFICATION_HANDOFF]: "/scratch/supervised.json" };
		const { status, started, unread } = await launch([], STALE, ["d1", "d1"], handed);
		expect(status).toBe(0);
		expect(unread, "the dependencies are read once, for the check after the process ends").toEqual(["d1"]);
		expect(started.map((env) => env[command.VERIFICATION_HANDOFF])).toEqual(["/scratch/handed.json"]);
		const rehearsed = await launch([OPTION_DRY_RUN, "--once"], STALE, ["d1", "d1"], handed);
		expect(rehearsed.unread, "a rehearsal reads nothing").toEqual(["d1", "d1"]);
	});

	it("starts its process given --once only where a feature runs again", async () => {
		const { status, started } = await launch(["--once"], CURRENT, ["d1"]);
		expect(status).toBe(0);
		expect(started, "each feature current").toEqual([]);
		expect((await launch(["--once"], STALE, ["d1", "d1"])).started, "a feature runs again").toHaveLength(1);
	});

	it("clears the digests of its process's actuality where a dependency changed while that process ran", async () => {
		expect((await launch([], STALE, ["d1", "d2"])).kept).toBe(false);
	});

	it("hands a rehearsal given --once the verification it plans against, and keeps every record after it ends", async () => {
		const { status, started, kept } = await launch([OPTION_DRY_RUN, "--once"], STALE, ["d1", "d2"]);
		expect(status).toBe(0);
		expect(started.map((env) => env[command.VERIFICATION_HANDOFF])).toEqual(["/scratch/handed.json"]);
		expect(kept, "a rehearsal records nothing, though a dependency changed").toBe(true);
	});

	it("loads the steppers its config names once, for whether the config serves, and never to find the directories they keep", async () => {
		const dir = testTempDir("handed-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		mkdirSync(join(dir, "features"));
		writeFileSync(join(dir, "features/a.feature"), "a feature\n");
		const loaded: unknown[] = [];
		const ports = {
			...heldPorts(),
			steppers: (entries: Parameters<TCliPorts["steppers"]>[0]) => {
				loaded.push(entries);
				return Promise.resolve([]);
			},
			actualities: { ...cliPorts().actualities, handedOver: () => VERIFIED },
		};
		const previous = process.cwd();
		process.chdir(dir);
		try {
			await expect(lib.runCli([".", OPTION_DRY_RUN], {}, ports)).resolves.toBe(0);
			expect(loaded, "one read, of the entries the config names, for whether the config serves").toEqual([[]]);
			await expect(lib.runCli([".", OPTION_DRY_RUN], { [command.VERIFICATION_HANDOFF]: "/scratch/handed.json" }, ports)).resolves.toBe(0);
			expect(loaded.slice(1), "a handoff changes nothing about the port question").toEqual([[]]);
		} finally {
			process.chdir(previous);
		}
	});

	it("takes the handoff out of the shell environment its process's own children inherit", async () => {
		const dir = testTempDir("handed-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		mkdirSync(join(dir, "features"));
		writeFileSync(join(dir, "features/a.feature"), "a feature\n");
		const ports = { ...heldPorts(), actualities: { ...cliPorts().actualities, handedOver: () => VERIFIED } };
		const previous = process.cwd();
		process.chdir(dir);
		try {
			await expect(lib.runCli([".", OPTION_DRY_RUN], { [command.VERIFICATION_HANDOFF]: "/scratch/handed.json" }, ports)).resolves.toBe(0);
		} finally {
			process.chdir(previous);
		}
		expect(shellEnvironment()[command.VERIFICATION_HANDOFF]).toBeUndefined();
	});
});

describe("a config informed by another, which leaves what it reads in a directory its steppers keep", () => {
	const PROFILE = "capture/profile";
	const WRITER_LEFT = { [PROFILE]: "left by the writer" };
	/** The verification of a config, which reads the profile as `read` states, and the evidence its record holds of its features. */
	const verification = (configPath: string, read: string) => ({
		file: `${configPath}.actualities.json`,
		machine: "m",
		conditions: "c",
		filter: "",
		digest: { ".": "d1" },
		bases: ".",
		sources: {},
		external: { [PROFILE]: read },
		inputs: [PROFILE],
		served: {},
		store: join(testTempDir("records-"), "capture", "records.sqlite"),
	});
	const STALE: TEvidence = {
		listed: ["/features/a.feature"],
		traces: [],
		present: { sources: {}, fingerprints: {} },
		outcome: RECORDED_STATUS.completed,
		untested: false,
		age: 0,
		external: { recorded: {}, present: {} },
	};
	const CURRENT = { ...STALE, listed: [] };

	/** Launches the reader, which names the writer, with the profile as `read` states and the writer's record leaving `left`, and returns
	 *  the directory of each process started, in order. */
	async function launchReader(read: string, left: Record<string, string>, evidence: TEvidence, given: NodeJS.ProcessEnv = {}, outputs: TPermittedOutput[] = [], supervised = read) {
		const root = testTempDir("informed-");
		for (const name of ["writer", "reader"]) mkdirSync(join(root, name));
		writeFileSync(join(root, "writer", "config.json"), JSON.stringify({ steppers: [], clears: [PROFILE] }));
		writeFileSync(join(root, "reader", "config.json"), JSON.stringify({ steppers: [], informedBy: ["../writer/config.json"] }));
		const started: string[] = [];
		const planned: Record<string, string>[] = [];
		const ports = {
			...cliPorts(),
			actualities: {
				...cliPorts().actualities,
				verificationOf: (input: { configPath: string }) => Promise.resolve(verification(input.configPath, input.configPath.includes("writer") ? "left by the writer" : read)),
				handedOver: () => verification(join(root, "reader", "config.json"), supervised),
				evidenceAgainst: () => evidence,
				externalLeftAgainst: () => left,
				lastResultsAgainst: () => [],
				handOver: ({ external }: { external: Record<string, string> }) => (planned.push(external), "/scratch/handed.json"),
			},
			permission: {
				...cliPorts().permission,
				held: () => false,
				run: (_args: readonly string[], _grants: TGrants, cwd: string, env: NodeJS.ProcessEnv, output: TPermittedOutput) => {
					outputs.push(output);
					if (env[command.GRANTS_REPORT] === undefined) started.push(path.basename(cwd));
					return Promise.resolve(0);
				},
				reportedGrants: () => ({ grants: [] }),
			},
		};
		const status = await lib.runCli([join(root, "reader", "config.json"), "--once"], given, ports);
		return { status, started, planned: planned.at(-1)?.[PROFILE] };
	}

	it("runs the writer first where the reader must run and the profile isn't as the writer left it, and then the reader", async () => {
		expect(await launchReader("left by the reader", WRITER_LEFT, STALE)).toMatchObject({ status: 0, started: ["writer", "reader"] });
	});

	it("plans the reader against the profile as the writer left it, where its supervisor read the profile before the writer ran", async () => {
		const handed = { [command.VERIFICATION_HANDOFF]: "/scratch/supervised.json" };
		const ran = await launchReader("left by the writer just now", WRITER_LEFT, STALE, handed, [], "left by the reader");
		expect(ran).toEqual({ status: 0, started: ["writer", "reader"], planned: "left by the writer just now" });
		const alone = await launchReader("read again", WRITER_LEFT, STALE, handed, [], "left by the writer");
		expect(alone, "where no config it names runs, its supervisor's read").toEqual({ status: 0, started: ["reader"], planned: "left by the writer" });
	});

	it("gives a supervisor's descriptor to the process of the features the supervisor started, and to no process of the writer that runs before them", async () => {
		const outputs: TPermittedOutput[] = [];
		await launchReader("left by the reader", WRITER_LEFT, STALE, { [EVENTS_CHANNEL]: "true" }, outputs);
		expect(outputs).toEqual([PERMITTED_OUTPUT.all, PERMITTED_OUTPUT.supervised]);
	});

	it("runs the reader alone where the profile is as the writer left it", async () => {
		expect(await launchReader("left by the writer", WRITER_LEFT, STALE)).toMatchObject({ status: 0, started: ["reader"] });
	});

	it("runs neither where the reader holds as it was, whatever the writer left", async () => {
		expect(await launchReader("left by the reader", {}, CURRENT)).toMatchObject({ status: 0, started: [] });
	});

	it("runs the writer where its record states no directory, as a writer that never ran", async () => {
		expect((await launchReader("left by the writer", {}, STALE)).started).toEqual(["writer", "reader"]);
	});
});

describe("a run's permissions", () => {
	it("starts the command line under its config's grants where this process doesn't hold them, and returns its status", async () => {
		const started: { args: readonly string[]; grants: TGrants; cwd: string }[] = [];
		const ports = {
			...cliPorts(),
			permission: {
				...cliPorts().permission,
				held: () => false,
				stated: () => [],
				codeRoots: () => ["/code"],
				scratch: () => ["/scratch"],
				run: (args: readonly string[], grants: TGrants, cwd: string) => {
					started.push({ args, grants, cwd });
					return Promise.resolve(3);
				},
			},
		};
		await expect(lib.runCli(s("--config modules/cli/test --show-steppers"), {}, ports)).resolves.toBe(3);
		const [run] = started;
		expect(run?.args).toEqual(s("--config modules/cli/test --show-steppers"));
		expect(run?.cwd, "a command without --cwd starts in the working directory").toBe(process.cwd());
		expect(run?.grants, "a listing of steppers runs no feature, so it starts no process and loads no addon").toMatchObject({ childProcess: false, worker: false, addons: false });
		expect(run?.grants.read).toEqual(expect.arrayContaining(["/code", "/scratch", process.cwd()]));
		expect(run?.grants.write).toEqual(expect.arrayContaining(["/scratch", process.cwd()]));
		expect(run?.grants.write).not.toContain("/code");
	});

	it("holds the hosts its config names before it starts the permitted process, so the process that starts it reaches no other host", async () => {
		const dir = testTempDir("reads-hosts-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], readsHosts: ["peer.example"] }));
		const did: string[] = [];
		const permission = {
			...cliPorts().permission,
			held: () => false,
			holdReadsHosts: (hosts: readonly string[]) => void did.push(`holds ${hosts.join()}`),
			run: () => (did.push("starts"), Promise.resolve(0)),
		};
		await expect(lib.runCli(["--config", dir, "--show-steppers"], {}, { ...cliPorts(), permission })).resolves.toBe(0);
		expect(did).toEqual(["holds peer.example", "starts"]);
		did.length = 0;
		await lib.runCli(["--config", dir, "--show-steppers"], { HAIBUN_READS_HOSTS: "192.0.2.7:993, peer.example" }, { ...cliPorts(), permission });
		expect(did, "the environment states a host beside those the config names").toEqual(["holds peer.example,192.0.2.7:993", "starts"]);
		did.length = 0;
		await expect(lib.runCli(["--config", dir, "--show-steppers"], { HAIBUN_READS_HOSTS: "http://192.0.2.7" }, { ...cliPorts(), permission })).resolves.toBe(1);
		expect(did, "an entry that isn't a host starts nothing").toEqual([]);
	});

	it("reads the hosts its .env file states where the config reads one", async () => {
		const dir = testTempDir("reads-hosts-dotenv-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], dotenv: true }));
		writeFileSync(join(dir, ".env"), "HAIBUN_READS_HOSTS=192.0.2.7\n");
		const run = vitest.fn((_args: readonly string[], _grants: TGrants) => Promise.resolve(0));
		const held: string[] = [];
		const permission = { ...cliPorts().permission, held: () => false, holdReadsHosts: (hosts: readonly string[]) => void held.push(...hosts), run };
		await expect(lib.runCli([join(dir, "config.json"), "--show-steppers"], {}, { ...cliPorts(), permission })).resolves.toBe(0);
		expect(held).toEqual(["192.0.2.7"]);
		expect(run).toHaveBeenCalledOnce();
	});

	it("leaves the hosts of one deployment out of what a run records, whether the shell or the .env file states them", () => {
		const dir = testTempDir("reads-hosts-recorded-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], dotenv: true }));
		writeFileSync(join(dir, ".env"), "HAIBUN_READS_HOSTS=192.0.2.7\n");
		const { config } = command.runCommandOf([join(dir, "config.json")], dir, cliPorts().fs);
		expect(config.environment({}).addresses).toEqual(["192.0.2.7"]);
		expect(config.environment({ HAIBUN_READS_HOSTS: "peer.example" }).addresses, "a shell's statement stands over the file's").toContain("peer.example");
	});

	it("starts a config named directly in the config's directory, naming the config by its absolute path", async () => {
		const started: { args: readonly string[]; cwd: string }[] = [];
		const ports = {
			...cliPorts(),
			permission: {
				...cliPorts().permission,
				held: () => false,
				run: (args: readonly string[], _grants: TGrants, cwd: string) => {
					started.push({ args, cwd });
					return Promise.resolve(0);
				},
			},
		};
		const dir = testTempDir("permitted-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		const named = path.relative(process.cwd(), dir);
		await expect(lib.runCli([named, named, OPTION_DRY_RUN], {}, ports)).resolves.toBe(0);
		expect(started, "a filter that spells the config's name stays a filter").toEqual([{ args: [join(dir, "config.json"), named, OPTION_DRY_RUN], cwd: dir }]);
	});

	it("grants the directories its steps' files are in, as its options or its environment state them, so each is stated once", async () => {
		const dir = join(testTempDir("permitted-"), "group");
		for (const at of ["", "../seeds"]) mkdirSync(join(dir, at));
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], options: { READ_DIRECTORIES: "../seeds", WRITE_DIRECTORIES: "../made" } }));
		const started: TGrants[] = [];
		const run = (_args: readonly string[], grants: TGrants) => (started.push(grants), Promise.resolve(0));
		const ports = { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run } };
		await expect(lib.runCli([dir, OPTION_DRY_RUN], {}, ports)).resolves.toBe(0);
		expect(started[0]?.write).toContain(join(dir, "../made"));
		expect(started[0]?.write).not.toContain(join(dir, "../seeds"));
		expect(started[0]?.read).toEqual(expect.arrayContaining([join(dir, "../made"), join(dir, "../seeds")]));
	});

	it("makes each directory of its own and each its steps may write before it starts, and refuses a start whose steps may read one elsewhere that isn't there", async () => {
		const dir = join(testTempDir("permitted-"), "group");
		mkdirSync(dir);
		const under = async (options: Record<string, string>, ...args: string[]) => {
			writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], options }));
			let started = 0;
			const permission = { ...cliPorts().permission, held: () => false, run: () => (started++, Promise.resolve(0)) };
			const [said, refused] = (["info", "error"] as const).map((to) => vitest.spyOn(console, to).mockImplementation(() => undefined));
			const status = await lib.runCli([dir, ...args], {}, { ...cliPorts(), permission });
			const [notices, errors] = [said, refused].map((spy) => spy?.mock.calls.flat().join("\n"));
			vitest.restoreAllMocks();
			return { status, started: started > 0, notices, errors };
		};
		expect(await under({ WRITE_DIRECTORIES: "../made" }, OPTION_DRY_RUN), "a rehearsal writes nothing").toMatchObject({ status: 0 });
		expect(existsSync(join(dir, "../made"))).toBe(false);
		const made = ["library", "../made/within", "../made"].map((stated) => join(dir, stated));
		const first = await under({ READ_DIRECTORIES: "library,../made/within", WRITE_DIRECTORIES: "../made" });
		expect(first).toMatchObject({ started: true });
		expect(first.notices).toContain(lib.madeDirectoriesNotice(made));
		expect(made.filter((at) => !existsSync(at))).toEqual([]);
		expect((await under({ READ_DIRECTORIES: "library", WRITE_DIRECTORIES: "../made" })).notices, "a directory that is there isn't made again").not.toContain("Made ");
		const absent = await under({ READ_DIRECTORIES: "../seeds" });
		expect(absent).toMatchObject({ status: 1, started: false });
		expect(absent.errors).toContain(lib.absentDirectoryRefusal(join(dir, "../seeds")));
	});

	it("makes the root folder of state its options state, and grants its process the write of it, which its steps aren't granted", async () => {
		const dir = join(testTempDir("permitted-"), "group");
		mkdirSync(dir);
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], options: { STATE_DIRECTORY: "../state" } }));
		const started: TGrants[] = [];
		const run = (_args: readonly string[], grants: TGrants) => (started.push(grants), Promise.resolve(0));
		const said = vitest.spyOn(console, "info").mockImplementation(() => undefined);
		await expect(lib.runCli([dir], {}, { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run, reportedGrants: () => ({ grants: [] }) } })).resolves.toBe(
			0,
		);
		const notices = said.mock.calls.flat();
		vitest.restoreAllMocks();
		expect(existsSync(join(dir, "../state"))).toBe(true);
		expect(notices).toContain(lib.madeDirectoriesNotice([join(dir, "../state")]));
		expect(started[0]?.write).toContain(join(dir, "../state"));
	});

	it("makes each folder of state that an option names outside the config's directory, and grants its process the write of it, and of no path that an option only names", async () => {
		class Keeps extends AStepper {
			description = "keeps attachments and reads accounts";
			options = {
				ATTACHMENTS: { base: stateFolder("attachments"), desc: "a folder of state", parse: stringOrError, keeps: keepsPath },
				ACCOUNTS: { base: OPTION_CATEGORY.state, desc: "a file that a person writes", parse: stringOrError, keeps: keepsPath },
			};
			steps = declareSteps({});
		}
		const dir = join(testTempDir("permitted-"), "group");
		mkdirSync(dir);
		const [attachments, accounts] = ["attachments", "accounts.json"].map((name) => join(dir, "..", name));
		const moduleOptions = { [getStepperOptionName(Keeps, "ATTACHMENTS")]: attachments, [getStepperOptionName(Keeps, "ACCOUNTS")]: accounts };
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: [], moduleOptions }));
		const started: TGrants[] = [];
		const run = (_args: readonly string[], grants: TGrants) => (started.push(grants), Promise.resolve(0));
		const permission = { ...cliPorts().permission, held: () => false, run, reportedGrants: () => ({ grants: [] }) };
		const said = vitest.spyOn(console, "info").mockImplementation(() => undefined);
		const status = await lib.runCli([dir], {}, { ...cliPorts(), steppers: () => Promise.resolve([Keeps]), permission });
		said.mockRestore();
		expect({ status, made: existsSync(String(attachments)) }).toEqual({ status: 0, made: true });
		expect(started.map(({ write }) => [write.includes(String(attachments)), write.includes(String(accounts))])).toEqual(started.map(() => [true, false]));
		expect(started.length).toBeGreaterThan(0);
	});

	it("grants a run the temporary directory TMPDIR states, and no other", () => {
		const scratch = cliPorts().permission.scratch({});
		expect(scratch[0]).toBe(tmpdir());
		expect(scratch.filter((at) => at === "/tmp")).toEqual(tmpdir() === "/tmp" ? ["/tmp"] : []);
	});

	/** Runs the features of a config in `dir` that state `lines`, each a feature, under a launcher whose permitted processes run in this
	 *  process where they report a run's grants, and returns the grants of each process it started: the report's, then its run's. */
	async function launchedGrants(features: Record<string, string>, filter: string[] = []) {
		const dir = testTempDir("granted-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: ["variables-stepper", "haibun-stepper", "@haibun/cli/container-stepper"] }));
		mkdirSync(join(dir, "features"));
		for (const [name, content] of Object.entries(features)) writeFileSync(join(dir, "features", `${name}.feature`), content);
		const started: TGrants[] = [];
		const ports = {
			...cliPorts(),
			permission: {
				...cliPorts().permission,
				held: () => false,
				run: async (args: readonly string[], grants: TGrants, _cwd: string, env: NodeJS.ProcessEnv) => {
					started.push(grants);
					return env[command.GRANTS_REPORT] === undefined ? 0 : await lib.runCli([...args], env, heldPorts());
				},
			},
		};
		await expect(lib.runCli(["--config", dir, dir, ...filter], {}, ports)).resolves.toBe(0);
		return started;
	}
	const UNGRANTED = { childProcess: false, worker: false, addons: false };

	it("doesn't start the features where the process that reads their grants fails, and returns a failed status", async () => {
		const dir = testTempDir("refused-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: ["@haibun/cli/container-stepper"] }));
		mkdirSync(join(dir, "features"));
		writeFileSync(join(dir, "features", "engine.feature"), "container engine responds");
		const started: NodeJS.ProcessEnv[] = [];
		const run = (_args: readonly string[], _grants: TGrants, _cwd: string, env: NodeJS.ProcessEnv) => Promise.resolve(started.push(env) && 1);
		const ports = { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run } };
		await expect(lib.runCli(["--config", dir, dir], {}, ports)).resolves.toBe(1);
		expect(started.length, "only the process that reads the grants started").toBe(1);
		expect(started[0]?.[command.GRANTS_REPORT]).toBeDefined();
	});

	it("states why the process that reads the grants failed, from that process's report", async () => {
		const dir = testTempDir("unread-");
		writeFileSync(join(dir, "config.json"), JSON.stringify({ steppers: ["variables-stepper"] }));
		mkdirSync(join(dir, "features"));
		writeFileSync(join(dir, "features", "unread.feature"), "no step states this line");
		const run = (args: readonly string[], _grants: TGrants, _cwd: string, env: NodeJS.ProcessEnv) => lib.runCli([...args], env, heldPorts());
		const ports = { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run } };
		const refused = vitest.spyOn(console, "error").mockImplementation(() => undefined);
		await expect(lib.runCli(["--config", dir, dir], {}, ports)).resolves.toBe(1);
		const refusal = refused.mock.calls.map(([line]) => String(line)).find((line) => line.includes("weren't started"));
		refused.mockRestore();
		expect(refusal).toContain(`${lib.PERMISSIONS_NEEDED_BY} ${lib.GRANTS_UNREAD}: `);
		expect(refusal).toContain(lineMatchesNoStepRefusal("no step states this line"));
	});

	it("holds no process grant where the features its filter selects state no step that declares one", async () => {
		const [report, run] = await launchedGrants({ plain: 'given x as "1"', engine: "container engine responds" }, ["plain"]);
		expect(report, "the process that reports the grants holds none").toMatchObject(UNGRANTED);
		expect(run, "a run of the plain feature holds none").toMatchObject(UNGRANTED);
	});

	it("holds exactly the grant of the step its features state", async () => {
		const [report, run] = await launchedGrants({ plain: 'given x as "1"', engine: "container engine responds" });
		expect(report).toMatchObject(UNGRANTED);
		expect(run, "the engine's step starts docker, and nothing else is granted").toMatchObject({ ...UNGRANTED, childProcess: true });
	});
});
