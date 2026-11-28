import { describe, expect, it } from "vitest";
import { cardPageRefusal, offeredLinksOf } from "./read-records.js";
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
