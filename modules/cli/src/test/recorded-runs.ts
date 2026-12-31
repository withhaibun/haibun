/**
 * Writes the records of a run of a config into its repository's store as a run writes them: the config as the test subject, then the
 * record of each level its events move, with each feature's trace, so a test states the evidence a later run reads.
 */
import { TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
import { resolveSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { randomInt } from "node:crypto";
import { EVENT_KIND, EVENT_TYPE, LIFECYCLE_STAGE, STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { OUTSIDE_STORE, type TEndedTrace, type TUntested } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { execFileSync } from "node:child_process";
import nodeFS from "node:fs";
import path from "node:path";
import { gitEnv } from "@haibun/core/lib/adapters/listed-files.js";
import { RECORDS_STORE_FILE } from "@haibun/core/lib/records/domains/suite.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { selectedOf, type TVerification, type verificationOf } from "../adapters/actualities.js";
import type { TSettingText } from "@haibun/core/lib/domains/base-options.js";
import { evidenceStoreOver, RecordedEvidence } from "@haibun/core/lib/actuality/pipelines/recorded-evidence.js";
import type { TRecordedEvidence } from "@haibun/core/lib/actuality/domains/recorded-evidence.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { verifiedWithEvidence } from "../pipelines/group-evidence.js";
import { cliPorts, supervisorPorts } from "../root.js";
import { emptyOutcome, emptyRead, readRunEvent } from "../pipelines/run-outcome.js";
import { RunRecording, verifiedFields } from "../pipelines/run-records.js";
import { NO_TYPES } from "@haibun/core/lib/test/reached-types.js";

/** Creates a git checkout of a config that loads no steppers and holds a file of each feature of `features`, by its path from the checkout,
 *  and ignores its store of records, as a checkout that holds a config does. */
export function aCheckout(features: readonly string[]): { dir: string; config: string } {
	const dir = testTempDir("haibun-checkout-");
	execFileSync("git", ["init", "-q"], { cwd: dir, env: gitEnv() });
	nodeFS.writeFileSync(path.join(dir, ".gitignore"), `${path.dirname(RECORDS_STORE_FILE)}/\n`);
	const config = path.join(dir, "config.json");
	nodeFS.writeFileSync(config, JSON.stringify({ steppers: [] }));
	for (const at of features) {
		nodeFS.mkdirSync(path.dirname(path.join(dir, at)), { recursive: true });
		nodeFS.writeFileSync(path.join(dir, at), `Feature: ${path.basename(at)}\n`);
	}
	return { dir, config };
}

/** Each setting's value as it is stated, for conditions whose steppers declare no secret. */
export const asStated: TSettingText = (_, value) => value;

/** The conditions of a run of the config `config` from its directory `dir`, without options or a filter, with `more` in their place. */
export const conditionsOf = (dir: string, config: string, more: Partial<Parameters<typeof verificationOf>[0]> = {}) => ({
	configPath: config,
	specl: { steppers: [] },
	bases: [dir],
	cwd: dir,
	filter: [],
	options: {},
	moduleOptions: {},
	environment: {},
	externalDirectories: [],
	settingText: asStated,
	...more,
});

/** Returns the verification of a run of `config` from `dir` under `conditionsOf` those conditions, with what the store holds of them: `ownEvidence`
 *  where it is given, as a process that records the runs it starts holds them, else the repository's store. */
export async function verifiedIn(dir: string, config: string, more: Partial<Parameters<typeof verificationOf>[0]> = {}, ownEvidence?: IQuadStore): Promise<TVerification> {
	const v = await verifiedWithEvidence({ ...cliPorts(), ownEvidence }, false, conditionsOf(dir, config, more));
	if (v === undefined) throw new Error(`${dir} doesn't have a readable state`);
	return v;
}

/** How a feature of a recorded run ended: its path, its status, the steps that ended within it, why its last step failed where that step did, how long it took in milliseconds, and its
 *  trace and why it was left untested, where it states them. A feature without a stated trace read each dependency and its own file at
 *  the digests the verification read, and left something outside the store. */
export type TFeatureRun = {
	path: string;
	status: typeof STATUS.completed | typeof STATUS.failed | typeof STATUS.untested;
	steps?: number;
	failed?: string;
	tookMs?: number;
	trace?: TEndedTrace;
	untested?: TUntested;
};

/** The trace of a feature that read each dependency `v` read and its own file at the digest `v` read of it, and what each of `earlier` left outside the store, where it left something too. */
const readsState = (v: TVerification, at: string, earlier: readonly TFeatureRun[]): TEndedTrace => ({
	sources: v.digest,
	used: { [OUTSIDE_STORE]: Object.fromEntries(earlier.map(({ path }) => [path, path])) },
	generated: { [OUTSIDE_STORE]: at },
	types: NO_TYPES,
	source: v.sources[at],
});

/** The bound of the number that keys a recorded run, as the time a process began keys its actuality. */
const MAX_KEY = 2 ** 47;

/** The step each line of a recorded run called. */
export const RECORDED_CALL = { stepperName: "TestStepper", actionName: "act" };

/** The lifecycle events of a run that starts at `began`, runs `features` in order and ends as `status`, each a millisecond after the last. */
function runEvents(v: TVerification, status: string, features: readonly TFeatureRun[], began: number): Record<string, unknown>[] {
	let at = began;
	const event = (fields: Record<string, unknown>) => ({ kind: EVENT_KIND.lifecycle, timestamp: at++, ...fields });
	const actuality = { id: EVENT_TYPE.actuality, type: EVENT_TYPE.actuality };
	const started = event({ ...actuality, stage: LIFECYCLE_STAGE.start, status: STATUS.running, in: v.bases });
	const ran = features.flatMap(({ path, status: ended, steps = 0, failed, tookMs, trace: stated, untested }, n) => {
		const trace = stated ?? readsState(v, path, features.slice(0, n));
		const feature = { id: `feat-${n + 1}`, type: EVENT_TYPE.feature, featurePath: path, featureName: path };
		const step = (k: number, stage: string) => ({
			id: `0.${n + 1}.1.${k + 1}`,
			type: EVENT_TYPE.step,
			...RECORDED_CALL,
			in: `step ${k + 1}`,
			stage,
			...(stage === LIFECYCLE_STAGE.start
				? { status: STATUS.running }
				: failed !== undefined && k === steps - 1
					? { status: STATUS.failed, verdict: VERDICT.refuted, error: failed }
					: { status: STATUS.completed, verdict: VERDICT.proved }),
		});
		const begun = event({ ...feature, stage: LIFECYCLE_STAGE.start, status: STATUS.running });
		const within = Array.from({ length: steps }, (_, k) => [event(step(k, LIFECYCLE_STAGE.start)), event(step(k, LIFECYCLE_STAGE.end))]).flat();
		if (tookMs !== undefined) at = Number(begun.timestamp) + tookMs;
		return [begun, ...within, event({ ...feature, stage: LIFECYCLE_STAGE.end, status: ended, trace, ...(untested === undefined ? {} : { untested }) })];
	});
	return [started, ...ran, event({ ...actuality, stage: LIFECYCLE_STAGE.end, status })];
}

/** Writes a run of the config file `config` against `v` into the store `v` names, which starts at `began` (a time in milliseconds), runs
 *  `features` in order and ends as `status`. Returns the time it ended, which its evidence states as its age. */
export const recordRun = (v: TVerification, config: string, status: string, features: readonly TFeatureRun[], began = Date.now()): Promise<number> =>
	inStoreOf(v, (store) => recordRunIn(store, v, config, status, features, began));

/** Writes a run of the config file `config` against `v` into `store`, as recordRun writes it into the store `v` names. */
export async function recordRunIn(store: IQuadStore, v: TVerification, config: string, status: string, features: readonly TFeatureRun[], began = Date.now()): Promise<number> {
	const subject = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config);
	const naming = { key: String(randomInt(MAX_KEY)), hostId: 0 };
	const events = runEvents(v, status, features, began);
	const ended = Number(events.at(-1)?.timestamp);
	const at = () => new Date(ended).toISOString();
	const recording = new RunRecording(() => store, at, naming, resolveSitePrincipal(), verifiedFields(v, subject), subject);
	recording.writeSubject();
	const outcome = emptyOutcome();
	for (const event of events) {
		const read = emptyRead();
		readRunEvent(outcome, event, read);
		recording.writeRead(read);
	}
	await recording.written;
	return ended;
}

/** Returns the evidence the store `v` names holds of `v`'s conditions, as the next verification reads it, or undefined where it holds none. */
export const recordedIn = (v: TVerification): Promise<TRecordedEvidence | undefined> => inStoreOf(v, (store) => new RecordedEvidence(store).read(v, selectedOf(v)));

/** Opens the store `v` names as the store of a config's evidence, runs `use` with it, and closes it. */
export async function inStoreOf<T>(v: TVerification, use: (store: IQuadStore) => Promise<T>): Promise<T> {
	const ports = cliPorts();
	const layer = ports.recordsStore(v.store);
	try {
		return await use(evidenceStoreOver(layer, ports.resolveOrigin));
	} finally {
		layer.close?.();
	}
}
