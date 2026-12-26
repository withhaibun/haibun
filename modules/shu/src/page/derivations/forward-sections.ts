/**
 * The sections of the Unification view's forward direction: each goal that steps lead to from what the page holds, and each that they would lead to with one action the page lacks. An
 * entry is the goal's own (`unification-entries.ts`), with why it is listed here in place of why it holds its verdict, so its row and its column are those of every other entry.
 */
import type { THoldings, TLacking, TReachable } from "@haibun/core/lib/domains/holdings.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { PROGRAM_SYMBOL } from "@haibun/core/lib/domains/logic-symbols.js";
import { UNIFICATION_SECTION } from "../../domains/elements.js";
import { counted, FORWARD, type TEntry, type TForwardSection, type TSection } from "./unification-entries.js";

/** What each section of the forward direction lists, in one line. */
export const FORWARD_HOLDS: Record<TForwardSection, string> = {
	reachable: "What steps lead to from what this page holds, the nearest first. No step was called, so each is reachable, and its badge states its verdict.",
	lacking: "What a step would lead to with one action that this page doesn't hold. An entry's column requests the action.",
};
/** The rule each section lists by, in the notation of its logic. */
const NOTATION: Record<TForwardSection, string> = { reachable: `held ${PROGRAM_SYMBOL.derives} domain`, lacking: `held, action ${PROGRAM_SYMBOL.derives} domain` };

/** Returns the names joined as a sentence lists them. */
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Why a domain is reachable: how far it is, and the first step that reaches it, with what the step takes. */
export function reachableSaid({ round, by }: TReachable["domains"][number], nameOf: (domain: string) => string): string {
	const { stepName, from, supplies } = itemAt(by, 0);
	const takes = from.length === 0 ? "" : ` from ${listed(from.map(nameOf))}`;
	const supplied = supplies.length === 0 ? "" : `, once you supply ${listed(supplies.map(nameOf))}`;
	const others = by.length === 1 ? "" : `. ${counted(by.length - 1, "other step")} ${by.length === 2 ? "does" : "do"} too`;
	return `reachable in ${counted(round, "step")}: ${stepName} returns it${takes}${supplied}${others}`;
}

/** What a section states where the read lists the nearest of what it derived. */
const cutSaid = (listed: number, total: number, of: string): string => (listed < total ? ` It reads the nearest ${listed} of ${total} ${of}.` : "");

/** Returns the sections of what `holdings` reaches, each of whose entries is `goalOf` its domain: the entry of any goal, since what the page holds and the unification are two reads, and one can
 *  name a goal that the other was read before. `nameOf` names a domain that a step takes, which needn't be a goal. */
export function forwardSectionsOf({ reachable, lacking }: THoldings, goalOf: (domain: string) => TEntry, nameOf: (domain: string) => string): TSection[] {
	const at = (key: TForwardSection, domain: string, why: string): TEntry => ({ ...goalOf(domain), section: key, why });
	const nearest = new Map<string, TLacking["steps"][number]>();
	for (const step of lacking.steps) for (const domain of step.domains) if (!nearest.has(domain)) nearest.set(domain, step);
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
			reachable.domains.map((reached) => at(FORWARD.reachable, reached.domain, reachableSaid(reached, nameOf))),
			cutSaid(reachable.domains.length, reachable.total, "domains"),
		),
		section(
			FORWARD.lacking,
			[...nearest].map(([domain, { stepName, requires }]) => at(FORWARD.lacking, domain, `${stepName} returns it, and requires ${requires}, which this page doesn't hold`)),
			cutSaid(lacking.steps.length, lacking.total, "steps"),
		),
	].filter(({ entries: held }) => held.length > 0);
}
