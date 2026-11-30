import { describe, expect, it } from "vitest";
import { cardPageRefusal, offeredLinksOf, readFromRecords, REACHED_EDGES_REFUSAL, type THeldRecord } from "./read-records.js";
import { declaredTypes } from "../../test/declared-types.js";
import { GraphQuerySchema, MAX_REACHED_EDGES } from "../../steps/domains/quad-types.js";
import { MAX_CARD_PAGE_ROWS } from "../../steps/domains/card-projection.js";

const CALLS = {
	approve: { method: "Stepper-approve", param: "request", summary: "Approve this request" },
	deliver: { method: "Stepper-deliver", params: ["activity", "inbox"], summary: "Deliver again" },
};

describe("offeredLinksOf", () => {
	it("offers a call that takes the record by its id, and a call whose params the record's fields hold", () => {
		expect(offeredLinksOf(CALLS, "req-1", { activity: "a-1", inbox: "https://example.org/inbox" })).toEqual({
			approve: { method: "Stepper-approve", params: { request: { id: "req-1" } }, summary: "Approve this request" },
			deliver: { method: "Stepper-deliver", params: { activity: "a-1", inbox: "https://example.org/inbox" }, summary: "Deliver again" },
		});
	});

	it("doesn't offer a call whose params the record doesn't all hold", () => {
		expect(Object.keys(offeredLinksOf(CALLS, "req-1", { activity: "a-1" }))).toEqual(["approve"]);
	});
});

describe("a page presented as cards", () => {
	it("holds up to MAX_CARD_PAGE_ROWS records, and reads one page", () => {
		expect(cardPageRefusal({ present: "card", limit: MAX_CARD_PAGE_ROWS })).toBeUndefined();
		expect(cardPageRefusal({ present: "card" }), "the page a read reads without a limit").toBeUndefined();
		expect(cardPageRefusal({ present: "card", limit: MAX_CARD_PAGE_ROWS + 1 })).toMatch(`1 to ${MAX_CARD_PAGE_ROWS} records as cards`);
		expect(cardPageRefusal({ present: "card", perType: 5 })).toMatch("state a limit in place of perType");
		expect(cardPageRefusal({ present: "card", fields: ["name"] })).toMatch("leave fields out of a card page");
		expect(cardPageRefusal({ limit: MAX_CARD_PAGE_ROWS + 1 }), "a page of rows").toBeUndefined();
	});
});

describe("a read of the records that several records reach", () => {
	const [SOURCE, TARGET] = ["Source", "Target"];
	const declarations = declaredTypes({ [SOURCE]: { relations: { refers: [TARGET], cites: [TARGET] } }, [TARGET]: {} });
	const source = (id: string, edges: number, rel: string): THeldRecord => ({
		id,
		label: SOURCE,
		fields: {},
		edges: Array.from({ length: edges }, (_, n) => ({ rel, label: TARGET, id: `t-${n}` })),
		level: undefined,
	});
	const read = (records: readonly THeldRecord[], via?: string[]) =>
		readFromRecords(records, GraphQuerySchema.parse({ reachedFrom: { records: records.map(({ label, id }) => ({ label, id })), ...(via ? { via } : {}) } }), declarations);

	it(`is refused where its records hold more than ${MAX_REACHED_EDGES} edges through the relations it follows`, () => {
		const held = [source("s-1", MAX_REACHED_EDGES, "refers"), source("s-2", 1, "cites")];
		expect(() => read(held)).toThrow(REACHED_EDGES_REFUSAL);
		expect(read(held, ["cites"]).vertices.length, "the edges of the relations it names").toBe(1);
	});
});
