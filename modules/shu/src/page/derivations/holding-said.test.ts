/** What the page holds with the records it has open, which it adds to the open work of the read. */
import { describe, expect, it } from "vitest";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { HOLDING } from "@haibun/core/lib/domains/holding.js";
import { heldOf, holdingsShown } from "../../test/holdings-fixture.js";
import { withOpenWork } from "./holding-said.js";

const NOTE = DomainKeySchema.parse("note");
const open = (id: string) => ({ persistedAs: "Note", id, domains: [NOTE] });
const workOf = (held: ReturnType<typeof withOpenWork>) => held.categories.find(({ category }) => category === HOLDING.workspace);
const ids = (held: ReturnType<typeof withOpenWork>) => workOf(held)?.held.map(({ total, records }) => [total, records.map(({ id }) => id)]);

describe("the open work with the records the page has open", () => {
	it("counts a record the read doesn't hold, once for the column and the subject that name it", () => {
		const held = withOpenWork(holdingsShown({}), [open("a"), open("a")]);
		expect([workOf(held)?.total, ids(held)]).toEqual([1, [[1, ["a"]]]]);
	});

	it("states a record the read lists once, and counts none that can be among those it counts and doesn't list", () => {
		const listed = holdingsShown({ workspace: [heldOf(NOTE, "Note", ["a"])] });
		expect(ids(withOpenWork(listed, [open("a")]))).toEqual([[1, ["a"]]]);
		const more = holdingsShown({ workspace: [heldOf(NOTE, "Note", ["a"], 7)] });
		expect(ids(withOpenWork(more, [open("b")]))).toEqual([[7, ["b", "a"]]]);
	});

	it("changes no other category", () => {
		const held = holdingsShown({ fact: [heldOf("fact", "SeqPath", ["0.1"])] });
		const others = (one: ReturnType<typeof withOpenWork>) => one.categories.filter(({ category }) => category !== HOLDING.workspace);
		expect(others(withOpenWork(held, [open("a")]))).toEqual(others(held));
	});
});
