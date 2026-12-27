/**
 * How a feature and an actuality end: whether actuality stays after its features end, whether a feature's resources
 * close, the step that fails an actuality, and the digest of the lines a scenario declares.
 */
import type { TLevelEnd } from "../machines/actuality.js";
import { HEADINGS, STATUS, STAY_ALWAYS, STAY_FAILURE, VERDICT, verdictOf, type TExecutorResult, type TFeatureResult, type TStepResult } from "../../domains/protocol.js";
import { READING, type TFeatureStep } from "../../steps/domains/stepper.js";
import { DECLARED_LINES, sha256, WAYPOINT_VERDICTS, waypointVerdictsDigest, type TDigest, type TReachedWaypoint } from "../../domains/digest.js";

/** Returns whether actuality keeps serving after its features end. `HAIBUN_STAY` selects always or only after a failure. */
export function staysAfterActuality(stay: unknown, ok: boolean): boolean {
	return stay === STAY_ALWAYS || (stay === STAY_FAILURE && !ok);
}

/** Returns whether steppers close a feature's resources when the feature ends. They close them unless the feature is the last to execute and actuality stays. */
export function calculateShouldClose({ thisFeatureOK, isLast, continueAfterError, stay }: { thisFeatureOK: boolean; isLast: boolean; continueAfterError: boolean; stay: unknown }) {
	const effectivelyLast = isLast || (!thisFeatureOK && !continueAfterError);
	return !effectivelyLast || !staysAfterActuality(stay, thisFeatureOK);
}

/** The phase that executes the features, whose failure an actuality reports. */
export const EXECUTE_PHASE = "Execute";

/**
 * The failure an actuality reports: the feature step that failed the first failed feature. foldStep stores the first
 * failed feature step in `steps.failed` in place of an earlier failed synthetic dispatch or nested call. A synthetic
 * dispatch has a negative seqPath segment. A model's tool call and an RPC dispatch are synthetic dispatches. The parent
 * step can recover from a failed synthetic dispatch, so naming the dispatch would report a recovered tool call as
 * actuality's failure. Where none failed, the failure names each feature that is untested since it read what a feature that hasn't run writes,
 * or every feature where each is untested. Undefined where every feature passed.
 */
export function actualityFailure(featureResults: readonly TFeatureResult[]): TExecutorResult["failure"] | undefined {
	const failedStep = featureResults.find(({ ok, untested }) => !ok && untested === undefined)?.steps.failed;
	if (!failedStep) {
		const lacking = untestedSaid(featureResults.filter(({ ok }) => !ok));
		const message = lacking || (everyUntested(featureResults) ? `${EVERY_FEATURE_UNTESTED}: ${untestedSaid(featureResults)}` : "");
		return message === "" ? undefined : { stage: EXECUTE_PHASE, error: { message, details: {} } };
	}
	if (failedStep.errorMessage === undefined)
		throw new Error(`the step "${failedStep.in}" failed but gave no error message. Its action must return actionNotOK with the reason it failed.`);
	return { stage: EXECUTE_PHASE, error: { message: failedStep.errorMessage, details: { step: failedStep.in, path: failedStep.path, seqPath: failedStep.seqPath } } };
}

/** Whether a line's failed `result` is unknown for a cause outside the actuality (`untested`), the line's own or a read's beneath it: a service
 *  that doesn't respond (`actionUnresponsive`), as a waypoint whose environment is down gives through each proof and wayfare that reaches it,
 *  or a task the feature requires that isn't completed. */
export const untestedBeneath = (result: TStepResult, line: readonly number[], stepResults: readonly TStepResult[]): boolean =>
	verdictOf(result) === VERDICT.unknown && [result, ...stepResults].some(({ untested, seqPath }) => untested === true && line.every((part, at) => seqPath[at] === part));

/** How a feature ended: untested where it stopped at a line whose service doesn't respond, else completed or failed. */
export const featureEnd = ({ ok, untested }: TFeatureResult): TLevelEnd => (untested !== undefined ? STATUS.untested : ok ? STATUS.completed : STATUS.failed);

/** Whether every feature of an actuality that reached its features is untested. */
export const everyUntested = (featureResults: readonly TFeatureResult[]): boolean => featureResults.length > 0 && featureResults.every(({ untested }) => untested !== undefined);

/** The start of the message for an actuality whose every feature is untested: each feature is untested where a service it reads doesn't respond. */
export const EVERY_FEATURE_UNTESTED = "every feature is untested, since a service each reads doesn't respond";

/** The part of an untested message that names a feature and the line it stopped at. */
export const untestedAt = (path: string, line: string): string => `${path} at \`${line}\``;

/** States each untested feature with the line it stopped at and why. */
const untestedSaid = (featureResults: readonly TFeatureResult[]): string =>
	featureResults.flatMap(({ path, untested }) => (untested === undefined ? [] : [`${untestedAt(path, untested.line)}: ${untested.why}`])).join("; ");

/** The waypoints a scenario ensured: each `ensure` step whose path is under the scenario's, by its line and the verdict it gave. */
export const reachedWaypoints = (stepResults: readonly TStepResult[], scenarioPath: readonly number[]): TReachedWaypoint[] =>
	stepResults
		.filter(({ name, seqPath }) => name === READING.ensure && scenarioPath.every((part, at) => seqPath[at] === part))
		.map((result) => ({ key: result.in, verdict: verdictOf(result) }));

/** A scenario's digest as it ends: its declared lines and the verdicts of the waypoints it reached, by their lines, each line as `recorded`
 *  states it then, since a wayfare can set a secret from the line that states it. */
export const scenarioEndDigest = (featureSteps: readonly TFeatureStep[], at: number, recorded: (line: string) => string, reached: readonly TReachedWaypoint[]): TDigest => ({
	...scenarioDigest(featureSteps, at, recorded),
	[WAYPOINT_VERDICTS]: waypointVerdictsDigest(reached.map(({ key, verdict }) => ({ key: recorded(key), verdict }))),
});

// C-DECISION: a digest a record states is of the text its records state, with each secret obscured, since a short secret is found by digesting each
// value it can hold. Two scenarios that differ only in a secret have one digest, and the digest of the feature's file differs.
/** Returns a scenario's digest: the SHA-256 of its heading at `at` and each line after it up to the next heading, joined with
 *  newlines, each as `recorded` states it. The lines include those of expanded backgrounds, and the lines a failure leaves unrun. */
export function scenarioDigest(featureSteps: readonly TFeatureStep[], at: number, recorded: (line: string) => string): TDigest {
	const next = featureSteps.findIndex((step, i) => i > at && HEADINGS.includes(step.action.actionName));
	const lines = featureSteps.slice(at, next < 0 ? undefined : next).map((step) => recorded(step.in));
	return { [DECLARED_LINES]: sha256(lines.join("\n")) };
}
