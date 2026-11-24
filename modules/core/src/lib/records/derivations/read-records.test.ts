import { describe, expect, it } from "vitest";
import { offeredLinksOf } from "./read-records.js";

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
