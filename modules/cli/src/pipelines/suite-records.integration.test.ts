/**
 * Tests that a suite's supervisor and a direct run write the records of each config's run into their repository's store: the SeqPath
 * records of the run's levels, the config as the EARL test subject, and an EARL assertion of each feature and each waypoint the run
 * reached. A later run opens the same file, so a reader of the file after the runs end reads the records of each.
 */
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import nodeFS from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import type { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CAUSE, READ_AS_STARTED, type TCause, type TEndedTrace, type TFeatureTrace } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { sourceVersionId } from "@haibun/core/lib/actuality/derivations/trace-records.js";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, TEST_SUBJECT_EDGE } from "@haibun/core/lib/domains/earl.js";
import { registerDomains } from "@haibun/core/lib/domains/domains.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { FeatureVariables } from "@haibun/core/lib/actuality/pipelines/feature-variables.js";
import { SqliteQuadLayer, storeFullStatement, storeReadOnlyRefusal } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { RECORDS_STORE, RECORDS_STORE_BOUND, RECORDS_STORE_FILE } from "@haibun/core/lib/records/domains/suite.js";
import { readSuiteRuns } from "@haibun/core/lib/records/pipelines/suite-runs.js";
import { staleRecordsPorts, suiteRunsPorts, taskStatesPorts } from "@haibun/core/lib/records/root.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { runAsInstance, runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ACTUALITY_ASSERTOR } from "../derivations/run-assertions.js";
import { writeAll } from "@haibun/core/lib/records/pipelines/write-many.js";
import { referencedIds, referenceTo, WRITE_VERB, type TUnitWrite } from "@haibun/core/lib/records/domains/unit.js";
import { EARL_ASSERTION_EDGE, EARL_MODE } from "@haibun/core/lib/domains/earl.js";
import InstanceStepper from "../instance-stepper.js";
import { evidenceAgainst, evidenceFrom, lastResultsAgainst, selectedOf, type TVerification } from "../adapters/actualities.js";
import { recordedEvidence } from "@haibun/core/lib/actuality/pipelines/recorded-evidence.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { planOf } from "./plan-features.js";
import { cliPorts, supervisorPorts } from "../root.js";
import { runCli } from "./run-cli.js";

const FEATURE = "/features/a.feature";
/** The feature's file by its path from the top of the suite's repository, as a run's feature event states it. */
const FEATURE_SOURCE = "tests/features/a.feature";
/** Why the feature of RUN_OF_A_WAYPOINT ran: a source it read changed. */
const CAUSE_OF_FEATURE: TCause = { kind: CAUSE.source, of: "src/a.ts", was: "old", now: "new", age: 1_700_000_000_000 };

/** What the feature of RUN_OF_A_WAYPOINT read and wrote: a source it read, a key the store held from the start, a key another feature wrote,
 *  the key it wrote, and the digest of its own file. */
const TRACE_OF_FEATURE: TEndedTrace = {
	sources: { "src/a.ts": "new" },
	used: { "Memo:m1": READ_AS_STARTED, Memo: "/features/z.feature" },
	generated: ["Memo:m2"],
	recorded: true,
	source: "digest-of-a",
};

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
		trace: TRACE_OF_FEATURE,
	}),
	event({ id: "actuality", type: "actuality", stage: "end", status: STATUS.completed }),
].join("");

/** A directory under git that holds a config of one feature, a suite of that config, and the file of the repository's store of records. */
function aSuite(): { suite: string; config: string; store: string } {
	const dir = testTempDir("haibun-suite-records-");
	execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
	const group = path.join(dir, "tests");
	nodeFS.mkdirSync(path.join(group, "features"), { recursive: true });
	nodeFS.writeFileSync(path.join(group, "config.json"), JSON.stringify({ steppers: [] }));
	nodeFS.writeFileSync(path.join(group, `.${FEATURE}`), "Feature: a\n");
	const suite = path.join(dir, "e2e.json");
	nodeFS.writeFileSync(suite, JSON.stringify({ configs: ["tests"] }));
	return { suite, config: path.join(group, "config.json"), store: path.join(dir, RECORDS_STORE_FILE) };
}

/** Runs the suite `suite` through the cli, as `haibun-cli e2e.json` does, with a supervisor whose child of each config writes the events of
 *  RUN_OF_A_WAYPOINT and exits 0, opening the repository's store through `recordsStore`. */
async function runTheSuite(suite: string, recordsStore = cliPorts().recordsStore): Promise<number> {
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
	const ports = { ...cliPorts(), recordsStore, steppers: () => Promise.resolve([InstanceStepper]) };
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

/** Opens the repository's store `store` read-only as the store of `world` that holds its runs, as a direct run opens it, and returns what
 *  closes it. */
function openedRecordsStore(world: TWorld, store: string): () => void {
	const layer = new SqliteQuadLayer({ path: store, wal: false, readOnly: true, bound: RECORDS_STORE_BOUND });
	world.shared.openNamedStore(RECORDS_STORE, layer);
	return () => {
		world.shared.unregisterNamedStore(RECORDS_STORE);
		layer.close();
	};
}

/** Reads the records of each type `labels` names from the store's file, opened read-only once the suites that wrote it ended. */
async function recordsIn(store: string, labels: readonly string[]): Promise<Record<string, Record<string, unknown>[]>> {
	const layer = new SqliteQuadLayer({ path: store, wal: false, readOnly: true, bound: RECORDS_STORE_BOUND });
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

	it("are in the repository's store once each suite ends: each run's levels, its config, and how each feature and waypoint it reached held", async () => {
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

	it("state each feature's trace as PROV records: each version of a source it used, its own file's among them, and each store read", async () => {
		const { suite, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const records = await recordsIn(store, [SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL]);
		const feature = records[SEQ_PATH_LABEL]?.find(({ actualityLevel }) => actualityLevel === "feature");
		const versions = [sourceVersionId("src/a.ts", "new"), sourceVersionId(FEATURE, "digest-of-a")];
		expect(referencedIds(feature?.[SEQ_PATH_EDGE.used]), "the feature used each source at its digest, its own file's among them").toEqual(versions);
		expect(feature?.[SEQ_PATH_FIELD.generatedKeys]).toEqual(TRACE_OF_FEATURE.generated);
		expect(feature?.[SEQ_PATH_FIELD.recordsWhole]).toBe(true);
		expect(records[SOURCE_VERSION_LABEL]?.map(({ source, digest }) => ({ source, digest }))).toEqual(
			expect.arrayContaining([
				{ source: "src/a.ts", digest: "new" },
				{ source: FEATURE, digest: "digest-of-a" },
			]),
		);
		const reads = records[STORE_READ_LABEL]?.map(({ key, writtenBy, isPartOf }) => ({ key, writtenBy, readBy: referencedIds(isPartOf) }));
		expect(reads, "a read of a key the store held from the start names no writer").toEqual(
			expect.arrayContaining([
				{ key: "Memo:m1", writtenBy: undefined, readBy: [feature?.id] },
				{ key: "Memo", writtenBy: "/features/z.feature", readBy: [feature?.id] },
			]),
		);
	});

	it("refuse a write once the store holds its bound, and the suite fails, stating the store and its bound", async () => {
		const { suite, store } = aSuite();
		const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const bounded = (file: string, readOnly: boolean) => {
			nodeFS.mkdirSync(path.dirname(file), { recursive: true });
			return new SqliteQuadLayer({ path: file, wal: true, readOnly, bound: 10 });
		};
		expect(await runTheSuite(suite, bounded)).toBe(1);
		expect(said.mock.calls.flat().join("\n")).toContain(storeFullStatement(store, 10));
	});
});

describe("a direct run's records", () => {
	afterEach(() => vi.restoreAllMocks());

	/** A directory under git that holds a config of one feature that sets a variable, the config's file, and the repository's store. */
	function aConfig(): { config: string; store: string } {
		const dir = testTempDir("haibun-direct-records-");
		execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
		nodeFS.mkdirSync(path.join(dir, "features"), { recursive: true });
		nodeFS.mkdirSync(path.join(dir, "node_modules"), { recursive: true });
		nodeFS.symlinkSync(path.join(import.meta.dirname, "..", "..", "..", "..", "node_modules", "@haibun"), path.join(dir, "node_modules", "@haibun"));
		const config = path.join(dir, "config.json");
		// The repository's store is outside the sources a run reads, as a checkout's ignore file states it.
		nodeFS.writeFileSync(path.join(dir, ".gitignore"), `${path.dirname(RECORDS_STORE_FILE)}/\n`);
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: ["variables-stepper", "@haibun/logic/logic-stepper"], bases: ["."] }));
		nodeFS.writeFileSync(path.join(dir, FEATURE.slice(1)), 'set runs to "1"\n');
		return { config, store: path.join(dir, RECORDS_STORE_FILE) };
	}
	/** The verification each direct run's permitted process was handed, in order. */
	const handed: TVerification[] = [];
	/** Runs the config from its directory, where a direct run starts, and returns to the directory the test started in. */
	const runDirect = async (config: string, options: readonly string[] = []) => {
		const started = process.cwd();
		process.chdir(path.dirname(config));
		try {
			// The launcher reads the dependencies and hands them to its permitted process, which runs in this process.
			const actualities = {
				...cliPorts().actualities,
				handedOver: (file: string) => {
					const v = cliPorts().actualities.handedOver(file);
					handed.push(v);
					return v;
				},
			};
			const permitted = { ...cliPorts(), actualities, permission: { ...cliPorts().permission, held: () => true } };
			const run = (args: readonly string[], _grants: unknown, _cwd: string, env: NodeJS.ProcessEnv) => runCli([...args], env, permitted);
			return await runCli([config, ...options], {}, { ...cliPorts(), permission: { ...cliPorts().permission, held: () => false, run } });
		} finally {
			process.chdir(started);
		}
	};

	it("are in the repository's store once the config ends, its actuality and its feature with the edge to the level that contains it and the digest of its dependencies", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config)).toBe(0);
		const records = (await recordsIn(store, [SEQ_PATH_LABEL]))[SEQ_PATH_LABEL] ?? [];
		const [actuality, feature] = ["actuality", "feature"].map((level) => records.find(({ actualityLevel }) => actualityLevel === level));
		expect(actuality).toBeDefined();
		expect(feature?.isPartOf, "the feature is part of the actuality").toEqual([{ "@id": `${SEQ_PATH_LABEL}:${String(actuality?.id)}` }]);
		expect(JSON.parse(String(actuality?.digest)), "the actuality states the digest of the sources its features could read").toHaveProperty("sources");
	});

	it("are what a supervisor writes: the config as the test subject, the assertion of its feature, and the feature's trace keyed by its machine and conditions", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config)).toBe(0);
		const records = await recordsIn(store, [SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, EARL_LABEL.testSubject, EARL_LABEL.assertion]);
		const configUrl = pathToFileURL(config).href;
		expect(
			records[EARL_LABEL.testSubject]?.map(({ id }) => id),
			"the config is the test subject",
		).toEqual([configUrl]);
		expect(records[EARL_LABEL.assertion], "the feature's end is asserted").toHaveLength(1);
		const levels = records[SEQ_PATH_LABEL] ?? [];
		const [actuality, feature] = ["actuality", "feature"].map((level) => levels.find(({ actualityLevel }) => actualityLevel === level));
		expect(actuality?.[SEQ_PATH_FIELD.machine], "the actuality states its machine's class").toEqual(expect.any(String));
		expect(actuality?.[SEQ_PATH_FIELD.conditions], "the actuality states the digest of its conditions").toEqual(expect.any(String));
		expect(referencedIds(actuality?.[SEQ_PATH_EDGE.config]), "the actuality states the config it ran").toEqual([configUrl]);
		const own = records[SOURCE_VERSION_LABEL]?.find(({ source }) => source === feature?.path);
		expect(own, "the feature's own file is a source version").toBeDefined();
		expect(referencedIds(feature?.[SEQ_PATH_EDGE.used]), "the feature used its own file at its digest").toContain(own?.id);
	});

	it("state the evidence a plan reads: the plan read from the store equals the plan read from the actualities file's entry of one actuality", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config)).toBe(0);
		const v = itemAt(handed, handed.length - 1);
		const layer = new SqliteQuadLayer({ path: store, wal: false, readOnly: true, bound: RECORDS_STORE_BOUND });
		const recorded = await recordedEvidence(new FeatureVariables(getDefaultWorld({}), layer).getStore(), v, selectedOf(v));
		layer.close();
		const fromFile = evidenceAgainst(v);
		if (recorded === undefined || fromFile === undefined) throw new Error("the actuality recorded no evidence");
		const fromStore = evidenceFrom(v, recorded);
		expect(fromStore.traces, "each feature's trace").toEqual(fromFile.traces);
		expect(fromStore.listed).toEqual(fromFile.listed);
		expect({ outcome: fromStore.outcome, untested: fromStore.untested }).toEqual({ outcome: fromFile.outcome, untested: fromFile.untested });
		expect(planOf(fromStore), "the plan").toEqual(planOf({ ...fromFile, age: fromStore.age }));
		expect(
			recorded.features.map(({ trace, status, steps }) => ({ path: trace.path, status, steps })),
			"each feature's result",
		).toEqual(lastResultsAgainst(v).map(({ path: at, status, steps }) => ({ path: at, status, steps })));
	});

	it("state the trace of a feature a --once run left from the actuality that last ran it, as the actualities file keeps its line", async () => {
		const { config, store } = aConfig();
		const other = path.join(path.dirname(config), "features", "b.feature");
		nodeFS.writeFileSync(other, 'set others to "1"\n');
		expect(await runDirect(config)).toBe(0);
		nodeFS.writeFileSync(other, 'set others to "2"\n');
		expect(await runDirect(config, ["--once"])).toBe(0);
		const v = itemAt(handed, handed.length - 1);
		const layer = new SqliteQuadLayer({ path: store, wal: false, readOnly: true, bound: RECORDS_STORE_BOUND });
		const recorded = await recordedEvidence(new FeatureVariables(getDefaultWorld({}), layer).getStore(), v, selectedOf(v));
		layer.close();
		const fromFile = evidenceAgainst(v);
		if (recorded === undefined || fromFile === undefined) throw new Error("the runs recorded no evidence");
		const byPath = (traces: readonly TFeatureTrace[]) => [...traces].sort((a, b) => a.path.localeCompare(b.path));
		expect(
			recorded.features.map(({ trace }) => trace.path),
			"the latest actuality's feature, then the one it left",
		).toEqual(["/features/b.feature", FEATURE]);
		const earl = new Set<string>(Object.values(EARL_LABEL));
		const recorderKeys = recorded.features.flatMap(({ trace }) => [...trace.generated, ...Object.keys(trace.used)]).filter((key) => earl.has(key.split(":")[0] ?? key));
		expect(recorderKeys, "no feature's trace holds the records the recorder wrote of an earlier feature").toEqual([]);
		expect(byPath(evidenceFrom(v, recorded).traces)).toEqual(byPath(fromFile.traces));
		const collected = [FEATURE, "/features/b.feature"];
		expect(planOf(evidenceFrom(v, recorded), collected)).toEqual(planOf({ ...fromFile, age: recorded.age }, collected));
	});

	it("leaves no store where it rehearses, since a rehearsal writes nothing", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config, ["--dry-run"])).toBe(0);
		expect(nodeFS.existsSync(store)).toBe(false);
	});
});

describe("a suite's records read by the unification", () => {
	afterEach(() => vi.restoreAllMocks());

	it("state each config's features with their causes and its waypoints, read from the repository's store the actuality opened", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const world = getDefaultWorld({});
		const close = openedRecordsStore(world, store);
		const result = await testWithWorld(world, "set unification from show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		close();
		expect(result.ok).toBe(true);
		const { suite: runs } = (await result.world.shared.get("unification")) as TUnification;
		const configUrl = pathToFileURL(config).href;
		expect(runs.configs).toEqual([configUrl]);
		expect(runs.features).toMatchObject([{ config: configUrl, path: FEATURE, name: "/features/a", outcome: EARL_OUTCOME.passed, cause: CAUSE_OF_FEATURE }]);
		expect(runs.waypoints).toMatchObject([{ config: configUrl, waypoint: "Runs are counted", outcome: EARL_OUTCOME.passed }]);
	});

	it("state on a feature's test case the path of its file, and the read of task states reads the repository's store beside the actuality's own", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const { [EARL_LABEL.testCase]: tests } = await recordsIn(store, [EARL_LABEL.testCase]);
		expect(tests?.find(({ id }) => id === featureTestId(pathToFileURL(config).href, FEATURE))).toMatchObject({ name: "/features/a", sourcePath: FEATURE_SOURCE });
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		expect(taskStatesPorts(world).suite, "an actuality that opens no repository's store reads its own store alone").toBeUndefined();
		const close = openedRecordsStore(world, store);
		expect(taskStatesPorts(world).suite?.store).toBe(suiteRunsPorts(world).store);
		close();
	});

	it("are empty for an actuality that opens no repository's store", async () => {
		const result = await passWithDefaults("set unification from show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		expect(((await result.world.shared.get("unification")) as TUnification).suite).toEqual({ configs: [], features: [], waypoints: [] });
	});

	it("are read at the level the caller holds, and a write to the store is refused", async () => {
		const { suite, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		const close = openedRecordsStore(world, store);
		const ports = suiteRunsPorts(world);
		const held = await readSuiteRuns(ports);
		expect("refused" in held ? 0 : held.features.length).toBe(1);
		const below = await runReadingAt(Access.public, () => readSuiteRuns(ports));
		expect(below, "a caller below the records' level reads none of them").toEqual({ configs: [], features: [], waypoints: [] });
		await expect(world.shared.getStore(RECORDS_STORE).merge({ accessLevel: Access.private, "@type": EARL_LABEL.testSubject, id: "x", generatedAtTime: "t" })).rejects.toThrow(
			storeReadOnlyRefusal(store),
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
