// Tests the one trace the repository's store keeps of each feature of a config: a later record of a feature with a trace removes the trace of each earlier one.
import nodeFS from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OUTSIDE_STORE, type TEndedTrace } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { calledOf, formatRecordName, parseRecordName, SEQ_PATH_EDGE, SEQ_PATH_FIELD, stepLine } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { EVENT_TYPE, RECORDED_STATUS, STATUS } from "@haibun/core/lib/domains/protocol.js";
import { AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { OUTGOING_EDGE_LIMIT } from "@haibun/core/lib/steps/domains/quad-types.js";
import { referencedIds } from "@haibun/core/lib/records/domains/unit.js";
import type { TVerification } from "../adapters/actualities.js";
import { aCheckout, RECORDED_CALL, inStoreOf, recordedIn, recordRun, verifiedIn, type TFeatureRun } from "../test/recorded-runs.js";

const [A, B] = ["/features/a.feature", "/features/b.feature"];
const READS = ["Note", "Note:1", "Note:2", OUTSIDE_STORE];

/** The trace of a feature at `at` that read each key of `READS`, and generated a key. */
const traceOf = (v: TVerification, at: string): TEndedTrace => ({
	sources: v.digest,
	used: Object.fromEntries(READS.map((key) => [key, {}])),
	generated: { [`Made:${at}`]: "content" },
	types: { used: ["Note"], generated: ["Made"] },
	source: v.sources[at],
});

const ran = (v: TVerification, at: string, status: TFeatureRun["status"] = STATUS.completed): TFeatureRun => ({ path: at, status, trace: traceOf(v, at) });

/** The records of `label` the store `v` names holds. */
const recordsOf = (v: TVerification, label: string) => inStoreOf(v, (store) => readUpTo(store, { label, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS));

/** The level records of the features the store `v` names holds, those that state a trace and those that don't. */
async function featureLevels(v: TVerification) {
	const levels = (await recordsOf(v, SEQ_PATH_LABEL)).filter((level) => level[SEQ_PATH_FIELD.actualityLevel] === EVENT_TYPE.feature);
	const traced = levels.filter((level) => level[SEQ_PATH_FIELD.generatedKeys] !== undefined);
	return { traced, superseded: levels.filter((level) => !traced.includes(level)) };
}

describe("the trace the store keeps of a config's feature", () => {
	it("is its latest: three actualities, the second failing, leave the store reads of one, and each earlier record without the keys it generated", async () => {
		const { dir, config } = aCheckout(["features/a.feature", "features/b.feature"]);
		const v = await verifiedIn(dir, config);
		await recordRun(v, config, STATUS.completed, [ran(v, A), ran(v, B)], 1000);
		const afterOne = { reads: (await recordsOf(v, STORE_READ_LABEL)).length, versions: (await recordsOf(v, SOURCE_VERSION_LABEL)).length };
		expect(afterOne.reads, "each feature's read of each key").toBe(2 * READS.length);
		await recordRun(v, config, STATUS.failed, [ran(v, A, STATUS.failed), ran(v, B)], 2000);
		expect(await recordsOf(v, STORE_READ_LABEL), "a failing feature's record supersedes the passing one before it").toHaveLength(afterOne.reads);
		await recordRun(v, config, STATUS.completed, [ran(v, A), ran(v, B)], 3000);
		expect(await recordsOf(v, STORE_READ_LABEL), "the store reads after three actualities").toHaveLength(afterOne.reads);
		const { traced, superseded } = await featureLevels(v);
		expect(traced.map((level) => level[SEQ_PATH_FIELD.generatedKeys]).sort(), "the latest record of each feature states what it generated").toEqual(
			[A, B].map((at) => JSON.stringify({ [`Made:${at}`]: "content" })),
		);
		expect(superseded, "the two earlier records of each feature").toHaveLength(4);
		expect(
			superseded.filter((level) => level[SEQ_PATH_FIELD.generatedKeys] !== undefined),
			"an earlier record states no generated keys",
		).toEqual([]);
		expect(
			superseded.filter((level) => referencedIds(level[SEQ_PATH_EDGE.used]).length === 0),
			"an earlier record keeps the versions it used",
		).toEqual([]);
		expect(await recordsOf(v, SOURCE_VERSION_LABEL), "the source versions").toHaveLength(afterOne.versions);
		expect(await recordsOf(v, EARL_LABEL.assertion), "the assertion of each feature of each actuality").toHaveLength(6);
		const evidence = await recordedIn(v);
		expect(
			evidence?.features.map(({ trace }) => ({ path: trace.path, used: Object.keys(trace.used).sort() })),
			"the evidence states the latest traces",
		).toEqual([
			{ path: A, used: READS },
			{ path: B, used: READS },
		]);
	});

	it("reads back whole where a feature read more keys than one page of records holds", { timeout: 60_000 }, async () => {
		const { dir, config } = aCheckout(["features/a.feature"]);
		const v = await verifiedIn(dir, config);
		const used = Object.fromEntries(Array.from({ length: MAX_PAGE_ROWS + 1 }, (_, at) => [`Note:${at}`, { [B]: `digest-${at}` }]));
		await recordRun(v, config, STATUS.completed, [{ path: A, status: STATUS.completed, trace: { ...traceOf(v, A), used } }], 1000);
		expect((await recordedIn(v))?.features[0]?.trace.used).toEqual(used);
	});

	it("states each source where a feature used more of them than a page states of a record's edges, and is superseded as any other", async () => {
		const { dir, config } = aCheckout(["features/a.feature"]);
		const v = await verifiedIn(dir, config);
		const sources = Object.fromEntries(Array.from({ length: OUTGOING_EDGE_LIMIT + 1 }, (_, at) => [`bundle ${at}`, `digest-${at}`]));
		const wide: TFeatureRun = { ...ran(v, A), trace: { ...traceOf(v, A), sources } };
		await recordRun(v, config, STATUS.completed, [wide], 1000);
		await recordRun(v, config, STATUS.completed, [wide], 2000);
		const [feature] = (await recordedIn(v))?.features ?? [];
		expect({ source: feature?.trace.source, sources: feature?.trace.sources }).toEqual({ source: v.sources[A], sources });
		expect(await recordsOf(v, STORE_READ_LABEL), "the reads of the later record alone").toHaveLength(READS.length);
	});

	it("is superseded by a run under other conditions, whose evidence then states no trace of the feature, and isn't by another config's feature at the same path", async () => {
		const { dir, config } = aCheckout(["features/a.feature", "features/b.feature"]);
		const other = path.join(dir, "config-other.json");
		nodeFS.writeFileSync(other, JSON.stringify({ steppers: [] }));
		const v = await verifiedIn(dir, config);
		const ofOther = await verifiedIn(dir, other);
		await recordRun(ofOther, other, STATUS.completed, [ran(ofOther, A)], 1000);
		await recordRun(v, config, STATUS.completed, [ran(v, A), ran(v, B)], 2000);
		const filtered = await verifiedIn(dir, config, { filter: ["a"] });
		await recordRun(filtered, config, STATUS.completed, [ran(filtered, A)], 3000);
		expect(await recordsOf(v, STORE_READ_LABEL), "the reads of a under the filter, of b, and of the other config's a").toHaveLength(3 * READS.length);
		expect(
			(await recordedIn(v))?.features.map(({ trace }) => trace.path),
			"the unfiltered conditions hold b's trace alone, so a runs again",
		).toEqual([B]);
		expect(
			(await recordedIn(filtered))?.features.map(({ trace }) => trace.path),
			"the filtered conditions hold a's trace",
		).toEqual([A]);
		expect(
			(await recordedIn(ofOther))?.features.map(({ trace }) => trace.path),
			"the other config holds its own trace of a",
		).toEqual([A]);
	});

	it("is one of a file that holds several features: what each read and wrote, and passed where each did", async () => {
		const { dir, config } = aCheckout(["features/a.feature", "features/b.feature"]);
		const v = await verifiedIn(dir, config);
		const run = (used: TEndedTrace["used"], generated: TEndedTrace["generated"], types: TEndedTrace["types"], status: TFeatureRun["status"] = STATUS.completed): TFeatureRun => ({
			path: A,
			status,
			steps: 2,
			trace: { ...traceOf(v, A), used: { [OUTSIDE_STORE]: {}, ...used }, generated, types },
		});
		const first = run({ Note: { [B]: "b1" } }, { Memo: "m1" }, { used: ["Note", "Own"], generated: ["Memo"] });
		await recordRun(
			v,
			config,
			STATUS.completed,
			[first, run({ Note: { [B]: "b1", [A]: "own" }, Folder: {} }, { Memo: "m2", Page: "p1" }, { used: ["Folder", "Note"], generated: ["Memo", "Page"] })],
			1000,
		);
		const [file, ...more] = (await recordedIn(v))?.features ?? [];
		expect(more).toEqual([]);
		expect(file?.trace).toMatchObject({ passed: true, used: { [OUTSIDE_STORE]: {}, Note: { [B]: "b1" }, Folder: {} }, generated: { Memo: "m2", Page: "p1" } });
		expect(file?.trace.types).toEqual({ used: ["Folder", "Note", "Own"], generated: ["Memo", "Page"] });
		expect(file?.steps).toBe(4);
		await recordRun(v, config, STATUS.failed, [first, run({}, {}, { used: [], generated: [] }, STATUS.failed)], 2000);
		expect((await recordedIn(v))?.features.map(({ trace, status }) => [trace.passed, status])).toEqual([[false, RECORDED_STATUS.failed]]);
	});

	it("holds the record of the line a feature failed at, part of the record that holds the line, and none of a line that completed", async () => {
		const { dir, config } = aCheckout(["features/a.feature"]);
		const v = await verifiedIn(dir, config);
		const why = "answer is ready, not other";
		await recordRun(v, config, STATUS.failed, [{ ...ran(v, A, STATUS.failed), steps: 3, failed: why }], 1000);
		const lines = (await recordsOf(v, SEQ_PATH_LABEL)).filter((level) => level[SEQ_PATH_FIELD.actualityLevel] === EVENT_TYPE.step);
		expect(lines.map(stepLine), "the line's text, how it ended and when").toEqual([
			{
				text: "step 3",
				called: calledOf(RECORDED_CALL.stepperName, RECORDED_CALL.actionName),
				status: RECORDED_STATUS.failed,
				error: why,
				began: new Date(1006).toISOString(),
				ended: new Date(1007).toISOString(),
				tookMs: 1,
			},
		]);
		const [line] = lines;
		const name = parseRecordName(String(line?.[SEQ_PATH_FIELD.id]));
		expect(name?.path, "its id names its seqPath").toEqual([0, 1, 1, 3]);
		expect(line?.[SEQ_PATH_EDGE.isPartOf], "the record of its scenario").toBe(formatRecordName({ actuality: String(name?.actuality), path: [0, 1, 1] }));
	});
});
