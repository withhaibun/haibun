// Tests the actualities file: a group's last actuality against the state of its dependencies, and how long each feature took.
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";
import nodeFS from "node:fs";
import os from "node:os";
import path from "node:path";
import { ACTUALITIES_FILE } from "@haibun/core/lib/adapters/dependency-state.js";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { RECORDED_STATUS, STATUS } from "@haibun/core/lib/domains/protocol.js";
import { RECORDS_STORE_FILE } from "@haibun/core/lib/records/domains/suite.js";
import { conditionsOf, recordRun, verifiedIn, type TFeatureRun } from "../test/recorded-runs.js";
import { forgetOutcome, forgetOutcomes, recordExternal } from "../pipelines/group-evidence.js";
import { cliPorts } from "../root.js";
import { obscuredText } from "@haibun/core/lib/steps/derivations/obscured.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";
import { FEATURE_SOURCE, digestFields } from "@haibun/core/lib/domains/digest.js";
import { CAUSE } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import type { TStepRecord } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { outcomeOf, planOf } from "../pipelines/plan-features.js";
import {
	lastResultsAgainst,
	machineKey,
	mergeActualities,
	mergeActualityFiles,
	evidenceAgainst,
	recordActuality,
	externalLeftAgainst,
	actualityConditions,
	verificationOf,
	ActualityFileWithSchema,
	ACTUALITIES_FILE_INVALID,
	ACTUALITIES_FILE_REMEDY,
	handOver,
	handedOver,
	type TVerification,
} from "./actualities.js";

/** Creates a group of features and a library in its own git repository. The group doesn't load steppers, so its only
 *  dependency is its own directory, or its features and its library where it names them as two roots. */
function aGroup(): { dir: string; config: string } {
	const dir = testTempDir("haibun-verified-");
	execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
	nodeFS.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ steppers: [] }));
	// The repository's store is outside the sources a run reads, as a checkout's ignore file states it.
	nodeFS.writeFileSync(path.join(dir, ".gitignore"), `${path.dirname(RECORDS_STORE_FILE)}/\n`);
	for (const dependency of ["features", "lib"]) nodeFS.mkdirSync(path.join(dir, dependency));
	nodeFS.writeFileSync(path.join(dir, "features/a.feature"), "Feature: a\n");
	nodeFS.writeFileSync(path.join(dir, "lib/a.ts"), "export {};\n");
	return { dir, config: path.join(dir, "config.json") };
}
/** The trace of a feature that read no source, whose steppers don't each declare that their effects stay in the store. */
const UNRECORDED = { sources: {}, used: {}, generated: [], recorded: false };
const specl = { steppers: [] };
/** A level's record as moveActuality writes it, begun at 0 and ended after `ms`. */
const level = (actualityLevel: string, id: string, stepText: string, status: string, ms: number, stated: Record<string, unknown> = {}) => ({
	id,
	stepText,
	actionStatus: status,
	accessLevel: Access.private,
	level: "info",
	actualityLevel,
	generatedAtTime: new Date(0).toISOString(),
	endedAtTime: new Date(ms).toISOString(),
	...stated,
});
/** The cause of each feature of `paths` in a run that read no evidence. */
const requestedFor = (paths: readonly string[]) => Object.fromEntries(paths.map((at) => [at, { kind: CAUSE.requested }]));
/** Records an actuality of features in the actualities file, each by its path and how long it took and reading each source `v` read, whose
 *  own record states the digests `v` read. */
function recordFeatures(v: TVerification, status: string, features: Record<string, number>, featureStatus = status, left: string[] = []) {
	const levels = new Map<string, TStepRecord>([["actuality", level("actuality", "1-0", "tests", status, 9000, digestFields(v.digest))]]);
	const featureResults = Object.entries(features).map(([featurePath, ms], at) => {
		levels.set(`feat-${at + 1}`, level("feature", `1-${at + 1}.0.${at + 1}.0`, featurePath, featureStatus, ms, { path: featurePath }));
		return { path: featurePath, ok: true, steps: { count: 2 }, stepResults: [], pending: [], trace: { ...UNRECORDED, sources: v.digest } };
	});
	return recordActuality(v, { ok: status === RECORDED_STATUS.completed, featureResults } as never, levels, left, requestedFor(Object.keys(features)), (text) => text);
}
/** Writes a run of `config` into the repository's store whose features each ran two steps for the time `features` states of its path, each
 *  ending as `featureStatus`, and whose actuality ended as `status`. */
const ranFeatures = (v: TVerification, config: string, status: TFeatureRun["status"], features: Record<string, number>, featureStatus = status) =>
	recordRun(
		v,
		config,
		status,
		Object.entries(features).map(([at, tookMs]) => ({ path: at, status: featureStatus, steps: 2, tookMs })),
	);
/** The outcome a later run reads from the group's last actuality, and the features a run given --once runs again, as the cli reads them. */
const outcomeAgainst = (v: TVerification) => {
	const evidence = evidenceAgainst(v);
	return evidence === undefined ? undefined : outcomeOf(evidence);
};
const planAgainst = (v: TVerification) => {
	const evidence = evidenceAgainst(v);
	return evidence === undefined ? undefined : planOf(evidence);
};
const actualitiesIn = (dir: string) => JSON.parse(nodeFS.readFileSync(path.join(dir, ACTUALITIES_FILE), "utf-8"));

describe("how a group last ran against its state", () => {
	it("doesn't return an actuality until one is recorded, returns it while every dependency holds its digest, and doesn't return it once any changes", async () => {
		const { dir, config } = aGroup();
		const twoRoots = { specl: { steppers: [], dependsOn: ["lib"] }, bases: [path.join(dir, "features")] };
		const before = await verifiedIn(dir, config, twoRoots);
		expect(outcomeAgainst(before)).toBeUndefined();
		await ranFeatures(before, config, STATUS.completed, { "/features/a.feature": 1000 });
		expect(outcomeAgainst(await verifiedIn(dir, config, twoRoots)), "every dependency holds the digest it held, so --once skips the group").toBe(RECORDED_STATUS.completed);
		expect(lastResultsAgainst(await verifiedIn(dir, config, twoRoots)), "the skip states each feature's last result").toEqual([
			{ path: "/features/a.feature", status: RECORDED_STATUS.completed, steps: 2, tookMs: 1000 },
		]);
		nodeFS.appendFileSync(path.join(dir, "lib/a.ts"), "// changed\n");
		const now = await verifiedIn(dir, config, twoRoots);
		expect(now.digest.features, "the features hold their digest").toBe(before.digest.features);
		expect(outcomeAgainst(now), "a change to the library alone reruns the group").toBeUndefined();
	});

	it("records a failure as an actuality against the state, so InstanceStepper refuses a second run over unchanged features", async () => {
		const { dir, config } = aGroup();
		await ranFeatures(await verifiedIn(dir, config), config, STATUS.failed, { "/features/a.feature": 1000 });
		expect(outcomeAgainst(await verifiedIn(dir, config))).toBe(RECORDED_STATUS.failed);
	});

	it("doesn't return a pass that left a feature untested, since that actuality didn't check the feature", async () => {
		const { dir, config } = aGroup();
		await ranFeatures(await verifiedIn(dir, config), config, STATUS.completed, { "/features/a.feature": 1000 }, STATUS.untested);
		expect(outcomeAgainst(await verifiedIn(dir, config))).toBeUndefined();
	});

	it("obscures secret and deployment values in actuality and feature error text before writing", async () => {
		const { dir, config } = aGroup();
		const v = await verifiedIn(dir, config);
		const url = "https://private.example/apps/haibun";
		const secret = "nc-pass-secret";
		const levels = new Map<string, TStepRecord>([
			["actuality", level("actuality", "1-0", "tests", RECORDED_STATUS.failed, 9000, { ...digestFields(v.digest), error: `get ${url} failed with ${secret}` })],
			["feat-1", level("feature", "1-1.0.1.0", "/features/a.feature", RECORDED_STATUS.failed, 1000, { path: "/features/a.feature", error: `post ${url} failed` })],
		]);
		const featureResults = [{ path: "/features/a.feature", ok: false, steps: { count: 1 }, stepResults: [], pending: [], trace: { ...UNRECORDED, sources: v.digest } }];
		recordActuality(v, { ok: false, featureResults } as never, levels, [], requestedFor(["/features/a.feature"]), (text) => obscuredText(text, [url, secret]));
		const written = JSON.stringify(actualitiesIn(dir));
		expect(written).not.toContain(url);
		expect(written).not.toContain(secret);
		expect(written).toContain(OBSCURED_VALUE);
	});

	it("plans from each feature's source and the dependencies it read, while reads are unrecorded, so one change runs each feature in order", async () => {
		const { dir, config } = aGroup();
		nodeFS.writeFileSync(path.join(dir, "features/b.feature"), "Feature: b\n");
		const [a, b, c] = ["/features/a.feature", "/features/b.feature", "/features/c.feature"];
		const first = await verifiedIn(dir, config);
		expect(planAgainst(first), "an actuality yet to be recorded leaves the plan unset, so every feature runs").toBeUndefined();
		await ranFeatures(first, config, STATUS.completed, { [a]: 1000, [b]: 2000 });
		const unchanged = await verifiedIn(dir, config);
		expect(planAgainst(unchanged)).toEqual([]);
		expect(outcomeAgainst(unchanged)).toBe(RECORDED_STATUS.completed);
		nodeFS.appendFileSync(path.join(dir, "features/b.feature"), "# changed\n");
		const changed = await verifiedIn(dir, config);
		expect(changed.digest, "the state of the bases leaves the feature files out").toEqual(unchanged.digest);
		expect(planAgainst(changed), "a feature before the changed one may have written what it reads, and the store may have lost it").toMatchObject([
			{ path: a, cause: { kind: CAUSE.provides, of: b } },
			{ path: b, cause: { kind: CAUSE.source, of: b } },
		]);
		expect(outcomeAgainst(changed), "InstanceStepper reads a change as a reason to run").toBeUndefined();
		nodeFS.writeFileSync(path.join(dir, "features/c.feature"), "Feature: c\n");
		expect(
			(planAgainst(await verifiedIn(dir, config)) ?? []).map(({ path: at }) => at),
			"a feature added runs after the features it may read from",
		).toEqual([a, b, c]);
		expect(planAgainst(await verifiedIn(dir, config, { filter: ["a"] })), "a filter keeps the plan to its own actuality").toBeUndefined();
	});

	it("keeps the line of each feature a plan left unrun, in its place, and writes the rest", async () => {
		const { dir, config } = aGroup();
		nodeFS.writeFileSync(path.join(dir, "features/b.feature"), "Feature: b\n");
		const [a, b] = ["/features/a.feature", "/features/b.feature"];
		recordFeatures(await verifiedIn(dir, config), RECORDED_STATUS.completed, { [a]: 1000, [b]: 2000 });
		const v = await verifiedIn(dir, config);
		recordFeatures(v, RECORDED_STATUS.completed, { [b]: 3000 }, RECORDED_STATUS.completed, [a]);
		const features: Record<string, { tookMs: number }> = actualitiesIn(dir)[machineKey()][v.conditions].features;
		expect(Object.entries(features).map(([at, { tookMs }]) => [at, tookMs])).toEqual([
			[a, 1000],
			[b, 3000],
		]);
		recordFeatures(v, RECORDED_STATUS.completed, { [b]: 4000 });
		expect(Object.keys(actualitiesIn(dir)[machineKey()][v.conditions].features), "a feature the plan didn't leave, and that didn't run, drops out").toEqual([b]);
	});

	it("keeps a separate actuality for each way of running the group: other module options, another filter, a policy or added steppers each key a separate actuality", async () => {
		const { dir, config } = aGroup();
		const plain = await verifiedIn(dir, config);
		const others = [
			{ moduleOptions: { WEBSERVER_PORT: "8300" } },
			{ filter: ["a"] },
			{ policy: { place: "local", dirFilters: [{ dir: "smoke", access: "r" }] } as never },
			{ withSteppers: ["debugger-stepper"] },
		];
		await ranFeatures(plain, config, STATUS.completed, { "/features/a.feature": 1000 });
		for (const other of others) expect(outcomeAgainst(await verifiedIn(dir, config, other))).toBeUndefined();
		expect(outcomeAgainst(await verifiedIn(dir, config))).toBe(RECORDED_STATUS.completed);
	});

	it("gives one key to actualities that differ only in options that don't change what runs", () => {
		const c = (options: Record<string, unknown>) => actualityConditions({ configPath: "c.json", specl, bases: ["."], cwd: ".", filter: [], options, moduleOptions: {} });
		expect(c({ KEY: "1", STAY: "always", ONCE: true, NDJSON: true, DEST: "d" }), "a supervised run writes its events and reads the record a run from a terminal wrote").toBe(
			c({ KEY: "2", DEST: "d" }),
		);
		expect(c({ DEST: "d" })).not.toBe(c({ DEST: "e" }));
	});

	it("clears in the store the source of the named features in each actuality of the config, every digest without a name, and the last actuality's digests", async () => {
		const { dir, config } = aGroup();
		for (const name of ["one", "two"]) nodeFS.writeFileSync(path.join(dir, `features/${name}.feature`), `Feature: ${name}\n`);
		const [a, b] = ["/features/one.feature", "/features/two.feature"];
		const [whole, filtered] = [await verifiedIn(dir, config), await verifiedIn(dir, config, { filter: ["two"] })];
		for (const v of [whole, filtered]) await ranFeatures(v, config, STATUS.completed, { [a]: 1000, [b]: 1000 });
		await forgetOutcomes(cliPorts(), dir, "one");
		expect(planAgainst(await verifiedIn(dir, config))?.[0], "one runs again for its source").toMatchObject({ path: a, cause: { kind: CAUSE.source, of: a, was: null } });
		expect(
			planAgainst(await verifiedIn(dir, config))?.map(({ path: at }) => at),
			"two runs after one, which may have written what it reads, and the feature no actuality ran runs last",
		).toEqual([a, b, "/features/a.feature"]);
		expect(outcomeAgainst(await verifiedIn(dir, config, { filter: ["two"] })), "two's actuality reads one's trace too").toBeUndefined();
		await forgetOutcomes(cliPorts(), dir);
		expect(evidenceAgainst(await verifiedIn(dir, config)), "without a name, every feature runs again").toBeUndefined();
		await ranFeatures(filtered, config, STATUS.completed, { [b]: 1000 });
		await forgetOutcome(cliPorts(), filtered);
		expect(
			evidenceAgainst(await verifiedIn(dir, config, { filter: ["two"] })),
			"an actuality whose dependencies changed while it ran isn't evidence about the state",
		).toBeUndefined();
	});

	it("reads no evidence from a checkout without a store, and reads the store without writing it", async () => {
		const { dir, config } = aGroup();
		const v = await verifiedIn(dir, config);
		expect(v.recorded).toBeUndefined();
		expect(nodeFS.existsSync(v.store), "a read of the evidence leaves no store").toBe(false);
		await forgetOutcomes(cliPorts(), dir);
		expect(nodeFS.existsSync(v.store), "a checkout without a store holds no evidence to clear").toBe(false);
	});

	it("doesn't verify a group outside a git repository against a state", async () => {
		const dir = testTempDir("haibun-norepo-");
		nodeFS.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ steppers: [] }));
		expect(await verificationOf(conditionsOf(dir, path.join(dir, "config.json")))).toBeUndefined();
	});
});

describe("how long a group's features took", () => {
	it("holds the lines of an actuality's own record with its digests and of its features with their steps and sources under this machine, each duration in tenths of a second", async () => {
		const { dir, config } = aGroup();
		const v = await verifiedIn(dir, config);
		recordFeatures(v, RECORDED_STATUS.completed, { "/features/a.feature": 1234 });
		expect(actualitiesIn(dir)[machineKey()][v.conditions]).toEqual({
			filter: "",
			writes: [],
			external: {},
			actuality: { text: ".", status: RECORDED_STATUS.completed, tookMs: 9000, digest: v.digest },
			features: {
				"/features/a.feature": {
					text: "/features/a.feature",
					status: RECORDED_STATUS.completed,
					tookMs: 1200,
					steps: 2,
					cause: { kind: CAUSE.requested },
					digest: { [FEATURE_SOURCE]: v.sources["/features/a.feature"] },
					...UNRECORDED,
					sources: v.digest,
				},
			},
		});
	});

	it("holds the paths its config's writes and clears state, by path from the repository's top, and refuses an entry that states none", async () => {
		const { dir, config } = aGroup();
		const v = await verifiedIn(dir, config, { specl: { steppers: [], writes: ["build/out"], clears: ["capture/profile"] } });
		expect(v.writes, "the config's writes and clears, each by its path from the repository's top").toEqual(["build/out", "capture/profile"]);
		recordFeatures(v, RECORDED_STATUS.completed, { "/features/a.feature": 1000 });
		expect(actualitiesIn(dir)[machineKey()][v.conditions].writes).toEqual(["build/out", "capture/profile"]);
		const withoutWrites = { ...actualitiesIn(dir)[machineKey()][v.conditions] } as Record<string, unknown>;
		delete withoutWrites.writes;
		const refused = ActualityFileWithSchema.safeParse({ [v.machine]: { [v.conditions]: withoutWrites } });
		expect(refused.success, "an entry written before an actuality stated what its config writes isn't evidence").toBe(false);
		expect(refused.success ? [] : refused.error.issues.map(({ path }) => path.join("."))).toContain(`${v.machine}.${v.conditions}.writes`);
	});

	it("is the same file for the same group checked out at another directory, its paths relative to the repository's top", async () => {
		const [one, other] = [aGroup(), aGroup()];
		const [first, second] = [await verifiedIn(one.dir, one.config), await verifiedIn(other.dir, other.config, { cwd: path.dirname(other.dir), bases: [path.basename(other.dir)] })];
		for (const v of [first, second]) recordFeatures(v, RECORDED_STATUS.completed, { "/features/a.feature": 1000 });
		expect(nodeFS.readFileSync(path.join(other.dir, ACTUALITIES_FILE), "utf-8")).toBe(nodeFS.readFileSync(path.join(one.dir, ACTUALITIES_FILE), "utf-8"));
	});

	it("names the class of machine by its processor, core count, architecture and platform, and doesn't include the host name", () => {
		const key = machineKey();
		expect([key.includes(os.platform()), key.includes(os.arch()), key.includes(`${os.cpus().length}x`), key.includes(os.hostname().toLowerCase())]).toEqual([
			true,
			true,
			true,
			false,
		]);
	});

	it("is read whole while it is written, and a write that stops partway leaves it as it was", async () => {
		// Runs of one group read and write the file at once, and a run that read it while another wrote it read it half written.
		const { dir, config } = aGroup();
		const v = await verifiedIn(dir, config);
		recordFeatures(v, RECORDED_STATUS.completed, { "/features/a.feature": 1000 });
		const before = nodeFS.readFileSync(path.join(dir, ACTUALITIES_FILE), "utf-8");
		const write = nodeFS.writeFileSync;
		const stopped = vi.spyOn(nodeFS, "writeFileSync").mockImplementation((file, contents) => {
			write(file, String(contents).slice(0, 10));
			throw new Error("the write stopped partway");
		});
		expect(() => recordFeatures(v, RECORDED_STATUS.failed, { "/features/a.feature": 2000 })).toThrow("the write stopped partway");
		stopped.mockRestore();
		expect(nodeFS.readFileSync(path.join(dir, ACTUALITIES_FILE), "utf-8")).toBe(before);
	});

	it("refuses an actualities file that doesn't hold actualities by machine and conditions, since replacing it would lose them", async () => {
		const { dir, config } = aGroup();
		nodeFS.writeFileSync(path.join(dir, ACTUALITIES_FILE), JSON.stringify({ [machineKey()]: { features: {} } }));
		const v = await verifiedIn(dir, config);
		expect(() => recordFeatures(v, RECORDED_STATUS.completed, { "/a.feature": 100 })).toThrow(ACTUALITIES_FILE_INVALID);
	});
});

describe("an entry written before its features stated their traces", () => {
	it("is refused with its remedy by the one schema that reads the file, where a looser reader dropped it with a warning", async () => {
		const { dir, config } = aGroup();
		const v = await verifiedIn(dir, config);
		const file = path.join(dir, ACTUALITIES_FILE);
		const feature = { text: "a", status: RECORDED_STATUS.completed, tookMs: 1, steps: 2 };
		nodeFS.writeFileSync(
			file,
			JSON.stringify({
				[v.machine]: { [v.conditions]: { filter: "", actuality: { text: "tests", status: RECORDED_STATUS.completed, tookMs: 1 }, features: { "/a.feature": feature } } },
			}),
		);
		const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		expect(() => recordFeatures(v, RECORDED_STATUS.completed, { "/a.feature": 100 })).toThrow(
			expect.objectContaining({ message: expect.stringContaining(`${ACTUALITIES_FILE_INVALID}: `) }),
		);
		expect(() => recordFeatures(v, RECORDED_STATUS.completed, { "/a.feature": 100 })).toThrow(ACTUALITIES_FILE_REMEDY);
		expect(warned, "the entry isn't read as missing evidence").not.toHaveBeenCalled();
		warned.mockRestore();
	});
});

describe("the key of an actuality's conditions", () => {
	it("is the same for a run whose ports move by an offset, since the ports don't change what it runs or reports", () => {
		const conditions = { configPath: "tests/config.json", specl, bases: [], cwd: "/", filter: [], options: {}, moduleOptions: {} };
		expect(actualityConditions({ ...conditions, options: { PORT_OFFSET: 4000 } })).toBe(actualityConditions(conditions));
	});
});

describe("how two branches' actualities files merge", () => {
	/** An entry of a group under its conditions: a feature that took `ms`, and the digest of the state it read where it states one. */
	type TFile = Parameters<typeof mergeActualities>[0];
	const entry = (ms: number, digest?: string): TFile[string][string] => ({
		filter: "",
		writes: [],
		external: {},
		actuality: { text: "tests", status: RECORDED_STATUS.completed, tookMs: ms, ...(digest === undefined ? {} : { digest: { tests: digest } }) },
		features: { "/a.feature": { text: "a", status: RECORDED_STATUS.completed, tookMs: ms, steps: 2, cause: { kind: CAUSE.requested }, ...UNRECORDED } },
	});
	const file = (entries: TFile[string]): TFile => ({ m: entries });

	it("takes the entry one branch changed, an entry each branch added, and the entry both branches changed alike", () => {
		const base = file({ a: entry(100, "a0"), b: entry(100, "b0"), c: entry(100, "c0") });
		const current = file({ a: entry(200, "a1"), b: entry(100, "b0"), c: entry(300, "c1"), d: entry(100, "d") });
		const other = file({ a: entry(100, "a0"), b: entry(400, "b1"), c: entry(300, "c1"), e: entry(100, "e") });
		expect(mergeActualities(base, current, other)).toEqual(file({ a: entry(200, "a1"), b: entry(400, "b1"), c: entry(300, "c1"), d: entry(100, "d"), e: entry(100, "e") }));
	});

	it("keeps the current branch's durations without a digest where both branches changed an entry differently, so the merged state runs again", () => {
		const merged = mergeActualities(file({ a: entry(100, "a0") }), file({ a: entry(200, "a1") }), file({ a: entry(300, "a2") }));
		expect(merged).toEqual(file({ a: entry(200) }));
	});

	it("drops an entry one branch removed and the other branch didn't change, and a machine only the base held", () => {
		const base = { ...file({ a: entry(100, "a0"), b: entry(100, "b0") }), gone: { a: entry(100, "a0") } };
		expect(mergeActualities(base, file({ b: entry(100, "b0") }), file({ a: entry(100, "a0"), b: entry(100, "b0") }))).toEqual(file({ b: entry(100, "b0") }));
	});

	it("refuses a file whose level states a status outside the status words, or a digest that isn't a digest by name", () => {
		const dir = testTempDir("haibun-refused-");
		const [base, current, other] = [path.join(dir, "base"), path.join(dir, "current"), path.join(dir, "other")];
		nodeFS.writeFileSync(base, "");
		nodeFS.writeFileSync(other, JSON.stringify(file({ a: entry(100, "a") })));
		const valid = entry(100, "a");
		const refused: [Record<string, unknown>, RegExp][] = [
			[{ ...valid.actuality, status: "maybe" }, /status/],
			[{ ...valid.actuality, digest: { tests: 7 } }, /digest/],
		];
		for (const [actuality, field] of refused) {
			nodeFS.writeFileSync(current, JSON.stringify({ m: { a: { ...valid, actuality } } }));
			expect(() => mergeActualityFiles(base, current, other)).toThrow(field);
		}
	});

	it("writes the merge over the current branch's file in the file's sorted form, and reads an empty base as git passes a file both branches added", () => {
		const dir = testTempDir("haibun-merge-");
		const [base, current, other] = [path.join(dir, "base"), path.join(dir, "current"), path.join(dir, "other")];
		nodeFS.writeFileSync(base, "");
		nodeFS.writeFileSync(current, JSON.stringify(file({ b: entry(100, "b") })));
		nodeFS.writeFileSync(other, JSON.stringify(file({ a: entry(100, "a") })));
		mergeActualityFiles(base, current, other);
		expect(Object.keys(JSON.parse(nodeFS.readFileSync(current, "utf-8")).m), "the entries are in sorted order").toEqual(["a", "b"]);
	});

	it("strips a top-level $schema on read, preserves existing $schema through git's temp-file merge, and matches haibun-cli-actualities.schema.json", async () => {
		const dir = testTempDir("haibun-schema-actualities-");
		nodeFS.mkdirSync(path.join(dir, "node_modules/@haibun/cli"), { recursive: true });
		nodeFS.writeFileSync(path.join(dir, "node_modules/@haibun/cli/haibun-cli-actualities.schema.json"), "{}\n");
		const [base, current, other] = [path.join(dir, "base"), path.join(dir, "current"), path.join(dir, "other")];
		const subdirSchema = "../node_modules/@haibun/cli/haibun-cli-actualities.schema.json";
		nodeFS.writeFileSync(base, "");
		nodeFS.writeFileSync(current, JSON.stringify({ $schema: subdirSchema, m: { b: entry(100, "b") } }));
		nodeFS.writeFileSync(other, JSON.stringify({ $schema: "./other-schema.json", m: { a: entry(100, "a") } }));
		mergeActualityFiles(base, current, other);
		const mergedFromCurrent = JSON.parse(nodeFS.readFileSync(current, "utf-8"));
		expect(mergedFromCurrent.$schema).toBe(subdirSchema);
		expect(Object.keys(mergedFromCurrent.m)).toEqual(["a", "b"]);

		nodeFS.writeFileSync(current, JSON.stringify({ m: { b: entry(100, "b") } }));
		nodeFS.writeFileSync(other, JSON.stringify({ $schema: subdirSchema, m: { a: entry(100, "a") } }));
		mergeActualityFiles(base, current, other);
		expect(JSON.parse(nodeFS.readFileSync(current, "utf-8")).$schema).toBe(subdirSchema);

		const schema = `${JSON.stringify(ActualityFileWithSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}\n`;
		await expect(schema).toMatchFileSnapshot("../../haibun-cli-actualities.schema.json");
	});
});

describe("a verification a launcher hands over", () => {
	it("reads back as it was written, and its file is removed once read", () => {
		const dir = testTempDir("haibun-handoff-");
		const v = {
			file: "/a/actualities.json",
			machine: "m",
			conditions: "c",
			filter: "",
			digest: { ".": "d" },
			bases: ".",
			sources: { "/features/a.feature": "s" },
			writes: ["./build/out"],
			external: { "capture/profile": "e" },
			inputs: ["capture/profile"],
			store: "/repo/capture/records.sqlite",
		};
		const file = handOver(v, dir);
		expect(handedOver(file)).toEqual(v);
		expect(nodeFS.existsSync(file)).toBe(false);
	});
});

describe("the directories the steppers keep outside the repository", () => {
	const PROFILE = "capture/profile";
	const profileFile = (dir: string) => path.join(dir, PROFILE, "state");
	const inGroup = () => {
		const group = aGroup();
		nodeFS.mkdirSync(path.join(group.dir, PROFILE), { recursive: true });
		nodeFS.writeFileSync(profileFile(group.dir), "one");
		return group;
	};
	const keyOf = (v: TVerification) => Object.keys(v.external)[0] ?? "";

	it("states a directory as a source with a digest of its files, which changes with a file", async () => {
		const { dir, config } = inGroup();
		const before = await verifiedIn(dir, config, { externalDirectories: [PROFILE] });
		expect(Object.values(before.external)).toHaveLength(1);
		expect(before.inputs).toEqual(Object.keys(before.external));
		nodeFS.writeFileSync(profileFile(dir), "changed");
		expect((await verifiedIn(dir, config, { externalDirectories: [PROFILE] })).external).not.toEqual(before.external);
	});

	it("runs each feature again for the directory's key and its old and new digest where a run left it changed", async () => {
		const { dir, config } = inGroup();
		const group = { externalDirectories: [PROFILE] };
		const v = await verifiedIn(dir, config, group);
		await ranFeatures(v, config, STATUS.completed, { "/features/a.feature": 1000 });
		expect(planAgainst(await verifiedIn(dir, config, group)), "a directory as its actuality left it").toEqual([]);
		nodeFS.writeFileSync(profileFile(dir), "changed");
		const [rerun] = planAgainst(await verifiedIn(dir, config, group)) ?? [];
		expect(rerun).toMatchObject({ path: "/features/a.feature", cause: { kind: CAUSE.input, of: keyOf(v), was: v.external[keyOf(v)], now: expect.any(String) } });
		expect(rerun?.cause).toHaveProperty("age");
	});

	it("reads a directory recorded at the actuality's start as the actuality left it once it is recorded again after the actuality", async () => {
		const { dir, config } = inGroup();
		const group = { externalDirectories: [PROFILE] };
		await ranFeatures(await verifiedIn(dir, config, group), config, STATUS.completed, { "/features/a.feature": 1000 });
		nodeFS.writeFileSync(profileFile(dir), "left by the features");
		const after = await verifiedIn(dir, config, group);
		expect(planAgainst(after)).toHaveLength(1);
		await recordExternal(cliPorts(), after);
		const read = await verifiedIn(dir, config, group);
		expect(planAgainst(read)).toEqual([]);
		expect(externalLeftAgainst(read)).toEqual(after.external);
	});

	it("doesn't read a directory the config clears as an input, since its run makes it", async () => {
		const { dir, config } = inGroup();
		const group = { externalDirectories: [PROFILE], specl: { steppers: [], clears: [PROFILE] } };
		await ranFeatures(await verifiedIn(dir, config, group), config, STATUS.completed, { "/features/a.feature": 1000 });
		nodeFS.writeFileSync(profileFile(dir), "changed");
		const now = await verifiedIn(dir, config, group);
		expect(now.inputs).toEqual([]);
		expect(planAgainst(now)).toEqual([]);
		expect(externalLeftAgainst(now), "the entry holds the directory as its actuality started").not.toEqual(now.external);
	});

	it("records each feature's cause in its line", async () => {
		const { dir, config } = aGroup();
		recordFeatures(await verifiedIn(dir, config), RECORDED_STATUS.completed, { "/features/a.feature": 1000 });
		const [entry] = Object.values(Object.values(actualitiesIn(dir))[0] as Record<string, { features: Record<string, { cause: unknown }> }>);
		expect(entry?.features["/features/a.feature"]?.cause).toEqual({ kind: CAUSE.requested });
	});
});
