/**
 * A config's plan from the evidence of its last actuality (`evidenceAgainst`): the features that run again, and the outcome that stands
 * where each thing that actuality read holds as it read it. A run given --once reads the plan, and InstanceStepper reads the outcome to refuse a
 * second run over unchanged features.
 */
import { RECORDED_STATUS } from "@haibun/core/lib/domains/protocol.js";
import { featureOrder, featuresToRun } from "@haibun/core/lib/actuality/derivations/feature-currency.js";
import {
	CAUSE,
	causeSaid,
	placedSaid,
	type TCause,
	type TEvidence,
	type TFeatureTrace,
	type TPlaced,
	type TRan,
	type TRerun,
	type TTried,
} from "@haibun/core/lib/actuality/domains/feature-trace.js";
import type { TGroupEnded } from "../adapters/actualities.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** The features that run again, in order, each with why: of `traces`' features in `listed`, and every one of them where a directory the
 *  steppers keep outside the repository isn't as the actuality left it, for the cause the first such directory states. */
function rerunsOf(
	{ present, age, external }: TEvidence,
	listed: readonly string[],
	traces: readonly TFeatureTrace[],
	ran: readonly TRan[] = [],
	tried: readonly TTried[] = [],
): TRerun[] {
	const changed = Object.entries(external.present).find(([key, now]) => external.recorded[key] !== now);
	if (changed === undefined) return featuresToRun(listed, traces, present, age, ran, tried);
	const [key, now] = changed;
	const cause = { kind: CAUSE.input, of: key, was: external.recorded[key] ?? null, now, age } as const;
	return featureOrder(listed, traces, ran, tried).flatMap(({ path }) => (ran.some((one) => one.path === path) ? [] : [{ path, cause }]));
}

/** The features that run again, in order, each with why: of `collected` where a run collected its features, in the collector's order,
 *  and otherwise of the features the evidence lists. `ran` holds those that already ran again, which leaves the rest, and
 *  `tried` those that run again after a feature whose writes they read. */
export const planOf = (evidence: TEvidence, collected?: readonly string[], ran?: readonly TRan[], tried?: readonly TTried[]): TRerun[] =>
	rerunsOf(evidence, collected ?? evidence.listed, evidence.traces, ran, tried);

/** The order in which `collected` stand by what each read and wrote as it last ran, each with why it stands there. */
export const orderOf = ({ traces }: TEvidence, collected: readonly string[]): TPlaced[] => featureOrder(collected, traces);

/** Each feature of `order` that stands after one that `collected` lists later, as a run states it before its first feature starts. */
export const movedLines = (collected: readonly string[], order: readonly TPlaced[]): string[] =>
	order
		.filter(({ path, after }) => Object.keys(after).some((writer) => collected.indexOf(writer) > collected.indexOf(path)))
		.map((placed) => `${placed.path} runs ${placedSaid(placed)}`);

/** Why each of `collected` runs or doesn't, by its path: the cause `planned` states for it, `unchanged` for a feature the plan left unrun, as
 *  of `evidence`'s actuality, and `requested` for each where the process read no evidence, so nothing was compared. */
export function causesOf(collected: readonly string[], planned: readonly TRerun[] | undefined, evidence: TEvidence | undefined): Record<string, TCause> {
	return Object.fromEntries(
		collected.map((path): [string, TCause] => {
			if (planned === undefined || evidence === undefined) return [path, { kind: CAUSE.requested }];
			const rerun = planned.find((one) => one.path === path);
			return [path, rerun === undefined ? { kind: CAUSE.unchanged, age: evidence.age } : rerun.cause];
		}),
	);
}

/** The message for a feature the plan's causes don't state, which the collector listed. */
export const planEntryMissingRefusal = (path: string): string => `the plan has no entry for the feature ${path}, which the collector listed`;

/** Returns the line a rehearsal lists for the feature `placed` places: its state and why, and why it stands where it does. A feature that holds as it was is current and doesn't run.
 *  A feature that its last actuality left untested is skipped, with the line it stopped at, which names the waypoint, and why. A feature that
 *  failed is refuted. Any other feature is stale, with the kind of its cause and the address of what changed. Throws where `causes` doesn't
 *  state the feature, since the plan covers every collected feature. */
export function plannedLine(placed: TPlaced, causes: Readonly<Record<string, TCause>>): string {
	const { path } = placed;
	const cause = causes[path];
	if (cause === undefined) throw new Error(planEntryMissingRefusal(path));
	return `  ${cause.kind === CAUSE.unchanged ? SYMBOLS.feature.glyph : SYMBOLS.running.glyph} ${path} is ${causeSaid(cause)}, and stands ${placedSaid(placed)}`;
}

/** The outcome the evidence recorded where each thing its actuality read holds as it read it, or undefined where one changed. A feature that
 *  failed reads as one that passed, since the question is whether anything changed. An actuality that left a feature untested didn't
 *  check it, so its outcome isn't one a later run reads. */
export function outcomeOf(evidence: TEvidence): TGroupEnded | undefined {
	if (evidence.untested) return undefined;
	const changed = rerunsOf(
		evidence,
		evidence.listed,
		evidence.traces.map((trace) => ({ ...trace, passed: true })),
	);
	if (changed.length > 0) return undefined;
	return evidence.outcome === RECORDED_STATUS.completed || evidence.outcome === RECORDED_STATUS.failed ? evidence.outcome : undefined;
}
