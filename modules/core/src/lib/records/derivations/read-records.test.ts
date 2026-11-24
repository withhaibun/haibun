import { describe, expect, it } from "vitest";
import { offeredLinksOf } from "./read-records.js";

describe("offeredLinksOf", () => {
	it("offers calls with a single id param and skips calls whose params come from record fields", () => {
		const links = offeredLinksOf(
			{
				approve: { method: "Stepper-approve", param: "request", summary: "Approve this request" },
				deliver: { method: "FederationStepper-deliver", params: ["activity", "sender", "inbox"], summary: "Deliver again" },
			},
			"req-1",
		);
		expect(links).toEqual({ approve: { method: "Stepper-approve", params: { request: { id: "req-1" } }, summary: "Approve this request" } });
	});
});
