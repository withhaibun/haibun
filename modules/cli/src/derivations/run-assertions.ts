/**
 * The EARL assertions (EARL 1.0, https://www.w3.org/TR/EARL10-Schema/) a supervisor writes of a config's run, from the run's events. The
 * config is the test subject. Each feature the run ended and each waypoint whose rule a line applied is a test case, and its result states
 * how the feature ended, or the verdict the waypoint's proof gave with the lines beneath it as they ran.
 */
import { EARL_OUTCOME, TEST_CASE_KIND, waypointAssertions as assertedWaypoint, type TEarlAssertions } from "@haibun/core/lib/domains/earl.js";
import { LIFECYCLE_STAGE, RECORDED_STATUS, STATUS, type TRecordedStatus, type TStepEvent, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { READING } from "@haibun/core/lib/steps/domains/stepper.js";
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { causeInfo } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import type { TCause } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { ACTUALITY_PRINCIPAL } from "@haibun/core/lib/steps/domains/contract.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** The assertor of a supervised run's results: the actuality that ran the config's features and proved their waypoints. */
export const ACTUALITY_ASSERTOR = { id: ACTUALITY_PRINCIPAL, name: "haibun's actuality, which runs a config's features and proves their waypoints" };

/** The ways a feature ends. */
export const FEATURE_ENDS = [STATUS.completed, STATUS.failed, STATUS.untested, STATUS.stopped] as const;
type TFeatureEnd = (typeof FEATURE_ENDS)[number];

/** The EARL outcome of each way a feature ends. U-DECISION: a stopped feature's outcome is cantTell, since its caller ended it before it passed or failed. */
export const OUTCOME_OF_FEATURE_END = {
	[STATUS.completed]: EARL_OUTCOME.passed,
	[STATUS.failed]: EARL_OUTCOME.failed,
	[STATUS.untested]: EARL_OUTCOME.untested,
	[STATUS.stopped]: EARL_OUTCOME.cantTell,
} as const satisfies Record<TFeatureEnd, string>;

/** Returns how a feature ended by the actualities that ran it as its file is now, which state no time: failed where one failed, completed where one
 *  passed and none failed, and else untested. */
export const endedAcross = (ended: readonly TRecordedStatus[]): TFeatureEnd =>
	ended.includes(RECORDED_STATUS.failed) ? STATUS.failed : ended.includes(RECORDED_STATUS.completed) ? STATUS.completed : STATUS.untested;

/** A feature a run ended: the record of its level, its path, its name and how it ended, and why it ran or was skipped where the process
 *  that states its features planned it. */
export type TFeatureEnded = { record: string; path: string; name: string; status: TFeatureEnd; sourcePath?: string; cause?: TCause };

/** A waypoint a run reached: the seqPath of the line that applied its rule, its outcome as the line states it, its verdict, why where it
 *  didn't hold, and each line beneath it, its proof and its wayfare, with the verdict it gave as it ran. */
export type TWaypointReached = { seqPath: string; outcome: string; verdict: TVerdict; error?: string; lines: { in: string; verdict: TVerdict }[] };

/** The lines beneath each open line that applies a waypoint's rule, by the line's seqPath. */
export type TApplying = ReadonlyMap<string, TWaypointReached["lines"]>;

/** Returns the assertion of how a feature of the config `subject` ran, made by the record of the feature's level. U-DECISION: the
 *  feature's test case is named by the config's id, the path of the feature's file and the feature's name, since one path names a file in each config and a file holds several features. */
export const featureAssertions = (subject: TEarlAssertions["subject"], feature: TFeatureEnded, accessLevel: AccessLevel, testCaseLevel: AccessLevel): TEarlAssertions => ({
	accessLevel,
	assertor: ACTUALITY_ASSERTOR,
	subject,
	step: feature.record,
	results: [
		{
			test: {
				id: featureTestId({ config: subject.id, path: feature.path, name: feature.name }),
				name: feature.name,
				kind: TEST_CASE_KIND.feature,
				...(feature.sourcePath === undefined ? {} : { sourcePath: feature.sourcePath }),
				accessLevel: testCaseLevel,
			},
			result: { outcome: OUTCOME_OF_FEATURE_END[feature.status], ...(feature.cause === undefined ? {} : { info: causeInfo(feature.cause) }) },
		},
	],
});

/** Returns the assertion of the verdict a waypoint's proof gave in a run of the config `subject`, made by the line that applied its rule,
 *  whose record is `record`. Its test case is the waypoint by its outcome, which every config that reaches it shares, held at
 *  `testCaseLevel`, and its result states why it didn't hold and each line beneath it with the mark of its verdict. The supervisor holds
 *  no reads of the child's proof, so the assertion states none. */
export const waypointAssertions = (
	subject: TEarlAssertions["subject"],
	reached: TWaypointReached,
	record: string,
	accessLevel: AccessLevel,
	testCaseLevel: AccessLevel,
): TEarlAssertions =>
	assertedWaypoint(ACTUALITY_ASSERTOR, subject, {
		step: record,
		outcome: reached.outcome,
		verdict: reached.verdict,
		info: [...(reached.error === undefined ? [] : [reached.error]), ...reached.lines.map((line) => `${SYMBOLS[line.verdict].glyph} ${line.in}`)].join("\n"),
		used: [],
		accessLevel,
		testCaseLevel,
	});

/** Whether a step's event is of a line that applies a waypoint's rule. */
const appliesWaypoint = ({ stepperName, actionName }: TStepEvent): boolean => stepperName === WAYFARE_STEPPER && actionName === READING.apply;

/** The seqPath of the line that holds the line at `id`. */
const parentOf = (id: string): string => id.slice(0, Math.max(0, id.lastIndexOf(".")));

/**
 * Returns the open lines that apply a waypoint's rule after a step's event, and the waypoint a line reached where the event ends one. A
 * line that applies a rule opens at its start, each line beneath it adds itself with its verdict as it ends, and the line's end states
 * what it reached.
 */
export function withStepEvent(applying: TApplying, event: TStepEvent): { applying: TApplying; reached?: TWaypointReached } {
	if (event.stage === LIFECYCLE_STAGE.start) return appliesWaypoint(event) ? { applying: new Map(applying).set(event.id, []) } : { applying };
	const holder = applying.get(parentOf(event.id));
	const lines = applying.get(event.id);
	if (holder === undefined && lines === undefined) return { applying };
	const next = new Map(applying);
	if (holder !== undefined) next.set(parentOf(event.id), [...holder, { in: event.in, verdict: event.verdict }]);
	if (lines === undefined) return { applying: next };
	next.delete(event.id);
	const error = event.error === undefined ? {} : { error: event.error };
	return { applying: next, reached: { seqPath: event.id, outcome: event.in, verdict: event.verdict, ...error, lines } };
}
