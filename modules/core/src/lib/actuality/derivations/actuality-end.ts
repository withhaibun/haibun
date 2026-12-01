/**
 * How a feature and an actuality end: whether actuality stays after its features end, whether a feature's resources
 * close, the step that fails an actuality, and the digest of the lines a scenario declares.
 */
import { HEADINGS, STAY_ALWAYS, STAY_FAILURE, verdictOf, type TExecutorResult, type TFeatureResult, type TStepResult } from "../../domains/protocol.js";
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

/**
 * The failure an actuality reports: the feature step that failed the first failed feature. foldStep stores the first
 * failed feature step in `steps.failed` in place of an earlier failed synthetic dispatch or nested call. A synthetic
 * dispatch has a negative seqPath segment. A model's tool call and an RPC dispatch are synthetic dispatches. The parent
 * step can recover from a failed synthetic dispatch, so naming the dispatch would report a recovered tool call as
 * actuality's failure. Undefined where every feature passed.
 */
export function actualityFailure(featureResults: readonly TFeatureResult[]): TExecutorResult["failure"] | undefined {
	const failedStep = featureResults.find((fr) => !fr.ok)?.steps.failed;
	if (!failedStep) return undefined;
	if (failedStep.errorMessage === undefined) throw new Error(`the step "${failedStep.in}" failed without a message; its action returns actionNotOK with the reason it failed`);
	return { stage: "Execute", error: { message: failedStep.errorMessage, details: { step: failedStep.in, path: failedStep.path, seqPath: failedStep.seqPath } } };
}

/** The waypoints a scenario ensured: each `ensure` step whose path is under the scenario's, by its line and the verdict it gave. */
export const reachedWaypoints = (stepResults: readonly TStepResult[], scenarioPath: readonly number[]): TReachedWaypoint[] =>
	stepResults
		.filter(({ name, seqPath }) => name === READING.ensure && scenarioPath.every((part, at) => seqPath[at] === part))
		.map((result) => ({ key: result.in, verdict: verdictOf(result) }));

/** A scenario's digest as it ends: its declared lines, as it started with, and the verdicts of the waypoints it reached. */
export const scenarioEndDigest = (featureSteps: readonly TFeatureStep[], at: number, reached: readonly TReachedWaypoint[]): TDigest => ({
	...scenarioDigest(featureSteps, at),
	[WAYPOINT_VERDICTS]: waypointVerdictsDigest(reached),
});

/** Returns a scenario's digest: the SHA-256 of its heading at `at` and each line after it up to the next heading, joined with
 *  newlines. The lines include those of expanded backgrounds, and the lines a failure leaves unrun. */
export function scenarioDigest(featureSteps: readonly TFeatureStep[], at: number): TDigest {
	const next = featureSteps.findIndex((step, i) => i > at && HEADINGS.includes(step.action.actionName));
	const lines = featureSteps.slice(at, next < 0 ? undefined : next).map((step) => step.in);
	return { [DECLARED_LINES]: sha256(lines.join("\n")) };
}
