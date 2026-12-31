/**
 * Writes the records of a config's run from its events, which a supervisor reads from its child's output and a direct run from its own
 * actuality: the records of its levels, each feature's with its trace, the config as the EARL test subject, an EARL assertion of how each
 * feature ended, made by the feature's level record, and an EARL assertion of each waypoint a line reached, made by the record of that line.
 * Each line of the run's own that failed or reached a waypoint has a record too, so a note or an assertion of it refers to a record this
 * store holds. Each assertion is written through the one EARL writer, `writeEachEarlAssertions`.
 */
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import type { TActuality } from "@haibun/core/lib/actuality/machines/actuality.js";
import type { TRunFailure } from "../domains/run.js";
import type { TRunSubject } from "../domains/run-subject.js";
import * as z from "zod";
import { EARL_LABEL, TEST_SUBJECT_EDGE, waypointTestCase, type TStatedSubject } from "@haibun/core/lib/domains/earl.js";
import { EVENT_TYPE, LIFECYCLE_STAGE, RECORDED_STATUS, type TRecordedStatus } from "@haibun/core/lib/domains/protocol.js";
import { sharedTestCaseLevel, writeEachEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { ACCESS_BROADEST_FIRST, visibilityOf, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { RecordedEvidence } from "@haibun/core/lib/actuality/pipelines/recorded-evidence.js";
import { writeLevelRecord, writeLineRecords, type TLevelMoved, type TLevelRecords } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import { lineRecordId, type TLevelNaming, type TStepRecord } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { readSuiteRuns } from "@haibun/core/lib/records/pipelines/suite-runs.js";
import { latestFeatures } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import type { TTaskStatesPorts } from "@haibun/core/lib/records/pipelines/task-states.js";
import type { TTaskReadRefusal } from "@haibun/core/lib/records/domains/task-state.js";
import { callLevelOf, runAsInstance, runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import { actualityDigest, digestFields, type TDigest } from "@haibun/core/lib/domains/digest.js";
import { EVENT_KIND } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_EDGE } from "@haibun/core/lib/actuality/domains/seq-path.js";
import type { TExternal } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import type { IEventLogger } from "@haibun/core/lib/steps/ports.js";
import { endedAcross, FEATURE_ENDS, featureAssertions, OUTCOME_OF_FEATURE_END, waypointAssertions, type TWaypointReached } from "../derivations/run-assertions.js";
import { emptyOutcome, emptyRead, readRunEvent, type TRunRead } from "./run-outcome.js";

/** The level a record of `type` is written at by the call in progress: the level its line states, else the broadest the call may write. */
const levelOf = (type: string): AccessLevel => callLevelOf({ type, levels: ACCESS_BROADEST_FIRST });

/** The test subject as a write of it states it: with the level the call in progress writes a test subject at. */
const leveledSubject = (subject: TStatedSubject) => ({ ...subject, accessLevel: levelOf(EARL_LABEL.testSubject) });

/** A feature's level record, as an assertion names the feature: its id, the feature's path, and its heading, which is the feature's name. */
const FeatureLevelSchema = z.object({ [SEQ_PATH_FIELD.id]: z.string(), [SEQ_PATH_FIELD.path]: z.string(), [SEQ_PATH_FIELD.stepText]: z.string() });

/** A feature a repository's actualities files record: the config of its group as the test subject, its path, name and source, and how each
 *  actuality that ran it as its file is now ended it. */
export type TRecordedResult = {
	readonly subject: TRunSubject;
	readonly path: string;
	readonly name: string;
	readonly sourcePath?: string;
	readonly ended: readonly TRecordedStatus[];
};

/** The step that imports results: `step`, the record of its work, and `proof`, the record name of the proof that runs it, which differ where a ticker proves the step again. */
export type TImporting = { readonly step: string; readonly proof: string };

/** Writes an assertion of how each of `results` ended, made at `at` (an ISO time) by the step that read them, where the latest assertion that every reader of the new one reads doesn't state it already.
 *  Returns the refusal of the read of those assertions. */
export async function writeRecordedResults(
	{ store, reads }: { readonly store: IQuadStore; readonly reads: TTaskStatesPorts },
	results: readonly TRecordedResult[],
	{ step, proof }: TImporting,
	at: string,
): Promise<TTaskReadRefusal | undefined> {
	const [level, testCaseLevel] = [levelOf(EARL_LABEL.assertion), levelOf(EARL_LABEL.testCase)];
	const runs = await runReadingAt(visibilityOf(level), () => readSuiteRuns(reads));
	if ("refused" in runs) return runs;
	const held = new Map(latestFeatures(runs.features).map((feature) => [featureTestId(feature), feature]));
	const asserted = results.flatMap(({ subject, ended, ...feature }) => {
		const status = endedAcross(ended);
		const stated = held.get(featureTestId({ ...feature, config: subject.id }));
		if (stated?.outcome === OUTCOME_OF_FEATURE_END[status] && stated.sourcePath === feature.sourcePath) return [];
		return [featureAssertions(leveledSubject(subject), { ...feature, record: step, status }, level, testCaseLevel)];
	});
	await writeEachEarlAssertions(store, asserted, at, proof);
	return undefined;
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

/** The records of one run: the config as the test subject, the levels its events moved with their assertions, and its waypoints'
 *  assertions, each written after the writes before it. */
export class RunRecording {
	private readonly levels: TLevelRecords = new Map();
	private writing: Promise<unknown> = Promise.resolve();

	/** `store` returns the store a write goes to as it is asked for, and `at` the time (an ISO time) a record is written at. `naming` names
	 *  the levels, `performedBy` is the principal each of its activity records states as the one that performed it, `stated` is what its actuality's
	 *  record states of how it started, and its assertions name `subject`. */
	constructor(
		private readonly store: () => IQuadStore,
		private readonly at: () => string,
		readonly naming: TLevelNaming,
		private readonly performedBy: string,
		private readonly stated: Readonly<Record<string, unknown>>,
		private readonly subject: TRunSubject,
	) {}

	/** Settles once every write asked for so far has, and rejects with the first that failed. */
	get written(): Promise<unknown> {
		return this.writing;
	}

	/** Writes the record of the config that runs, as the test subject each of its assertions names, and, where a suite runs the
	 *  config, the record of `suite`, the suite's file, with the config as part of it. */
	writeSubject(suite?: TRunSubject): void {
		this.afterEarlier(async () => {
			const at = this.at();
			const record = (stated: TRunSubject) => ({ "@type": EARL_LABEL.testSubject, ...leveledSubject(stated), generatedAtTime: at });
			if (suite === undefined) return void (await this.store().merge(record(this.subject)));
			await this.store().merge(record(suite));
			await this.store().merge({ ...record(this.subject), [TEST_SUBJECT_EDGE.isPartOf]: referenceTo(EARL_LABEL.testSubject, suite.id) });
		});
	}

	/** Writes the record of the level that `moved` started or ended, and, where it ended a feature, the assertion of how the feature ended. */
	writeLevel(moved: TLevelMoved): void {
		const stated = moved.move.type === EVENT_TYPE.actuality ? this.stated : undefined;
		this.afterEarlier(async () => {
			const written = await writeLevelRecord(this.store(), this.levels, moved, this.naming, this.performedBy, stated);
			await this.assertFeature(moved, written);
			await this.supersedeTraces(moved);
		});
	}

	/** Writes the records of what a read of events moved and reached. */
	writeRead({ moved, reached, lines }: TRunRead): void {
		for (const level of moved) this.writeLevel(level);
		if (lines.length > 0) this.afterEarlier(() => writeLineRecords(this.store(), lines, this.naming, this.performedBy));
		if (reached.length > 0) this.afterEarlier(() => writeWaypointAssertions(this.store(), this.subject, this.naming, reached, this.at()));
	}

	/** Records a run in this process as a supervisor records the run of its child: the test subject, then the records of each event `events`
	 *  emits. */
	recordEvents(events: IEventLogger): void {
		const outcome = emptyOutcome();
		this.writeSubject();
		events.subscribe(
			(event) => {
				const read = emptyRead();
				readRunEvent(outcome, event, read);
				this.writeRead(read);
			},
			{ kinds: [EVENT_KIND.lifecycle] },
		);
	}

	/** The levels whose records are written as still running, innermost first. */
	runningLevels(): Array<{ id: string; level: string }> {
		return [...this.levels]
			.reverse()
			.filter(([, record]) => record[SEQ_PATH_FIELD.actionStatus] === RECORDED_STATUS.running)
			.map(([id, record]) => ({ id, level: String(record[SEQ_PATH_FIELD.actualityLevel]) }));
	}

	/** Writes after the earlier writes, as the instance's own act (`runAsInstance`), whatever the caller that started it holds. The writes
	 *  after a failed one don't run. The rejection is held as handled until a read of `written`, which may come after a later chunk of a
	 *  run's output. */
	private afterEarlier(write: () => Promise<unknown>): void {
		this.writing = this.writing.then(() => runAsInstance(() => runEngineWrite(write)));
		this.writing.catch(() => undefined);
	}

	/** Writes the assertion of how a feature ended where `moved` ends a feature, made by `written`, the feature's level record, which names
	 *  the feature, and stating why it ran or was skipped as the move that ended it states.
	 *  Throws where the record doesn't state its path and name, or the end doesn't state how the feature ended. */
	private async assertFeature({ move }: TLevelMoved, written: TStepRecord | undefined): Promise<void> {
		if (move.type !== EVENT_TYPE.feature || move.stage !== LIFECYCLE_STAGE.end || written === undefined) return;
		const level = FeatureLevelSchema.safeParse(written);
		const status = z.enum(FEATURE_ENDS).safeParse(move.status);
		if (!level.success || !status.success) throw new Error(`the event that ends feature ${move.id} is missing the feature's path, its name, or how it ended`);
		const { [SEQ_PATH_FIELD.id]: record, [SEQ_PATH_FIELD.path]: path, [SEQ_PATH_FIELD.stepText]: name } = level.data;
		await writeEachEarlAssertions(
			this.store(),
			[
				featureAssertions(
					leveledSubject(this.subject),
					{ record, path, name, status: status.data, sourcePath: move.featureSourcePath, cause: move.cause },
					levelOf(EARL_LABEL.assertion),
					levelOf(EARL_LABEL.testCase),
				),
			],
			this.at(),
		);
	}

	/** Removes the trace of each earlier record of each feature recorded here with a trace, where `moved` ends its actuality. The class of
	 *  its machine and its config key the traces. A recording whose state couldn't be read doesn't state a machine, and isn't evidence. */
	private async supersedeTraces({ move }: TLevelMoved): Promise<void> {
		const machine = z.string().optional().parse(this.stated[SEQ_PATH_FIELD.machine]);
		if (move.type !== EVENT_TYPE.actuality || move.stage !== LIFECYCLE_STAGE.end || machine === undefined) return;
		const traced = [...this.levels.values()].filter((level) => level[SEQ_PATH_FIELD.actualityLevel] === EVENT_TYPE.feature && level[SEQ_PATH_FIELD.generatedKeys] !== undefined);
		const latest = traced.map((level) => FeatureLevelSchema.parse(level)).map((level) => ({ id: level[SEQ_PATH_FIELD.id], path: level[SEQ_PATH_FIELD.path] }));
		await new RecordedEvidence(this.store()).removeSupersededTraces({ machine, config: this.subject.id }, latest);
	}
}

/** Each failure of the actuality `naming` names, with the id of its line's record. */
export const recordedFailures = (naming: TLevelNaming, { failures }: TActuality): TRunFailure[] =>
	failures.map((failure) => ({ ...failure, record: lineRecordId(naming, failure.id) }));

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
