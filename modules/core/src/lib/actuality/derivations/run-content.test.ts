/** Whether two runs of a feature wrote the same content: what only the actuality gives doesn't make a write differ, and anything else does. */
import { describe, expect, it } from "vitest";
import { contentAddress } from "../../domains/content-address.js";
import { WRITE_VERB } from "../../records/domains/unit.js";
import type { TObservedWrite } from "../domains/feature-trace.js";
import { RunContent } from "./run-content.js";

const STEP = "Step";
const [FIRST, SECOND] = [Date.parse("2026-12-27T10:00:00.500Z"), Date.parse("2026-12-28T11:00:00.250Z")];
const at = (instant: number) => new Date(instant).toISOString();
const NOTE = "Note";
type TFields = Record<string, unknown>;
const note = (id: string, fields: TFields, given: Partial<TObservedWrite["parts"][number]> = {}) => ({ label: NOTE, id, fields: { id, ...fields }, edges: [], ...given });
const create = (...parts: TObservedWrite["parts"][number][]): TObservedWrite => ({ verb: WRITE_VERB.create, parts });

/** What the writes that `writes` states of the actuality that started at `started` state, each a second later than the one before. */
function run(started: number, name: string, writes: (started: number, name: string) => readonly TObservedWrite[]): string[] {
	const content = new RunContent(name, started, (label) => label === STEP);
	return writes(started, name).flatMap((write, nth) => content.textsOf(write, started + 1000 * (nth + 1)));
}
/** Whether two runs state the same, where each states `writes` of its own start and name, and `others` in place of them in the second run. */
const same = (writes: Parameters<typeof run>[2], others = writes) => JSON.stringify(run(FIRST, "111-1", writes)) === JSON.stringify(run(SECOND, "222-4", others));

const edge = (rel: string, label: string, id: string) => ({ rel, label, id });

describe("what the writes of a feature state apart from the actuality", () => {
	it("is the same for an instant of the actuality, to the second too, its feature's name, and the step that wrote the record", () => {
		expect(same((started) => [create(note("n1", { generatedAtTime: at(started + 10), said: `at ${at(started).replace(".500", "").replace(".250", "")}` }))])).toBe(true);
		expect(same((_, name) => [create(note("n1", { wrote: `${name}.0.1` }))])).toBe(true);
		expect(same((_, name) => [create(note("n1", {}, { edges: [edge("wasGeneratedBy", STEP, `${name}.0.1`)] }))])).toBe(true);
	});

	it("differs for an instant outside the actuality, and for any other field, edge or write", () => {
		const starts = (day: string) => () => [create(note("n1", { startTime: `${day}T00:00:00Z` }))];
		expect(same(starts("2027-01-01"), starts("2027-01-02"))).toBe(false);
		const says = (text: string) => () => [create(note("n1", { text }))];
		expect(same(says("a"), says("b"))).toBe(false);
		const links = (id: string) => () => [create(note("n1", {}, { edges: [edge("about", NOTE, id)] }))];
		expect(same(links("n2"), links("n3"))).toBe(false);
		const cites = (step: string) => (_: number, name: string) => [create(note("n1", {}, { edges: [edge("about", STEP, `${name}.${step}`)] }))];
		expect(same(cites("0.1")), "a link to a step of the feature").toBe(true);
		expect(same(cites("0.1"), cites("0.2")), "a link to another step of the feature").toBe(false);
		expect(
			same(says("a"), () => [create(note("n1", { text: "a" })), create(note("n1", { text: "a" }))]),
			"a second write of the same",
		).toBe(false);
	});

	it("is the same for an id the store made, or made from what the record states, wherever the feature's writes name it", () => {
		const ids = { made: (started: number) => `urn:uuid:00000000-0000-4000-8000-${String(started).slice(-12)}`, address: (started: number) => contentAddress(NOTE, [at(started)]) };
		for (const [kind, idOf] of Object.entries(ids)) {
			const given = kind === "made" ? { made: true as const } : {};
			expect(
				same((started) => [create(note(idOf(started), { text: "a" }, given)), create(note("n2", { about: `Note:${idOf(started)}` }))]),
				kind,
			).toBe(true);
			expect(
				same(
					(started) => [create(note(idOf(started), { text: "a" }, given))],
					(started) => [create(note(idOf(started), { text: "b" }, given))],
				),
				`${kind}, of other content`,
			).toBe(false);
		}
	});

	it("differs for an id a feature states, and for one of a record it didn't create", () => {
		const [one, other] = [contentAddress(NOTE, ["one"]), contentAddress(NOTE, ["other"])];
		const states = (id: string) => () => [create(note(id, { text: "a" }))];
		expect(same(states("n1"), states("n2"))).toBe(false);
		expect(same(states("urn:uuid:00000000-0000-4000-8000-000000000001"), states("urn:uuid:00000000-0000-4000-8000-000000000002"))).toBe(false);
		const merges = (id: string) => () => [{ verb: WRITE_VERB.merge, parts: [note(id, { text: "a" })] }];
		expect(same(merges(one), merges(other))).toBe(false);
	});
});
