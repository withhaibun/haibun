import { describe, expect, it } from "vitest";
import { ActionsBarSchema } from "./schemas.js";

describe("ActionsBarSchema mode", () => {
	it("states the mode, which the bar's constructor states as search (CA4D7)", () => {
		expect(() => ActionsBarSchema.parse({})).toThrow();
	});

	it("rejects an unknown mode", () => {
		expect(() => ActionsBarSchema.parse({ mode: "browse", showControls: false })).toThrow();
	});
});
