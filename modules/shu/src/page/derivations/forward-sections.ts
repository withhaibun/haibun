/**
 * What the Unification view's forward direction lists: the steps the page may call now, then in sections each goal and each criterion of a waypoint that steps lead to from what the page holds, and each that they would lead to with one permission the page lacks, or with a granted change request. An
 * entry is the goal's or the criterion's own (`unification-entries.ts`), with why it is listed here in place of why it holds its verdict, so its row and its column are those of every other entry.
 */
import { outcomeAddress, type THoldings, type TLacking, type TPathStep, type TReachable, type TReachedOutcome, type TReady } from "@haibun/core/lib/domains/holdings.js";
import { LACK, type TLack } from "@haibun/core/lib/domains/lacks.js";
import { TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { CRITERION_CLASS } from "@haibun/core/lib/domains/goal-resolution.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { UNIFICATION_SECTION } from "../../domains/elements.js";
import type { TPhraseKey } from "../../domains/guide.js";
import { accessNeeded, listed } from "./access-needed.js";
import { counted, FORWARD, GOALS, type TEntry, type TForwardSection, type TSection } from "./unification-entries.js";

/** The key of the list of the steps the page may call now, which precedes the sections. */
export const READY = "ready";
/** The phrase that explains each section's name, which the guide has for each. */
const SECTION_PHRASE = {
	[CRITERION_CLASS.requirement]: "requirement",
	[TEST_CASE_KIND.waypoint]: "waypoint",
	[TEST_CASE_KIND.watchedStatement]: "watchedStatement",
	[TEST_CASE_KIND.feature]: "feature",
	[TEST_CASE_KIND.claim]: "claim",
	[TEST_CASE_KIND.quorum]: "quorum",
	[TEST_CASE_KIND.check]: "check",
	[GOALS]: "goal",
	[READY]: "ready",
	[FORWARD.reachable]: "reachable",
	[FORWARD.lacking]: "lacking",
} as const satisfies Record<TSection["key"] | typeof READY, TPhraseKey>;
/** Returns the phrase of the guide that explains the section `key`. */
export const sectionPhrase = (key: keyof typeof SECTION_PHRASE): TPhraseKey => SECTION_PHRASE[key];

type TNameOf = (domain: string) => string;
/** What the steps of a path lack of one kind, each once, in the order the path calls them. */
const lackedOf = <K extends TLack["kind"]>(path: readonly TPathStep[], kind: K): Extract<TLack, { kind: K }>[] => {
	const lacked = path.flatMap(({ lacks }) => lacks.filter((lack): lack is Extract<TLack, { kind: K }> => lack.kind === kind));
	return [...new Map(lacked.map((lack) => [JSON.stringify(lack), lack])).values()];
};
/** What the last step of a path uses, and what its caller enters along the path, or an empty text where it uses nothing. */
function takesSaid(path: readonly TPathStep[], nameOf: TNameOf): string {
	const { from } = itemAt(path, path.length - 1);
	const supplied = lackedOf(path, LACK.domain).map(({ domain }) => nameOf(domain));
	return [...(from.length === 0 ? [] : [`uses ${listed(from.map(nameOf))}`]), ...(supplied.length === 0 ? [] : [`you enter ${listed(supplied)}`])].join("; ");
}
/** The steps of a path in the order a person runs them, and what they use. */
function pathSaid(path: readonly TPathStep[], nameOf: TNameOf): string {
	const takes = takesSaid(path, nameOf);
	return `run ${path.map(({ stepName }) => stepName).join(", then ")}${takes === "" ? "" : ` (${takes})`}`;
}

/** How to reach an outcome: the number of steps, the steps with what they use, and how many other steps produce it as directly. */
export function reachableSaid({ path, by }: Pick<TReachable["outcomes"][number], "path" | "by">, nameOf: TNameOf): string {
	const others = by.length === 1 ? "" : `. ${counted(by.length - 1, "other step")} ${by.length === 2 ? "produces" : "produce"} it too`;
	return `${counted(path.length, "step")} away: ${pathSaid(path, nameOf)}${others}`;
}
/** What an outcome needs: what the access of its last step lacks, and the steps that would then reach it. */
export const lackingSaid = ({ path }: TLacking["steps"][number], nameOf: TNameOf): string => `${accessNeeded(itemAt(path, path.length - 1).lacks)}; then ${pathSaid(path, nameOf)}`;

/** The list of the steps the page may call now, each with what it takes, as the view draws it. */
export type TReadySteps = Pick<TSection, "label" | "cut"> & { readonly total: number; readonly steps: readonly { readonly method: TStepMethod; readonly takes: string }[] };
/** Returns the steps the page may call now, or undefined where there are none. `nameOf` names a domain a step takes. */
export function readyStepsOf({ total, steps }: TReady, nameOf: TNameOf): TReadySteps | undefined {
	if (total === 0) return undefined;
	const cut = steps.length < total ? `These are the first ${steps.length} of ${total}.` : "";
	const stated = steps.map((step) => ({ method: step.method, takes: takesSaid([step], nameOf) }));
	return { label: UNIFICATION_SECTION[READY], cut, total, steps: stated };
}

/** What a section states where the read lists the nearest of what it derived. */
const cutSaid = (listed: number, total: number, of: string): string => (listed < total ? `These are the nearest ${listed} of ${total} ${of}.` : "");

/** Returns the sections of what `holdings` reaches, each of whose entries is `entryOf` its outcome: a goal's entry, also where the unification was read before the goal was declared, or a
 *  criterion's, or undefined for a criterion the unification was read before, which its next read lists. `nameOf` names a domain that a step takes, which needn't be a goal. */
export function forwardSectionsOf({ reachable, lacking }: THoldings, entryOf: (outcome: TReachedOutcome) => TEntry | undefined, nameOf: TNameOf): TSection[] {
	const at = (key: TForwardSection, outcome: TReachedOutcome, why: string): TEntry[] => {
		const entry = entryOf(outcome);
		return entry === undefined ? [] : [{ ...entry, section: key, why }];
	};
	const nearest = new Map<string, { outcome: TReachedOutcome; step: TLacking["steps"][number] }>();
	for (const step of lacking.steps) for (const outcome of step.outcomes) if (!nearest.has(outcomeAddress(outcome))) nearest.set(outcomeAddress(outcome), { outcome, step });
	const section = (key: TForwardSection, listing: readonly TEntry[], cut: string): TSection => ({ key, label: UNIFICATION_SECTION[key], cut, entries: listing });
	return [
		section(
			FORWARD.reachable,
			reachable.outcomes.flatMap((reached) => at(FORWARD.reachable, reached.outcome, reachableSaid(reached, nameOf))),
			cutSaid(reachable.outcomes.length, reachable.total, "results"),
		),
		section(
			FORWARD.lacking,
			[...nearest.values()].flatMap(({ outcome, step }) => at(FORWARD.lacking, outcome, lackingSaid(step, nameOf))),
			cutSaid(lacking.steps.length, lacking.total, "steps"),
		),
	].filter(({ entries: held }) => held.length > 0);
}
