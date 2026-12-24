/**
 * Writes the records of a config's run from its events, which a supervisor reads from its child's output and a direct run from its own
 * actuality: the records of its levels, each feature's with its trace, the config as the EARL test subject, an EARL assertion of how each
 * feature ended, made by the feature's level record, and an EARL assertion of each waypoint a line reached, made by the record of that line.
 * Each line of the run's own that failed or reached a waypoint has a record too, so a note or an assertion of it refers to a record this
 * store holds. Each assertion is written through the one EARL writer, `writeEachEarlAssertions`.
 */
import type { TActuality } from "@haibun/core/lib/actuality/machines/actuality.js";
import type { TRunFailure } from "../domains/run.js";
import type { TRunSubject } from "../domains/run-subject.js";
import * as z from "zod";
import { EARL_LABEL, TEST_SUBJECT_EDGE, waypointTestCase, type TStatedSubject } from "@haibun/core/lib/domains/earl.js";
import { EVENT_TYPE, LIFECYCLE_STAGE, type TRecordedStatus } from "@haibun/core/lib/domains/protocol.js";
import { sharedTestCaseLevel, writeEachEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { ACCESS_BROADEST_FIRST, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { removeSupersededTraces } from "@haibun/core/lib/actuality/pipelines/recorded-evidence.js";
import { writeLevelRecord, writeLineRecords, type TLevelMoved, type TLevelRecords } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import { lineRecordId, type TLevelNaming, type TStepRecord } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { callLevelOf, runAsInstance } from "@haibun/core/lib/domains/capability-context.js";
import { actualityDigest, digestFields, type TDigest } from "@haibun/core/lib/domains/digest.js";
import { EVENT_KIND } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_EDGE } from "@haibun/core/lib/actuality/domains/seq-path.js";
import type { TExternal } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import type { IEventLogger } from "@haibun/core/lib/steps/ports.js";
import { endedAcross, FEATURE_ENDS, featureAssertions, waypointAssertions, type TWaypointReached } from "../derivations/run-assertions.js";
import { emptyOutcome, emptyRead, readRunEvent, type TRunRead } from "./run-outcome.js";

/** The level a record of `type` is written at by the call in progress: the level its line states, else the broadest the call may write. */
const levelOf = (type: string): AccessLevel => callLevelOf({ type, levels: ACCESS_BROADEST_FIRST });

/** The test subject as a write of it states it: with the level the call in progress writes a test subject at. */
const leveledSubject = (subject: TStatedSubject) => ({ ...subject, accessLevel: levelOf(EARL_LABEL.testSubject) });

/** Writes the record of the config a run executes at `at` (an ISO time), as the test subject each of its assertions names, and, where a
 *  suite runs the config, the record of `suite`, the suite's file, with the config as part of it. */
export async function writeRunSubject(store: IQuadStore, subject: TRunSubject, at: string, suite?: TRunSubject): Promise<void> {
	const record = (stated: TRunSubject) => ({ "@type": EARL_LABEL.testSubject, ...leveledSubject(stated), generatedAtTime: at });
	if (suite === undefined) return void (await store.merge(record(subject)));
	await store.merge(record(suite));
	await store.merge({ ...record(subject), [TEST_SUBJECT_EDGE.isPartOf]: referenceTo(EARL_LABEL.testSubject, suite.id) });
}

/** A feature's level record, as an assertion names the feature: its id, the feature's path, and its heading, which is the feature's name. */
const FeatureLevelSchema = z.object({ [SEQ_PATH_FIELD.id]: z.string(), [SEQ_PATH_FIELD.path]: z.string(), [SEQ_PATH_FIELD.stepText]: z.string() });

/** Writes the assertion of how a feature ended at `at` (an ISO time) where `moved` ends a feature, made by `written`, the feature's
 *  level record, which names the feature, and stating why it ran or was skipped as the move that ended it states.
 *  Throws where the record doesn't state its path and name, or the end doesn't state how the feature ended. */
export async function writeFeatureAssertion(store: IQuadStore, subject: TRunSubject, { move }: TLevelMoved, written: TStepRecord | undefined, at: string): Promise<void> {
	if (move.type !== EVENT_TYPE.feature || move.stage !== LIFECYCLE_STAGE.end || written === undefined) return;
	const level = FeatureLevelSchema.safeParse(written);
	const status = z.enum(FEATURE_ENDS).safeParse(move.status);
	if (!level.success || !status.success) throw new Error(`the event that ends feature ${move.id} is missing the feature's path, its name, or how it ended`);
	const { [SEQ_PATH_FIELD.id]: record, [SEQ_PATH_FIELD.path]: path, [SEQ_PATH_FIELD.stepText]: name } = level.data;
	await writeEachEarlAssertions(
		store,
		[
			featureAssertions(
				leveledSubject(subject),
				{ record, path, name, status: status.data, sourcePath: move.featureSourcePath, cause: move.cause },
				levelOf(EARL_LABEL.assertion),
				levelOf(EARL_LABEL.testCase),
			),
		],
		at,
	);
}

/** A feature a repository's actualities files record: the config of its group as the test subject, its path, name and source, and how each
 *  actuality that ran it as its file is now ended it. */
export type TRecordedResult = {
	readonly subject: TRunSubject;
	readonly path: string;
	readonly name: string;
	readonly sourcePath?: string;
	readonly ended: readonly TRecordedStatus[];
};

/** Writes an assertion of how each of `results` ended, made at `at` (an ISO time) by the step whose record is `step`, which read them. */
export async function writeRecordedResults(store: IQuadStore, results: readonly TRecordedResult[], step: string, at: string): Promise<void> {
	const [level, testCaseLevel] = [levelOf(EARL_LABEL.assertion), levelOf(EARL_LABEL.testCase)];
	const asserted = results.map(({ subject, ended, ...feature }) =>
		featureAssertions(leveledSubject(subject), { ...feature, record: step, status: endedAcross(ended) }, level, testCaseLevel),
	);
	await writeEachEarlAssertions(store, asserted, at);
}

/** Writes the assertion of each waypoint a line of a run reached at `at` (an ISO time), made by the record of that line in the
 *  actuality `naming` names. */
export async function writeWaypointAssertions(store: IQuadStore, subject: TStatedSubject, naming: TLevelNaming, reached: readonly TWaypointReached[], at: string): Promise<void> {
	if (reached.length === 0) return;
	// An assertion is written at its writer's level, which `levelOf` reads from the call in progress.
	const level = levelOf(EARL_LABEL.assertion);
	const asserted = await Promise.all(
		reached.map(async (one) =>
			waypointAssertions(
				leveledSubject(subject),
				one,
				lineRecordId(naming, one.seqPath),
				level,
				await sharedTestCaseLevel(store, { label: EARL_LABEL.testCase, id: waypointTestCase(one.outcome).id }, level),
			),
		),
	);
	await writeEachEarlAssertions(store, asserted, at);
}

/** What a run's records are written from: the names of its levels' records, what its actuality's record states of how it started, the
 *  config its EARL assertions name, the records of its levels, and the writes of those records and assertions in the order of the moves. */
export type TRecording = { naming: TLevelNaming; stated: Readonly<Record<string, unknown>>; subject: TRunSubject; levels: TLevelRecords; writing: Promise<unknown> };

/** Returns the recording of a run whose levels `naming` names, whose actuality's record states the principal that performed it, `performedBy`,
 *  beside `stated`, and whose assertions name `subject`. Each caller states `performedBy`, as undefined where an outside caller that proved no key
 *  started it, and its record then states no performer. */
export const recordingOf = (naming: TLevelNaming, performedBy: string | undefined, stated: Readonly<Record<string, unknown>>, subject: TRunSubject): TRecording => ({
	naming,
	stated: performedBy === undefined ? stated : { ...stated, [SEQ_PATH_EDGE.performedBy]: performedBy },
	subject,
	levels: new Map(),
	writing: Promise.resolve(),
});

/** Writes after the earlier writes of `held`, as the instance's own act (`runAsInstance`), whatever the caller that started it holds. A read
 *  of a run awaits its writes and fails with the first that failed, and the writes after a failed one don't run. The rejection is held as
 *  handled until that read, which may come after a later chunk of its output. */
export function thenWrite(held: TRecording, write: () => Promise<unknown>): void {
	held.writing = held.writing.then(() => runAsInstance(write));
	held.writing.catch(() => undefined);
}

/** Writes the record of the level that `moved` started or ended into `store`, and, where it ended a feature, the assertion of how the
 *  feature ended, after the records of the moves before it, at the time `at` states as it is written. */
export function writeLevel(store: IQuadStore, held: TRecording, moved: TLevelMoved, at: () => string): void {
	const stated = moved.move.type === EVENT_TYPE.actuality ? held.stated : undefined;
	thenWrite(held, async () => {
		const written = await writeLevelRecord(store, held.levels, moved, held.naming, stated);
		await writeFeatureAssertion(store, held.subject, moved, written, at());
		await supersedeTraces(store, held, moved);
	});
}

/** Removes the trace of each earlier record of each feature `held` recorded with a trace, where `moved` ends its actuality. The class of
 *  its machine and its config key the traces. A recording whose state couldn't be read states no machine, and isn't evidence. */
async function supersedeTraces(store: IQuadStore, held: TRecording, { move }: TLevelMoved): Promise<void> {
	const machine = z.string().optional().parse(held.stated[SEQ_PATH_FIELD.machine]);
	if (move.type !== EVENT_TYPE.actuality || move.stage !== LIFECYCLE_STAGE.end || machine === undefined) return;
	const traced = [...held.levels.values()].filter((level) => level[SEQ_PATH_FIELD.actualityLevel] === EVENT_TYPE.feature && level[SEQ_PATH_FIELD.recordsWhole] !== undefined);
	const latest = traced.map((level) => FeatureLevelSchema.parse(level)).map((level) => ({ id: level[SEQ_PATH_FIELD.id], path: level[SEQ_PATH_FIELD.path] }));
	await removeSupersededTraces(store, { machine, config: held.subject.id }, latest);
}

/** Each failure of the actuality `naming` names, with the id of its line's record. */
export const recordedFailures = (naming: TLevelNaming, { failures }: TActuality): TRunFailure[] =>
	failures.map((failure) => ({ ...failure, record: lineRecordId(naming, failure.id) }));

/** Writes the records of what a read of a run's events moved and reached into `store`, each after the writes before it. */
export function writeRunRead(store: IQuadStore, held: TRecording, { moved, reached, lines }: TRunRead, at: () => string): void {
	for (const level of moved) writeLevel(store, held, level, at);
	if (lines.length > 0) thenWrite(held, () => writeLineRecords(store, lines, held.naming));
	if (reached.length > 0) thenWrite(held, () => writeWaypointAssertions(store, held.subject, held.naming, reached, at()));
}

/** The fields an actuality's record states of the verification it ran against: the class of its machine and the digest of its conditions,
 *  which key its features' traces as evidence, the config it ran, the digest of the sources its features could read, and the digest of each
 *  directory outside the repository its steppers keep, as it started. Its launcher states the directories again as the actuality left them. */
export const verifiedFields = (v: { machine: string; conditions: string; digest: TDigest; external: TExternal }, subject: TRunSubject): Record<string, unknown> => ({
	[SEQ_PATH_FIELD.machine]: v.machine,
	[SEQ_PATH_FIELD.conditions]: v.conditions,
	[SEQ_PATH_EDGE.config]: referenceTo(EARL_LABEL.testSubject, subject.id),
	[SEQ_PATH_FIELD.external]: JSON.stringify(v.external),
	...digestFields(actualityDigest(v.digest)),
});

/** Records a direct run into `store` as a supervisor records the run of its child: the config as the test subject, then the records of each
 *  event the run's actuality emits. Returns the recording, whose writes a caller awaits once the actuality ends. */
export function recordEvents(events: IEventLogger, store: IQuadStore, recording: TRecording, at: () => string): TRecording {
	const outcome = emptyOutcome();
	thenWrite(recording, () => writeRunSubject(store, recording.subject, at()));
	events.subscribe(
		(event) => {
			const read = emptyRead();
			readRunEvent(outcome, event, read);
			writeRunRead(store, recording, read, at);
		},
		{ kinds: [EVENT_KIND.lifecycle] },
	);
	return recording;
}
