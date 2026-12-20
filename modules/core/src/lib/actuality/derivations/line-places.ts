/**
 * The place of each of a feature's lines: the scenario it is in, by its ordinal among the feature's scenarios, or 0 before the first
 * scenario, and whether it starts one. A scenario heading starts a scenario, a pending one included, which runs as a step without
 * starting a level, and a feature heading after a scenario starts one too, so each line's seqPath and its scenario's events state one
 * number, and a number doesn't repeat. A line's place among its scenario's lines, as the resolver numbers it, follows its scenario.
 */
import { FEATURE_START, isPendingScenario, SCENARIO_START, type TSeqPath } from "../../domains/protocol.js";
import type { TFeatureStep, TResolvedFeature } from "../../steps/domains/stepper.js";

/** How a line starts a scenario: a pending scenario, which doesn't start a level, or a scenario that runs. */
export const SCENARIO_STARTS = { pending: "pending", running: "running" } as const;
/** A line's scenario, and how it starts that scenario where it does. */
export type TLinePlace = { scenario: number; starts?: (typeof SCENARIO_STARTS)[keyof typeof SCENARIO_STARTS] };

/** Returns the place of each of `featureSteps`. */
export function linePlaces(featureSteps: readonly TFeatureStep[]): TLinePlace[] {
	let scenario = 0;
	let running = false;
	return featureSteps.map(({ in: line, action: { actionName } }) => {
		if (actionName === SCENARIO_START && isPendingScenario(line)) {
			running = false;
			return { scenario: ++scenario, starts: SCENARIO_STARTS.pending };
		}
		if (actionName === SCENARIO_START || (actionName === FEATURE_START && running)) {
			running = true;
			return { scenario: ++scenario, starts: SCENARIO_STARTS.running };
		}
		return { scenario };
	});
}

/** The place of `feature`'s last line, as `placeInFeature` reads it from the line's seqPath, or undefined for a feature without lines. */
export function lastLinePlace(feature: TResolvedFeature): TSeqPath | undefined {
	const last = feature.featureSteps.at(-1);
	const place = linePlaces(feature.featureSteps).at(-1);
	return last === undefined || place === undefined ? undefined : [place.scenario, ...last.seqPath];
}
