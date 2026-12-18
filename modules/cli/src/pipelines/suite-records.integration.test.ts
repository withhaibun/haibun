/**
 * Tests that a suite's supervisor writes the records of each config's run into the store its suite states: the SeqPath records of the
 * run's levels, the config as the EARL test subject, and an EARL assertion of each feature and each waypoint the run reached. A later
 * suite opens the same file, so a reader of the file after the suites end reads the records of each.
 */
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import nodeFS from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import type { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CAUSE, type TCause } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, TEST_SUBJECT_EDGE } from "@haibun/core/lib/domains/earl.js";
import { registerDomains } from "@haibun/core/lib/domains/domains.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { FeatureVariables } from "@haibun/core/lib/actuality/pipelines/feature-variables.js";
import { SqliteQuadLayer } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { passWithDefaults, failWithDefaults, DEF_PROTO_OPTIONS } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { SUITE_STORE } from "@haibun/core/lib/records/domains/suite.js";
import { openedSuiteStore } from "@haibun/core/lib/records/pipelines/suite-store.js";
import { readSuiteRuns } from "@haibun/core/lib/records/pipelines/suite-runs.js";
import { staleRecordsPorts, suiteFiles, suiteRunsPorts, taskStatesPorts } from "@haibun/core/lib/records/root.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { runAsInstance, runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ACTUALITY_ASSERTOR } from "../derivations/run-assertions.js";
import { writeAll } from "@haibun/core/lib/records/pipelines/write-many.js";
import { referencedIds, referenceTo, WRITE_VERB, type TUnitWrite } from "@haibun/core/lib/records/domains/unit.js";
import { EARL_ASSERTION_EDGE, EARL_MODE } from "@haibun/core/lib/domains/earl.js";
import InstanceStepper from "../instance-stepper.js";
import { cliPorts, supervisorPorts } from "../root.js";
import { runCli } from "./run-cli.js";

/** Where the suite of these tests states its records, by the path from its directory, and the most quads the store holds. */
const RECORDS = { store: "capture/suite-records.sqlite", quads: 10_000 };
const FEATURE = "/features/a.feature";
/** The feature's file by its path from the top of the suite's repository, as a run's feature event states it. */
const FEATURE_SOURCE = "tests/features/a.feature";
/** Why the feature of RUN_OF_A_WAYPOINT ran: a source it read changed. */
const CAUSE_OF_FEATURE: TCause = { kind: CAUSE.source, of: "src/a.ts", was: "old", now: "new", age: 1_700_000_000_000 };

/** A line of a run's output that states one event, as a run that writes its events emits it. */
const event = (fields: Record<string, unknown>) => `${JSON.stringify({ kind: "lifecycle", timestamp: 1_700_000_000_000, ...fields })}\n`;
const stepAt = (id: string, line: string, stepperName: string, actionName: string) => ({ id, type: "step", in: line, stepperName, actionName });

/** The events of a run of one feature whose one scenario reaches a waypoint, whose proof is refuted, then holds once its wayfare ran. */
const RUN_OF_A_WAYPOINT = [
	event({ id: "actuality", type: "actuality", stage: "start", status: STATUS.running, in: "." }),
	event({ id: "feat-1", type: "feature", stage: "start", status: STATUS.running, featurePath: FEATURE, featureName: "/features/a" }),
	event({ id: "feat-1.scen-1", type: "scenario", stage: "start", status: STATUS.running, scenarioName: "ensure" }),
	event({ ...stepAt("0.1.1.2", "Runs are counted", WAYFARE_STEPPER, READING.apply), stage: "start", status: STATUS.running }),
	event({ ...stepAt("0.1.1.2.1", 'variable runs is "1"', "VariablesStepper", "is"), stage: "end", status: STATUS.failed, verdict: VERDICT.refuted, error: "runs is 0" }),
	event({ ...stepAt("0.1.1.2.2", "set runs to runs + 1", "VariablesStepper", "set"), stage: "end", status: STATUS.completed, verdict: VERDICT.proved }),
	event({ ...stepAt("0.1.1.2.3", 'variable runs is "1"', "VariablesStepper", "is"), stage: "end", status: STATUS.completed, verdict: VERDICT.proved }),
	event({ ...stepAt("0.1.1.2", "Runs are counted", WAYFARE_STEPPER, READING.apply), stage: "end", status: STATUS.completed, verdict: VERDICT.proved }),
	event({ id: "feat-1.scen-1", type: "scenario", stage: "end", status: STATUS.completed, scenarioName: "ensure" }),
	event({
		id: "feat-1",
		type: "feature",
		stage: "end",
		status: STATUS.completed,
		featurePath: FEATURE,
		featureName: "/features/a",
		featureSourcePath: FEATURE_SOURCE,
		cause: CAUSE_OF_FEATURE,
	}),
	event({ id: "actuality", type: "actuality", stage: "end", status: STATUS.completed }),
].join("");

/** A directory under git that holds a config of one feature, and a suite of that config that states its records' store. */
function aSuite(): { suite: string; config: string; store: string } {
	const dir = testTempDir("haibun-suite-records-");
	execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
	const group = path.join(dir, "tests");
	nodeFS.mkdirSync(path.join(group, "features"), { recursive: true });
	nodeFS.writeFileSync(path.join(group, "config.json"), JSON.stringify({ steppers: [] }));
	nodeFS.writeFileSync(path.join(group, `.${FEATURE}`), "Feature: a\n");
	const suite = path.join(dir, "e2e.json");
	nodeFS.writeFileSync(suite, JSON.stringify({ records: RECORDS, configs: ["tests"] }));
	return { suite, config: path.join(group, "config.json"), store: path.join(dir, RECORDS.store) };
}

/** Runs the suite `suite` through the cli, as `haibun-cli e2e.json` does, with a supervisor whose child of each config writes the events of
 *  RUN_OF_A_WAYPOINT and exits 0. */
async function runTheSuite(suite: string): Promise<number> {
	vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => {
		const [stdout, stderr] = [new PassThrough(), new PassThrough()];
		const child = Object.assign(new EventEmitter(), { stdout, stderr, exitCode: null, signalCode: null }) as unknown as ChildProcess;
		setImmediate(() => {
			stdout.end(RUN_OF_A_WAYPOINT);
			stderr.end();
			child.emit("exit", 0);
			stdout.once("close", () => setImmediate(() => child.emit("close", 0)));
		});
		return child;
	});
	vi.spyOn(supervisorPorts.processes, "print").mockImplementation(() => undefined);
	const printed = vi.spyOn(console, "info").mockImplementation(() => undefined);
	printed.mockClear();
	const ports = { ...cliPorts(), steppers: () => Promise.resolve([InstanceStepper]) };
	const code = await runCli([suite], {}, ports);
	// A supervised suite prints the suite and its config as a heading, and where it passes, the config's process line (the config in brackets, then how it ended) and the count of configs that passed.
	const lines = printed.mock.calls
		.flat()
		.map((line) => String(line).trim())
		.filter((line) => line !== "");
	expect(lines[0], "the suite names the config it runs").toMatch(/e2e\.json: .+\/tests$/);
	if (code === 0) expect(lines.slice(1)).toEqual([expect.stringMatching(/^\[.+\/tests\] .*exit 0/), expect.stringMatching(/e2e\.json: each of 1 configs passed\.$/)]);
	return code;
}

/** Reads the records of each type `labels` names from the store's file, opened read-only once the suites that wrote it ended. */
async function recordsIn(store: string, labels: readonly string[]): Promise<Record<string, Record<string, unknown>[]>> {
	const layer = new SqliteQuadLayer({ path: store, wal: false, readOnly: true, bound: RECORDS.quads });
	const world = getDefaultWorld({});
	registerDomains(world, [earlDomainDefinitions]);
	const read = new FeatureVariables(world, layer).getStore();
	const records = Object.fromEntries(
		await Promise.all(labels.map(async (label) => [label, await readUpTo(read, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS)] as const)),
	);
	layer.close();
	return records;
}

describe("a suite's records", () => {
	afterEach(() => vi.restoreAllMocks());

	it("are in the store its suite states once each suite ends: each run's levels, its config, and how each feature and waypoint it reached held", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		expect(await runTheSuite(suite), "a later suite opens the same store").toBe(0);
		const records = await recordsIn(store, [SEQ_PATH_LABEL, EARL_LABEL.testSubject, EARL_LABEL.testCase, EARL_LABEL.assertion, EARL_LABEL.testResult]);
		const configUrl = pathToFileURL(config).href;
		const suiteUrl = pathToFileURL(suite).href;
		const subjects = records[EARL_LABEL.testSubject] ?? [];
		expect(subjects.map(({ id }) => id).sort(), "the suite and its config are each one subject, which each suite's run names").toEqual([configUrl, suiteUrl].sort());
		expect(referencedIds(subjects.find(({ id }) => id === configUrl)?.[TEST_SUBJECT_EDGE.isPartOf]), "the config is part of its suite").toEqual([suiteUrl]);
		expect(records[EARL_LABEL.testCase]?.map(({ kind }) => kind).sort(), "each test case states its kind").toEqual([TEST_CASE_KIND.feature, TEST_CASE_KIND.waypoint]);
		expect(
			records[SEQ_PATH_LABEL]?.filter(({ actualityLevel }) => actualityLevel === "actuality"),
			"each suite's run holds its actuality",
		).toHaveLength(2);
		expect(records[EARL_LABEL.testCase]?.map(({ id }) => id).sort()).toEqual([`${configUrl}#${FEATURE}`, "urn:haibun:waypoint:Runs%20are%20counted"]);
		expect(records[EARL_LABEL.assertion], "each suite's run asserts its feature and its waypoint").toHaveLength(4);
		const results = records[EARL_LABEL.testResult]?.map(({ outcome, info }) => ({ outcome, info }));
		expect(results).toContainEqual({ outcome: EARL_OUTCOME.passed, info: '✗ variable runs is "1"\n✓ set runs to runs + 1\n✓ variable runs is "1"' });
		expect(results?.filter(({ outcome }) => outcome === EARL_OUTCOME.passed)).toHaveLength(4);
	});

	it("refuse a write once the store holds its stated bound, and the suite fails, stating the store and its bound", async () => {
		const { suite } = aSuite();
		nodeFS.writeFileSync(suite, JSON.stringify({ records: { ...RECORDS, quads: 10 }, configs: ["tests"] }));
		const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
		expect(await runTheSuite(suite)).toBe(1);
		expect(said.mock.calls.flat().join("\n")).toMatch(/holds 10 quads, its stated bound/);
	});
});

describe("a direct run's records", () => {
	afterEach(() => vi.restoreAllMocks());

	/** A directory under git that holds a config of one feature that sets a variable, and the config's file, which states the store of its records. */
	function aConfig(records: Record<string, unknown> | undefined): { config: string; store: string } {
		const dir = testTempDir("haibun-direct-records-");
		execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
		nodeFS.mkdirSync(path.join(dir, "features"), { recursive: true });
		nodeFS.mkdirSync(path.join(dir, "node_modules"), { recursive: true });
		nodeFS.symlinkSync(path.join(import.meta.dirname, "..", "..", "..", "..", "node_modules", "@haibun"), path.join(dir, "node_modules", "@haibun"));
		const config = path.join(dir, "config.json");
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: ["variables-stepper", "@haibun/logic/logic-stepper"], bases: ["."], ...(records === undefined ? {} : { records }) }));
		nodeFS.writeFileSync(path.join(dir, FEATURE.slice(1)), 'set runs to "1"\n');
		return { config, store: path.join(dir, RECORDS.store) };
	}
	/** Runs the config from its directory, where a direct run starts, and returns to the directory the test started in. */
	const runDirect = async (config: string) => {
		const started = process.cwd();
		process.chdir(path.dirname(config));
		try {
			// The launcher reads the dependencies and hands them to its permitted process, which runs in this process.
			const permitted = { ...cliPorts(), permission: { ...cliPorts().permission, held: () => true } };
			const run = (args: readonly string[], _grants: unknown, _cwd: string, env: NodeJS.ProcessEnv) => runCli([...args], env, permitted);
			return await runCli([config], {}, { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run } });
		} finally {
			process.chdir(started);
		}
	};

	it("are in the store its config states once the config ends, its actuality and its feature with the edge to the level that contains it and the digest of its dependencies", async () => {
		const { config, store } = aConfig(RECORDS);
		expect(await runDirect(config)).toBe(0);
		const records = (await recordsIn(store, [SEQ_PATH_LABEL]))[SEQ_PATH_LABEL] ?? [];
		const [actuality, feature] = ["actuality", "feature"].map((level) => records.find(({ actualityLevel }) => actualityLevel === level));
		expect(actuality).toBeDefined();
		expect(feature?.isPartOf, "the feature is part of the actuality").toEqual([{ "@id": `${SEQ_PATH_LABEL}:${String(actuality?.id)}` }]);
		expect(JSON.parse(String(actuality?.digest)), "the actuality states the digest of the sources its features could read").toHaveProperty("sources");
	});

	it("leaves no store where its config states none", async () => {
		const { config, store } = aConfig(undefined);
		expect(await runDirect(config)).toBe(0);
		expect(nodeFS.existsSync(store)).toBe(false);
	});
});

describe("a suite's records read by the unification", () => {
	afterEach(() => vi.restoreAllMocks());

	it("state each config's features with their causes and its waypoints, read read-only from the store the suite names", async () => {
		const { suite, config } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const result = await passWithDefaults("set unification from show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper], {
			...DEF_PROTO_OPTIONS,
			moduleOptions: { HAIBUN_O_LOGICSTEPPER_SUITE: suite },
		});
		const { suite: runs } = (await result.world.shared.get("unification")) as TUnification;
		const configUrl = pathToFileURL(config).href;
		expect(runs.configs).toEqual([configUrl]);
		expect(runs.features).toMatchObject([{ config: configUrl, path: FEATURE, name: "/features/a", outcome: EARL_OUTCOME.passed, cause: CAUSE_OF_FEATURE }]);
		expect(runs.waypoints).toMatchObject([{ config: configUrl, waypoint: "Runs are counted", outcome: EARL_OUTCOME.passed }]);
	});

	it("state on a feature's test case the path of its file, and the read of task states reads the suite's store beside the actuality's own", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const { [EARL_LABEL.testCase]: tests } = await recordsIn(store, [EARL_LABEL.testCase]);
		expect(tests?.find(({ id }) => id === featureTestId(pathToFileURL(config).href, FEATURE))).toMatchObject({ name: "/features/a", sourcePath: FEATURE_SOURCE });
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		expect(taskStatesPorts(world).suite, "an actuality that opens no suite reads its own store alone").toBeUndefined();
		const close = openedSuiteStore(world, suite, "SUITE", suiteFiles);
		expect(taskStatesPorts(world).suite?.store).toBe(suiteRunsPorts(world).store);
		close();
	});

	it("are empty for an actuality that opens no suite", async () => {
		const result = await passWithDefaults("set unification from show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		expect(((await result.world.shared.get("unification")) as TUnification).suite).toEqual({ configs: [], features: [], waypoints: [] });
	});

	it("refuse a suite whose store the supervisor hasn't written, with a remedy that edits the option", async () => {
		const { suite } = aSuite();
		const result = await failWithDefaults("show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper], {
			...DEF_PROTO_OPTIONS,
			moduleOptions: { HAIBUN_O_LOGICSTEPPER_SUITE: suite },
		});
		expect(result.failure?.error.message).toMatch(/isn't there/);
	});

	it("read a suite a config names by its package, as a config names its base", async () => {
		const result = await failWithDefaults("show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper], {
			...DEF_PROTO_OPTIONS,
			moduleOptions: { HAIBUN_O_LOGICSTEPPER_SUITE: "@haibun/cli/config.base.json" },
		});
		expect(result.failure?.error.message, "the package's file is read, and it states no suite").toMatch(/config\.base\.json isn't a suite/);
	});

	it("are read at the level the caller holds, and a write to the store is refused", async () => {
		const { suite } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		const close = openedSuiteStore(world, suite, "SUITE", suiteFiles);
		const ports = suiteRunsPorts(world);
		const held = await readSuiteRuns(ports);
		expect("refused" in held ? 0 : held.features.length).toBe(1);
		const below = await runReadingAt(Access.public, () => readSuiteRuns(ports));
		expect(below, "a caller below the records' level reads none of them").toEqual({ configs: [], features: [], waypoints: [] });
		await expect(world.shared.getStore(SUITE_STORE).merge({ accessLevel: Access.private, "@type": EARL_LABEL.testSubject, id: "x", generatedAtTime: "t" })).rejects.toThrow(
			/read-only/,
		);
		close();
	});

	it("refuse a read of more than MAX_PAGE_ROWS assertions, with the exceeded bound and a remedy that opens the type", async () => {
		const dir = testTempDir("haibun-suite-bound-");
		const file = path.join(dir, "records.sqlite");
		const layer = new SqliteQuadLayer({ path: file, wal: false, readOnly: false, bound: 10_000_000 });
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		const store = new FeatureVariables(world, layer).getStore();
		const config = pathToFileURL(path.join(dir, "config.json")).href;
		const at = "2026-01-01T00:00:00Z";
		const assertion = (n: number): TUnitWrite => ({
			verb: WRITE_VERB.create,
			node: {
				accessLevel: Access.private,
				"@type": EARL_LABEL.assertion,
				id: `a${n}`,
				mode: EARL_MODE.automatic,
				generatedAtTime: at,
				[EARL_ASSERTION_EDGE.assertedBy]: referenceTo(EARL_LABEL.assertor, ACTUALITY_ASSERTOR.id),
				[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, config),
				[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, `${config}#/f.feature`),
			},
		});
		await runAsInstance(async () => {
			await store.merge({ accessLevel: Access.private, "@type": EARL_LABEL.assertor, ...ACTUALITY_ASSERTOR, generatedAtTime: at });
			await store.merge({ accessLevel: Access.private, "@type": EARL_LABEL.testSubject, id: config, url: config, generatedAtTime: at });
			await store.merge({ accessLevel: Access.private, "@type": EARL_LABEL.testCase, id: `${config}#/f.feature`, name: "f", kind: TEST_CASE_KIND.feature, generatedAtTime: at });
			await writeAll(
				store,
				Array.from({ length: MAX_PAGE_ROWS + 1 }, (_, n) => assertion(n)),
			);
		});
		const read = await readSuiteRuns(staleRecordsPorts(store, world.domains));
		expect(read).toMatchObject({ refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records }, remedy: expect.anything() });
		layer.close();
	}, 120_000);
});
