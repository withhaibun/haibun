/**
 * A config's plan from the evidence of its last actuality (`evidenceAgainst`): the features that run again, and the outcome that stands
 * where each thing that actuality read holds as it read it. A run given --once reads the plan, and InstanceStepper reads the outcome to refuse a
 * second run over unchanged features.
 */
import { RECORDED_STATUS } from "@haibun/core/lib/domains/protocol.js";
import { featuresToRun } from "@haibun/core/lib/actuality/derivations/feature-currency.js";
import type { TEvidence, TRerun } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import type { TGroupEnded } from "../adapters/actualities.js";

/** The features that run again, in order, each with why: of `collected` where a run collected its features, in the collector's order,
 *  and otherwise of the features the evidence lists. */
export const planOf = ({ listed, traces, present }: TEvidence, collected?: readonly string[]): TRerun[] => featuresToRun(collected ?? listed, traces, present);

/** The outcome the evidence recorded where each thing its actuality read holds as it read it, or undefined where one changed. A feature that
 *  failed reads as one that passed, since the question is whether anything changed. An actuality that left a feature untested didn't
 *  check it, so its outcome isn't one a later run reads. */
export function outcomeOf(evidence: TEvidence): TGroupEnded | undefined {
	if (evidence.untested) return undefined;
	const changed = featuresToRun(
		evidence.listed,
		evidence.traces.map((trace) => ({ ...trace, passed: true })),
		evidence.present,
	);
	if (changed.length > 0) return undefined;
	return evidence.outcome === RECORDED_STATUS.completed || evidence.outcome === RECORDED_STATUS.failed ? evidence.outcome : undefined;
}
