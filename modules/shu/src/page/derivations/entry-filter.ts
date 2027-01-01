/**
 * Which entries of the unification a reader lists: those of one verdict, those whose work is at one status, or both. Each choice states how many entries it lists beside the other, so a reader sees what a press
 * lists before it.
 */
import type { TEntry, TSection } from "./unification-entries.js";

/** The choice that lists every entry. */
export const EVERY = "all";
/** What an entry is listed by, each as the word the entry states: its verdict, and how far its work is. */
const FACETS = { verdict: ({ state }: TEntry): string | undefined => state, work: ({ work }: TEntry): string | undefined => work } as const;
export type TEntryFacet = keyof typeof FACETS;
/** What a reader chose of each facet, where they chose. */
export type TEntryFilter = { readonly [F in TEntryFacet]?: string };

const lists = (filter: TEntryFilter, entry: TEntry): boolean =>
	(Object.keys(FACETS) as TEntryFacet[]).every((facet) => filter[facet] === undefined || filter[facet] === FACETS[facet](entry));

/** Returns `sections` with the entries that `filter` lists, without a section it leaves empty. */
export const filteredSections = (sections: readonly TSection[], filter: TEntryFilter): TSection[] =>
	sections.map((section) => ({ ...section, entries: section.entries.filter((entry) => lists(filter, entry)) })).filter(({ entries }) => entries.length > 0);

/** Returns the choices of `facet` over `sections`, every entry first, each with how many entries it lists under the other facet's choice, or none where the entries state at most one word of it. The chosen one is offered
 *  though it lists none, so a reader can leave it. */
export function facetChoices(sections: readonly TSection[], filter: TEntryFilter, facet: TEntryFacet): { readonly value: string; readonly count: number }[] {
	const beside = { ...filter, [facet]: undefined };
	const entries = sections.flatMap(({ entries: held }) => held);
	const words = [...new Set([...entries.flatMap((entry) => FACETS[facet](entry) ?? []), ...[filter[facet] ?? []].flat()])];
	if (words.length < 2) return [];
	const listed = entries.filter((entry) => lists(beside, entry));
	return [{ value: EVERY, count: listed.length }, ...words.map((value) => ({ value, count: listed.filter((entry) => FACETS[facet](entry) === value).length }))];
}
