/**
 * Tests that a suite's supervisor and a direct run write the records of each config's run into their repository's store: the SeqPath
 * records of the run's levels, the config as the EARL test subject, and an EARL assertion of each feature and each waypoint the run
 * reached. A later run opens the same file, so a reader of the file after the runs end reads the records of each.
 */
import { execFileSync } from "node:child_process";
import nodeFS from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { endingChild } from "../test/children.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CAUSE, type TCause, type TEndedTrace } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { sourceVersionId } from "@haibun/core/lib/actuality/derivations/trace-records.js";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, TEST_SUBJECT_EDGE, TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
import { registerDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { DOTENV, RECORDED_STATUS, STATUS, SUBSTEP_LEVEL, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { FeatureVariables } from "@haibun/core/lib/actuality/pipelines/feature-variables.js";
import { SqliteQuadLayer, storeFullStatement } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { actionNotOK } from "@haibun/core/lib/domains/util.js";
import { AStepper, declareSteps, READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { RECORDS_STORE_FILE, featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import { readSuiteRuns } from "@haibun/core/lib/records/pipelines/suite-runs.js";
import { staleRecordsPorts, taskStatesPorts } from "@haibun/core/lib/records/root.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { runAsInstance, runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ACTUALITY_ASSERTOR } from "../derivations/run-assertions.js";
import { writeAll } from "@haibun/core/lib/records/pipelines/write-many.js";
import { referencedIds, referenceTo, WRITE_VERB, type TUnitWrite } from "@haibun/core/lib/records/domains/unit.js";
import { EARL_ASSERTION_EDGE, EARL_MODE } from "@haibun/core/lib/domains/earl.js";
import InstanceStepper from "../instance-stepper.js";
import { evidenceAgainst, evidenceFrom, lastResultsAgainst, selectedOf, type TVerification } from "../adapters/actualities.js";
import { RecordedEvidence } from "@haibun/core/lib/actuality/pipelines/recorded-evidence.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { planOf } from "./plan-features.js";
import type { TCliPorts } from "../ports.js";
import { cliPorts, supervisorPorts } from "../root.js";
import { runCli } from "./run-cli.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const FEATURE = "/features/a.feature";
/** The feature's file by its path from the top of the suite's repository, as a run's feature event states it. */
const FEATURE_SOURCE = "tests/features/a.feature";
/** Why the feature of RUN_OF_A_WAYPOINT ran: a source it read changed. */
const CAUSE_OF_FEATURE: TCause = { kind: CAUSE.source, of: "src/a.ts", was: "old", now: "new", age: 1_700_000_000_000 };

/** What the feature of RUN_OF_A_WAYPOINT read and wrote: a source it read, a key the store held from the start, a key another feature wrote,
 *  the key it wrote, and the digest of its own file. */
const TRACE_OF_FEATURE: TEndedTrace = {
	sources: { "src/a.ts": "new" },
	used: { "Memo:m1": {}, Memo: { "/features/z.feature": "content-z" } },
	generated: { "Memo:m2": "content-a" },
	types: { used: ["Memo"], generated: ["Memo"] },
	source: "digest-of-a",
};

/** The line a supervised run writes for one event. */
const event = (fields: Record<string, unknown>) => `${JSON.stringify({ kind: "lifecycle", timestamp: 1_700_000_000_000, ...fields })}\n`;
const stepAt = (id: string, line: string, stepperName: string, actionName: string) => ({ id, type: "step", in: line, stepperName, actionName });
const beneath = (...of: Parameters<typeof stepAt>) => ({ ...stepAt(...of), level: SUBSTEP_LEVEL });

/** The events of a run of one feature whose one scenario reaches a waypoint, whose proof is refuted, then holds once its wayfare ran. */
const RUN_OF_A_WAYPOINT = [
	event({ id: "actuality", type: "actuality", stage: "start", status: STATUS.running, in: "." }),
	event({ id: "feat-1", type: "feature", stage: "start", status: STATUS.running, featurePath: FEATURE, featureName: "/features/a" }),
	event({ id: "feat-1.scen-1", type: "scenario", stage: "start", status: STATUS.running, scenarioName: "ensure" }),
	event({ ...stepAt("0.1.1.2", "Runs are counted", WAYFARE_STEPPER, READING.apply), stage: "start", status: STATUS.running }),
	event({ ...beneath("0.1.1.2.1", 'variable runs is "1"', "VariablesStepper", "is"), stage: "end", status: STATUS.failed, verdict: VERDICT.refuted, error: "runs is 0" }),
	event({ ...beneath("0.1.1.2.2", "given runs as runs + 1", "VariablesStepper", "given"), stage: "end", status: STATUS.completed, verdict: VERDICT.proved }),
	event({ ...beneath("0.1.1.2.3", 'variable runs is "1"', "VariablesStepper", "is"), stage: "end", status: STATUS.completed, verdict: VERDICT.proved }),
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
	vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => endingChild([["events", RUN_OF_A_WAYPOINT]], 0));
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

/** Opens the repository's store `store` as the store of `world`, as a suite's supervisor holds it, and returns what closes it. */
function openedRecordsStore(world: TWorld, store: string): () => void {
	const layer = cliPorts().recordsStore(store);
	world.shared = new FeatureVariables(world, layer);
	return () => layer.close?.();
}

/** Reads the records of each type `labels` names from the store's file, once the suites that wrote it ended. */
async function recordsIn(store: string, labels: readonly string[]): Promise<Record<string, Record<string, unknown>[]>> {
	const layer = cliPorts().recordsStore(store);
	const world = getDefaultWorld({});
	registerDomains(world, [earlDomainDefinitions]);
	const read = new FeatureVariables(world, layer).getStore();
	const records = Object.fromEntries(
		await Promise.all(labels.map(async (label) => [label, await readUpTo(read, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS)] as const)),
	);
	layer.close?.();
	return records;
}

/** The principal of the instance under test. */
const INSTANCE = resolveSitePrincipal();

/** Returns the principal that performed each actuality among the level records `levels`. */
const performersIn = (levels: readonly Record<string, unknown>[] = []): string[] =>
	levels.filter(({ actualityLevel }) => actualityLevel === "actuality").flatMap((actuality) => referencedIds(actuality[SEQ_PATH_EDGE.performedBy]));

describe("a suite's records", () => {
	afterEach(() => vi.restoreAllMocks());

	it("are in the repository's store once each suite ends: each run's levels, its config, and how each feature and waypoint it reached held", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		expect(await runTheSuite(suite), "a later suite opens the same store").toBe(0);
		const records = await recordsIn(store, [SEQ_PATH_LABEL, EARL_LABEL.testSubject, EARL_LABEL.testCase, EARL_LABEL.assertion, EARL_LABEL.testResult]);
		const configId = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config).id;
		const suiteId = supervisorPorts.runSubject(suite, TEST_SUBJECT_KIND.suite).id;
		const subjects = records[EARL_LABEL.testSubject] ?? [];
		expect(subjects.map(({ id }) => id).sort(), "the suite and its config are each one subject, which each suite's run names").toEqual([configId, suiteId].sort());
		expect(referencedIds(subjects.find(({ id }) => id === configId)?.[TEST_SUBJECT_EDGE.isPartOf]), "the config is part of its suite").toEqual([suiteId]);
		expect(records[EARL_LABEL.testCase]?.map(({ kind }) => kind).sort(), "each test case states its kind").toEqual([TEST_CASE_KIND.feature, TEST_CASE_KIND.waypoint]);
		expect(
			records[SEQ_PATH_LABEL]?.filter(({ actualityLevel }) => actualityLevel === "actuality"),
			"each suite's run holds its actuality",
		).toHaveLength(2);
		expect(performersIn(records[SEQ_PATH_LABEL]), "each run a terminal starts is performed by the instance that runs it").toEqual([INSTANCE, INSTANCE]);
		expect(records[EARL_LABEL.testCase]?.map(({ id }) => id).sort()).toEqual([
			featureTestId({ config: configId, path: FEATURE, name: "/features/a" }),
			"urn:haibun:waypoint:Runs%20are%20counted",
		]);
		expect(records[EARL_LABEL.assertion], "each suite's run asserts its feature and its waypoint").toHaveLength(4);
		const results = records[EARL_LABEL.testResult]?.map(({ outcome, info }) => ({ outcome, info }));
		expect(results).toContainEqual({
			outcome: EARL_OUTCOME.passed,
			info: `${SYMBOLS.refuted.glyph} variable runs is "1"\n${SYMBOLS.proved.glyph} given runs as runs + 1\n${SYMBOLS.proved.glyph} variable runs is "1"`,
		});
		expect(results?.filter(({ outcome }) => outcome === EARL_OUTCOME.passed)).toHaveLength(4);
	});

	it("start again empty where the store holds a step record without a performer, which this version requires, so the suite runs", async () => {
		const { suite, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const earlier = new DatabaseSync(store);
		earlier.exec(`DELETE FROM quads WHERE predicate = '${SEQ_PATH_EDGE.performedBy}'; DELETE FROM meta WHERE key LIKE 'shape%'`);
		earlier.close();
		expect(await runTheSuite(suite)).toBe(0);
		expect(performersIn((await recordsIn(store, [SEQ_PATH_LABEL]))[SEQ_PATH_LABEL]), "the store holds the later run alone").toEqual([INSTANCE]);
	});

	it("state each feature's trace as PROV records: each version of a source it used, its own file's among them, and each store read", async () => {
		const { suite, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const records = await recordsIn(store, [SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL]);
		const feature = records[SEQ_PATH_LABEL]?.find(({ actualityLevel }) => actualityLevel === "feature");
		const versions = [sourceVersionId("src/a.ts", "new"), sourceVersionId(FEATURE, "digest-of-a")];
		expect(referencedIds(feature?.[SEQ_PATH_EDGE.used]), "the feature used each source at its digest, its own file's among them").toEqual(versions);
		expect(feature?.[SEQ_PATH_FIELD.generatedKeys]).toBe(JSON.stringify(TRACE_OF_FEATURE.generated));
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
				{ key: "Memo", writtenBy: JSON.stringify(TRACE_OF_FEATURE.used.Memo), readBy: [feature?.id] },
			]),
		);
	});

	it("refuse a write once the store holds its bound, and the suite fails, stating the store and its bound", async () => {
		const { suite, store } = aSuite();
		const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const bounded = (file: string) => {
			nodeFS.mkdirSync(path.dirname(file), { recursive: true });
			return new SqliteQuadLayer({ path: file, wal: true, disposable: true, bound: 10, shapes: {} });
		};
		expect(await runTheSuite(suite, bounded)).toBe(1);
		expect(said.mock.calls.flat().join("\n")).toContain(storeFullStatement(store, 10));
	});
});

describe("a direct run's records", { timeout: 30_000 }, () => {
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
		nodeFS.writeFileSync(path.join(dir, FEATURE.slice(1)), `given runs as "1"\n`);
		return { config, store: path.join(dir, RECORDS_STORE_FILE) };
	}
	/** The verification each direct run's permitted process was handed, in order. */
	const handed: TVerification[] = [];
	/** Runs the config from its directory, where a direct run starts, and returns to the directory the test started in. */
	const runDirect = async (config: string, options: readonly string[] = [], steppers: TCliPorts["steppers"] = cliPorts().steppers) => {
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
			const permitted = { ...cliPorts(), actualities, steppers, permission: { ...cliPorts().permission, held: () => true } };
			const run = (args: readonly string[], _grants: unknown, _cwd: string, env: NodeJS.ProcessEnv) => runCli([...args], env, permitted);
			return await runCli([config, ...options], {}, { ...cliPorts(), steppers, permission: { ...cliPorts().permission, held: () => false, run } });
		} finally {
			process.chdir(started);
		}
	};

	it("and its events and its refusal hold no secret of a setting that no option declares, and hold what a declared one, a short one and a list of DIDs state", async () => {
		const { config, store } = aConfig();
		const dir = path.dirname(config);
		const [secrets, shown] = [
			["amber-7319", "basalt-8420"],
			["harbour-site", "ab", "did:key:z6MkExample"],
		];
		const stated = `states ${[...secrets, ...shown].join(" and ")}, about it`;
		const settings = ["ENCRYPTION_KEY", "OPENAI_KEY", "HAIBUN_SITE_KEY", "PRESS_KEY", "OWNER_KEYS"].map((name, at) => `${name}=${[...secrets, ...shown][at]}\n`);
		nodeFS.writeFileSync(path.join(dir, DOTENV), settings.join(""));
		nodeFS.appendFileSync(path.join(dir, ".gitignore"), `${DOTENV}\n`);
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: [], bases: ["."], dotenv: true }));
		nodeFS.writeFileSync(path.join(dir, FEATURE.slice(1)), `given said as "${stated}"\nrefuses\n`);
		const events: string[] = [];
		class Refuses extends AStepper {
			description = "Keeps the events of a run, and refuses a line.";
			cycles = { startFeature: () => void this.getWorld().eventLogger.subscribe((event: unknown) => events.push(JSON.stringify(event))) };
			steps = declareSteps({
				refuses: { gwta: "refuses", description: "Refuses with a text that states the settings.", capability: `Read:${Access.unrestricted}`, action: () => actionNotOK(stated) },
			});
		}
		const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
		expect(await runDirect(config, [], () => Promise.resolve([VariablesStepper, LogicStepper, Refuses]))).toBe(1);
		const recorded = nodeFS.readdirSync(path.dirname(store)).map((name) => nodeFS.readFileSync(path.join(path.dirname(store), name), "latin1"));
		for (const [where, text] of [
			["its events", events.join("\n")],
			["its records", recorded.join("\n")],
			["its refusal", said.mock.calls.flat().join("\n")],
		] as const) {
			for (const secret of secrets) expect(text.includes(secret), `${where} hold ${secret}`).toBe(false);
			for (const readable of [...shown, ", about it"]) expect(text.includes(readable), `${where} hold ${readable}`).toBe(true);
		}
	});

	it("are in the repository's store once the config ends, its actuality and its feature with the edge to the level that contains it and the digest of its dependencies", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config)).toBe(0);
		const records = (await recordsIn(store, [SEQ_PATH_LABEL]))[SEQ_PATH_LABEL] ?? [];
		const [actuality, feature] = ["actuality", "feature"].map((level) => records.find(({ actualityLevel }) => actualityLevel === level));
		expect(actuality).toBeDefined();
		expect(referencedIds(feature?.isPartOf), "the feature is part of the actuality").toEqual([actuality?.id]);
		expect(JSON.parse(String(actuality?.digest)), "the actuality states the digest of the sources its features could read").toHaveProperty("sources");
	});

	it("are what a supervisor writes: the config as the test subject, the assertion of its feature, and the feature's trace keyed by its machine and conditions", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config)).toBe(0);
		const records = await recordsIn(store, [SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, EARL_LABEL.testSubject, EARL_LABEL.assertion]);
		const configId = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config).id;
		expect(
			records[EARL_LABEL.testSubject]?.map(({ id }) => id),
			"the config is the test subject",
		).toEqual([configId]);
		expect(records[EARL_LABEL.assertion], "the feature's end is asserted").toHaveLength(1);
		const levels = records[SEQ_PATH_LABEL] ?? [];
		const [actuality, feature] = ["actuality", "feature"].map((level) => levels.find(({ actualityLevel }) => actualityLevel === level));
		expect(actuality?.[SEQ_PATH_FIELD.machine], "the actuality states its machine's class").toEqual(expect.any(String));
		expect(actuality?.[SEQ_PATH_FIELD.conditions], "the actuality states the digest of its conditions").toEqual(expect.any(String));
		expect(referencedIds(actuality?.[SEQ_PATH_EDGE.config]), "the actuality states the config it ran").toEqual([configId]);
		expect(performersIn(levels), "the instance performed it, since no caller did").toEqual([INSTANCE]);
		const own = records[SOURCE_VERSION_LABEL]?.find(({ source }) => source === feature?.path);
		expect(own, "the feature's own file is a source version").toBeDefined();
		expect(referencedIds(feature?.[SEQ_PATH_EDGE.used]), "the feature used its own file at its digest").toContain(own?.id);
	});

	it("state the evidence the next run's verification carries: on unchanged sources it plans no feature and states each feature's result", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config)).toBe(0);
		expect(await runDirect(config)).toBe(0);
		const v = itemAt(handed, handed.length - 1);
		const evidence = evidenceAgainst(v);
		if (evidence === undefined) throw new Error("the first run recorded no evidence");
		expect(planOf(evidence), "the plan").toEqual([]);
		expect(evidence.outcome).toBe(RECORDED_STATUS.completed);
		expect(
			lastResultsAgainst(v).map(({ path: at, status }) => ({ path: at, status })),
			"each feature's result",
		).toEqual([{ path: FEATURE, status: RECORDED_STATUS.completed }]);
		const layer = cliPorts().recordsStore(store);
		const latest = await new RecordedEvidence(new FeatureVariables(getDefaultWorld({}), layer).getStore()).read(v, selectedOf(v));
		layer.close?.();
		expect(latest?.age, "the second run's actuality is the latest").toBeGreaterThan(evidence.age);
	});

	it("state each feature of a file that holds several by its own name, with one test case each, and one result of the file", async () => {
		const { config, store } = aConfig();
		const both = "/features/both.feature.ts";
		// Each feature of a kireji file opens with the line that names it, which the haibun stepper takes.
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: ["haibun-stepper", "variables-stepper", "@haibun/logic/logic-stepper"], bases: ["."] }));
		nodeFS.rmSync(path.join(path.dirname(config), FEATURE.slice(1)));
		nodeFS.writeFileSync(path.join(path.dirname(config), both.slice(1)), `export const features = { First: ['given runs as "1"'], Second: ['given runs as "2"'] };\n`);
		expect(await runDirect(config)).toBe(0);
		expect(await runDirect(config)).toBe(0);
		const { [EARL_LABEL.testCase]: tests } = await recordsIn(store, [EARL_LABEL.testCase]);
		const configId = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config).id;
		const names = ["First", "Second"];
		expect(tests?.map(({ id }) => id).sort()).toEqual(names.map((name) => featureTestId({ config: configId, path: both, name })));
		expect(lastResultsAgainst(itemAt(handed, handed.length - 1)).map(({ path: at, names: held }) => ({ at, held }))).toEqual([{ at: both, held: names }]);
	});

	it("state the trace of a feature a --once run left from the actuality that last ran it", async () => {
		const { config } = aConfig();
		const other = path.join(path.dirname(config), "features", "b.feature");
		nodeFS.writeFileSync(other, `given others as "1"\n`);
		expect(await runDirect(config)).toBe(0);
		nodeFS.writeFileSync(other, `given others as "2"\n`);
		expect(await runDirect(config, ["--once"])).toBe(0);
		expect(await runDirect(config)).toBe(0);
		const v = itemAt(handed, handed.length - 1);
		const recorded = v.recorded;
		if (recorded === undefined) throw new Error("the runs recorded no evidence");
		expect(
			recorded.features.map(({ trace }) => trace.path),
			"the --once run's feature, then the one it left",
		).toEqual(["/features/b.feature", FEATURE]);
		const earl = new Set<string>(Object.values(EARL_LABEL));
		const recorderKeys = recorded.features
			.flatMap(({ trace }) => [...Object.keys(trace.generated), ...Object.keys(trace.used)])
			.filter((key) => earl.has(key.split(":")[0] ?? key));
		expect(recorderKeys, "no feature's trace holds the records the recorder wrote of an earlier feature").toEqual([]);
		expect(planOf(evidenceFrom(v, recorded), [FEATURE, "/features/b.feature"]), "neither feature changed since it last ran").toEqual([]);
	});

	it("let a --once run leave a feature that states a password while its file holds as it was, and run it again once its password or another line changes", async () => {
		const { config } = aConfig();
		nodeFS.writeFileSync(config, JSON.stringify({ steppers: ["haibun-stepper", "variables-stepper", "@haibun/logic/logic-stepper"], bases: ["."] }));
		const before = handed.length;
		const ranOnce = async (password: string, note: string): Promise<number> => {
			nodeFS.writeFileSync(path.join(path.dirname(config), FEATURE.slice(1)), `Scenario: Sign in\ngiven dbPassword as "${password}"\ngiven note as "${note}"\n`);
			expect(await runDirect(config, ["--once"])).toBe(0);
			return handed.length - before;
		};
		expect([await ranOnce("7319", "first"), await ranOnce("7319", "first")], "the second run starts no process").toEqual([1, 1]);
		expect(await ranOnce("7319", "second"), "another line changed").toBe(2);
		expect(await ranOnce("8420", "second"), "the password changed, and with it the digest of the file").toBe(3);
	});

	it("leaves no store where it rehearses, since a rehearsal writes nothing", async () => {
		const { config, store } = aConfig();
		expect(await runDirect(config, ["--dry-run"])).toBe(0);
		expect(nodeFS.existsSync(store)).toBe(false);
	});

	it("are what a suite's rehearsal given --once plans against, so it lists a config whose sources hold as they were as current, and starts nothing", async () => {
		const { config } = aConfig();
		const suite = path.join(path.dirname(config), "e2e.json");
		nodeFS.writeFileSync(suite, JSON.stringify({ configs: [path.basename(config)] }));
		expect(await runDirect(config)).toBe(0);
		const forked = vi.spyOn(supervisorPorts.processes, "forkCli").mockImplementation(() => {
			throw new Error("the rehearsal starts a process");
		});
		const printed = vi.spyOn(console, "info").mockImplementation(() => undefined);
		expect(await runCli([suite, "--dry-run", "--once"], {}, { ...cliPorts(), steppers: () => Promise.resolve([InstanceStepper]) })).toBe(0);
		expect(printed.mock.calls.flat().join("\n")).toContain("planned: 0 stale, 1 current");
		expect(forked).not.toHaveBeenCalled();
	});

	it("start again in an empty store where the store's file has another layout, as they start where it isn't there", async () => {
		const { config, store } = aConfig();
		nodeFS.mkdirSync(path.dirname(store), { recursive: true });
		const other = new DatabaseSync(store);
		other.exec("CREATE TABLE quads (subject TEXT NOT NULL)");
		other.close();
		expect(await runDirect(config, ["--once"])).toBe(0);
		expect((await recordsIn(store, [EARL_LABEL.assertion]))[EARL_LABEL.assertion], "the feature ran, and its end is asserted").toHaveLength(1);
	});
});

describe("a suite's records read by the unification", () => {
	afterEach(() => vi.restoreAllMocks());

	it("state each config's features with their causes and its waypoints, read from the repository's store the actuality opened", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		const close = openedRecordsStore(world, store);
		const runs = await readSuiteRuns(taskStatesPorts(world));
		close();
		if ("refused" in runs) throw new Error("the read of the suite's records was refused");
		const configId = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config).id;
		expect(runs.configs).toEqual([configId]);
		expect(runs.features).toMatchObject([{ config: configId, path: FEATURE, name: "/features/a", outcome: EARL_OUTCOME.passed, cause: CAUSE_OF_FEATURE }]);
		expect(runs.waypoints).toMatchObject([{ config: configId, waypoint: "Runs are counted", outcome: EARL_OUTCOME.passed }]);
	});

	it("state on a feature's test case the path of its file", async () => {
		const { suite, config, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const featureTest = featureTestId({ config: supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config).id, path: FEATURE, name: "/features/a" });
		const { [EARL_LABEL.testCase]: tests } = await recordsIn(store, [EARL_LABEL.testCase]);
		expect(tests?.find(({ id }) => id === featureTest)).toMatchObject({ name: "/features/a", sourcePath: FEATURE_SOURCE });
	});

	it("are empty for an actuality that opens no repository's store", async () => {
		const result = await passWithDefaults("given unification as show unification", [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		expect(((await result.world.shared.get("unification")) as TUnification).suite).toEqual({ configs: [], features: [], waypoints: [] });
	});

	it("are read at the level the caller holds", async () => {
		const { suite, store } = aSuite();
		expect(await runTheSuite(suite)).toBe(0);
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		const close = openedRecordsStore(world, store);
		const ports = taskStatesPorts(world);
		const held = await readSuiteRuns(ports);
		expect("refused" in held ? 0 : held.features.length).toBe(1);
		const below = await runReadingAt(Access.unrestricted, () => readSuiteRuns(ports));
		expect(below, "a caller below the records' level reads none of them").toEqual({ configs: [], features: [], waypoints: [] });
		close();
	});

	it("refuse a read of more than MAX_PAGE_ROWS assertions, with the exceeded bound and a remedy that opens the type", async () => {
		const dir = testTempDir("haibun-suite-bound-");
		const file = path.join(dir, "records.sqlite");
		const layer = new SqliteQuadLayer({ path: file, wal: false, disposable: false, bound: 10_000_000, shapes: {} });
		const world = getDefaultWorld({});
		registerDomains(world, [earlDomainDefinitions]);
		const store = new FeatureVariables(world, layer).getStore();
		const config = supervisorPorts.runSubject(path.join(dir, "config.json"), TEST_SUBJECT_KIND.config).id;
		const at = "2026-01-01T00:00:00Z";
		const assertion = (n: number): TUnitWrite => ({
			verb: WRITE_VERB.create,
			node: {
				accessLevel: Access.confidential,
				"@type": EARL_LABEL.assertion,
				id: `a${n}`,
				mode: EARL_MODE.automatic,
				generatedAtTime: at,
				[EARL_ASSERTION_EDGE.assertedBy]: referenceTo(EARL_LABEL.assertor, ACTUALITY_ASSERTOR.id),
				[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, config),
				[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, featureTestId({ config, path: "/f.feature", name: "f" })),
			},
		});
		await runAsInstance(() =>
			runEngineWrite(async () => {
				await store.merge({ accessLevel: Access.confidential, "@type": EARL_LABEL.assertor, ...ACTUALITY_ASSERTOR, generatedAtTime: at });
				await store.merge({ accessLevel: Access.confidential, "@type": EARL_LABEL.testSubject, id: config, url: config, generatedAtTime: at });
				await store.merge({
					accessLevel: Access.confidential,
					"@type": EARL_LABEL.testCase,
					id: featureTestId({ config, path: "/f.feature", name: "f" }),
					name: "f",
					kind: TEST_CASE_KIND.feature,
					generatedAtTime: at,
				});
				await writeAll(
					store,
					Array.from({ length: MAX_PAGE_ROWS + 1 }, (_, n) => assertion(n)),
				);
			}),
		);
		const read = await readSuiteRuns({ ...staleRecordsPorts(store, world.domains), files: undefined, now: () => world.clock.now() });
		expect(read).toMatchObject({ refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records }, remedy: expect.anything() });
		layer.close();
	}, 120_000);
});
