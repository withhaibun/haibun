import { describe, expect, it } from "vitest";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { EVERY, facetChoices, filteredSections, type TEntryFilter } from "./entry-filter.js";
import type { TEntry, TSection } from "./unification-entries.js";

const entry = (name: string, state: TEntry["state"], work?: TEntry["work"]) => ({ name, address: name, state, ...(work === undefined ? {} : { work }) }) as TEntry;
const section = (key: TSection["key"], ...entries: TEntry[]): TSection => ({ key, label: key, types: [], holds: key, entries });
const SECTIONS = [
	section("TestRequirement", entry("a", BADGE_STATE.proved, "completed"), entry("b", BADGE_STATE.unknown, "completed"), entry("c", BADGE_STATE.unknown, "potential")),
	section("goal", entry("d", BADGE_STATE.unknown), entry("e", BADGE_STATE.refuted)),
];
const [VERDICTS, WORKS] = [
	[undefined, BADGE_STATE.proved, BADGE_STATE.unknown, BADGE_STATE.refuted, BADGE_STATE.stale],
	[undefined, "completed", "potential", "failed"],
];
const FILTERS = VERDICTS.flatMap((verdict) => WORKS.map((work): TEntryFilter => ({ verdict, work })));
const listedUnder = (filter: TEntryFilter): TEntry[] => filteredSections(SECTIONS, filter).flatMap(({ entries }) => entries);

describe("the entries a reader lists", () => {
	it.each(FILTERS)("are those of the verdict $verdict and the work $work, in their sections, none of which is empty", (filter) => {
		const all = SECTIONS.flatMap(({ entries }) => entries);
		expect(listedUnder(filter)).toEqual(all.filter(({ state, work }) => (filter.verdict ?? state) === state && (filter.work ?? work) === work));
		expect(filteredSections(SECTIONS, filter).every(({ entries }) => entries.length > 0)).toBe(true);
	});

	it.each(FILTERS)("are as many as each choice states beside the verdict $verdict and the work $work, and the chosen one is offered", (filter) => {
		for (const facet of ["verdict", "work"] as const) {
			const choices = facetChoices(SECTIONS, filter, facet);
			for (const { value, count } of choices) expect(count, `${facet} ${value}`).toBe(listedUnder({ ...filter, [facet]: value === EVERY ? undefined : value }).length);
			expect(choices.map(({ value }) => value)).toContain(filter[facet] ?? EVERY);
		}
	});

	it("offers no choice where the entries state one word, since each choice would list the same", () => {
		const alike = [section("goal", entry("d", BADGE_STATE.unknown), entry("f", BADGE_STATE.unknown))];
		expect([facetChoices(alike, {}, "verdict"), facetChoices(alike, {}, "work")]).toEqual([[], []]);
	});
});
