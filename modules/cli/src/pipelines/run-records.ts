/**
 * Writes the records a supervisor holds of a config's run beside the records of its levels: the config as the EARL test subject, an EARL
 * assertion of how each feature ended, made by the feature's level record, and an EARL assertion of each waypoint a line reached, made by
 * the record of that line in the child's actuality. Each assertion is written through the one EARL writer, `writeEachEarlAssertions`.
 */
import { pathToFileURL } from "node:url";
import * as z from "zod";
import { EARL_LABEL, TEST_SUBJECT_EDGE, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { EVENT_TYPE, LIFECYCLE_STAGE } from "@haibun/core/lib/domains/protocol.js";
import { sharedTestCaseLevel, writeEachEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { writeBound } from "@haibun/core/lib/domains/capability-context.js";
import { writtenAt } from "@haibun/core/lib/domains/actions.js";
import { ACCESS_BROADEST_FIRST, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { parseSeqPath, SEQ_PATH_FIELD, stepRecordOf } from "@haibun/core/lib/seq-path.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import type { TLevelMoved } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import type { TLevelNaming, TStepRecord } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { configSubject, FEATURE_ENDS, featureAssertions, waypointAssertions, type TWaypointReached } from "../derivations/run-assertions.js";

/** The test subject of a run of a config's file, or of a suite's: the file by its URL, with its path from the top of its repository. */
export type TRunSubject = ReturnType<typeof configSubject>;

/** Returns the test subject of a run of the config or suite file `file`, by its absolute path, with `sourcePath`, its path from the top of
 *  its repository, where a checkout holds it. */
export const runSubjectOf = (file: string, sourcePath?: string): TRunSubject => configSubject(pathToFileURL(file).href, sourcePath);

/** The level a record of `type` is written at by the call in progress: the broadest level EARL's declaration of the type allows it. */
const levelOf = (type: string): AccessLevel => writtenAt(undefined, { type, levels: ACCESS_BROADEST_FIRST }, writeBound());

/** The test subject as a write of it states it: with the level the call in progress writes a test subject at. */
const leveledSubject = (subject: TRunSubject) => ({ ...subject, accessLevel: levelOf(EARL_LABEL.testSubject) });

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

/** Writes the assertion of each waypoint a line of a run reached at `at` (an ISO time), made by the record of that line in the
 *  actuality `naming` names. */
export async function writeWaypointAssertions(store: IQuadStore, subject: TRunSubject, naming: TLevelNaming, reached: readonly TWaypointReached[], at: string): Promise<void> {
	if (reached.length === 0) return;
	const recordOf = (seqPath: string): string => {
		const path = parseSeqPath(seqPath);
		const featureNum = path?.[1];
		if (path === null || featureNum === undefined) throw new Error(`the line ${seqPath} reached a waypoint, but its seqPath has no feature number`);
		return stepRecordOf({ key: naming.key, featureNum }, path);
	};
	// An assertion is written at its writer's level, which `writtenAt` derives from the levels EARL's types declare.
	const level = levelOf(EARL_LABEL.assertion);
	const asserted = await Promise.all(
		reached.map(async (one) =>
			waypointAssertions(
				leveledSubject(subject),
				one,
				recordOf(one.seqPath),
				level,
				await sharedTestCaseLevel(store, { label: EARL_LABEL.testCase, id: waypointTestCase(one.outcome).id }, level),
			),
		),
	);
	await writeEachEarlAssertions(store, asserted, at);
}
