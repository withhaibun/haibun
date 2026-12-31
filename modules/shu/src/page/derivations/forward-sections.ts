/**
 * What the Unification view's forward direction lists: the steps the page may call now, then in sections each goal and each criterion of a waypoint that steps lead to from what the page holds, and each that they would lead to with one action the page lacks. An
 * entry is the goal's or the criterion's own (`unification-entries.ts`), with why it is listed here in place of why it holds its verdict, so its row and its column are those of every other entry.
 */
import {
	LACK,
	outcomeAddress,
	type THoldings,
	type TLack,
	type TLacking,
	type TPathStep,
	type TReachable,
	type TReachedOutcome,
	type TReady,
} from "@haibun/core/lib/domains/holdings.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { PROGRAM_SYMBOL } from "@haibun/core/lib/domains/logic-symbols.js";
import { UNIFICATION_SECTION } from "../../domains/elements.js";
import { counted, FORWARD, type TEntry, type TForwardSection, type TSection } from "./unification-entries.js";

/** The key of the list of the steps the page may call now, which precedes the sections. */
export const READY = "ready";
/** What each section of the forward direction lists, in one line. */
export const FORWARD_HOLDS: Record<TForwardSection, string> = {
	reachable: "What steps lead to from what this page holds, the nearest first. No step was called, so each is reachable, and its badge states its verdict.",
	lacking: "What a step would lead to with one action that this page doesn't hold. An entry's column requests the action.",
};
/** What the list of the steps ready to call holds, in one line. */
const READY_HOLDS = "The steps this page may call now, those that take what it holds first. A step's link opens the step.";
/** The rule each list is made by, in the notation of its logic. */
const NOTATION: Record<TForwardSection | typeof READY, string> = {
	ready: `held ${PROGRAM_SYMBOL.derives} step`,
	reachable: `held ${PROGRAM_SYMBOL.derives} domain, criterion`,
	lacking: `held, action ${PROGRAM_SYMBOL.derives} domain, criterion`,
};

/** Returns the names joined as a sentence lists them. */
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

type TNameOf = (domain: string) => string;
/** What the steps of a path lack of one kind, each once, in the order the path calls them. */
const lackedOf = <K extends TLack["kind"]>(path: readonly TPathStep[], kind: K): Extract<TLack, { kind: K }>[] => {
	const lacked = path.flatMap(({ lacks }) => lacks.filter((lack): lack is Extract<TLack, { kind: K }> => lack.kind === kind));
	return [...new Map(lacked.map((lack) => [JSON.stringify(lack), lack])).values()];
};
/** What the last step of a path takes, and what its caller supplies along the path, or an empty text where it takes nothing. */
function takesSaid(path: readonly TPathStep[], nameOf: TNameOf): string {
	const { from } = itemAt(path, path.length - 1);
	const supplied = lackedOf(path, LACK.domain).map(({ domain }) => nameOf(domain));
	return [...(from.length === 0 ? [] : [`from ${listed(from.map(nameOf))}`]), ...(supplied.length === 0 ? [] : [`once you supply ${listed(supplied)}`])].join(", ");
}
/** How a path returns its outcome: its steps in the order they are called, and what they take. */
function pathSaid(path: readonly TPathStep[], nameOf: TNameOf): string {
	const takes = takesSaid(path, nameOf);
	return `${path.map(({ stepName }) => stepName).join(", then ")} returns it${takes === "" ? "" : ` ${takes}`}`;
}

/** Why an outcome is reachable: the path of steps that reaches it, with what the steps take and lack, and how many other steps return it as near. */
export function reachableSaid({ path, by }: Pick<TReachable["outcomes"][number], "path" | "by">, nameOf: TNameOf): string {
	const others = by.length === 1 ? "" : `. ${counted(by.length - 1, "other step")} ${by.length === 2 ? "returns" : "return"} it too`;
	return `reachable in ${counted(path.length, "step")}: ${pathSaid(path, nameOf)}${others}`;
}
/** Why an outcome is one action away: the path of steps that would reach it, and the action its last step requires. */
const lackingSaid = ({ path }: TLacking["steps"][number], nameOf: TNameOf): string =>
	`${pathSaid(path, nameOf)}, and requires ${listed(lackedOf(path, LACK.action).map(({ action }) => action))}, which this page doesn't hold`;

/** The list of the steps the page may call now, each with what it takes, as the view draws it. */
export type TReadySteps = Pick<TSection, "label" | "notation" | "holds"> & {
	readonly total: number;
	readonly steps: readonly { readonly method: TStepMethod; readonly takes: string }[];
};
/** Returns the steps the page may call now, or undefined where there are none. `nameOf` names a domain a step takes. */
export function readyStepsOf({ total, steps }: TReady, nameOf: TNameOf): TReadySteps | undefined {
	if (total === 0) return undefined;
	const cut = steps.length < total ? ` It lists the first ${steps.length} of ${total}.` : "";
	const stated = steps.map((step) => ({ method: step.method, takes: takesSaid([step], nameOf) }));
	return { label: UNIFICATION_SECTION[READY], notation: NOTATION[READY], holds: `${READY_HOLDS}${cut}`, total, steps: stated };
}

/** What a section states where the read lists the nearest of what it derived. */
const cutSaid = (listed: number, total: number, of: string): string => (listed < total ? ` It reads the nearest ${listed} of ${total} ${of}.` : "");

/** Returns the sections of what `holdings` reaches, each of whose entries is `entryOf` its outcome: a goal's entry, also where the unification was read before the goal was declared, or a
 *  criterion's, or undefined for a criterion the unification was read before, which its next read lists. `nameOf` names a domain that a step takes, which needn't be a goal. */
export function forwardSectionsOf({ reachable, lacking }: THoldings, entryOf: (outcome: TReachedOutcome) => TEntry | undefined, nameOf: TNameOf): TSection[] {
	const at = (key: TForwardSection, outcome: TReachedOutcome, why: string): TEntry[] => {
		const entry = entryOf(outcome);
		return entry === undefined ? [] : [{ ...entry, section: key, why }];
	};
	const nearest = new Map<string, { outcome: TReachedOutcome; step: TLacking["steps"][number] }>();
	for (const step of lacking.steps) for (const outcome of step.outcomes) if (!nearest.has(outcomeAddress(outcome))) nearest.set(outcomeAddress(outcome), { outcome, step });
	const section = (key: TForwardSection, listing: readonly TEntry[], cut: string): TSection => ({
		key,
		label: UNIFICATION_SECTION[key],
		types: [],
		notation: NOTATION[key],
		holds: `${FORWARD_HOLDS[key]}${cut}`,
		entries: listing,
	});
	return [
		section(
			FORWARD.reachable,
			reachable.outcomes.flatMap((reached) => at(FORWARD.reachable, reached.outcome, reachableSaid(reached, nameOf))),
			cutSaid(reachable.outcomes.length, reachable.total, "outcomes"),
		),
		section(
			FORWARD.lacking,
			[...nearest.values()].flatMap(({ outcome, step }) => at(FORWARD.lacking, outcome, lackingSaid(step, nameOf))),
			cutSaid(lacking.steps.length, lacking.total, "steps"),
		),
	].filter(({ entries: held }) => held.length > 0);
}
