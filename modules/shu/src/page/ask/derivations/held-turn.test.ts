import { describe, expect, it } from "vitest";
import { heldTurnServes, type THeldTurn } from "./held-turn.js";

const HELD: THeldTurn = { delegation: { id: "urn:uuid:turn" }, wanted: ["Read:private", "LlmStepper:ask"], turnActions: ["LlmStepper:ask"], opened: 1_000, expires: 11_000 };

describe("the delegation a page holds for its turns", () => {
	it("goes with a later question that names the actions it grants, in any order, while half its key's span remains", () => {
		expect(heldTurnServes(HELD, ["LlmStepper:ask", "Read:private"], 2_000)).toBe(true);
		expect(heldTurnServes(HELD, HELD.wanted, 6_000), "at half the span").toBe(true);
	});

	it("gives way to another key once less than half its span remains, or the question names other actions", () => {
		expect(heldTurnServes(HELD, HELD.wanted, 6_001), "past half the span").toBe(false);
		expect(heldTurnServes(HELD, ["Read:public", "LlmStepper:ask"], 2_000), "another read level").toBe(false);
		expect(heldTurnServes(HELD, [...HELD.wanted, "WebPlaywright:act"], 2_000), "an action the reader allowed since").toBe(false);
	});
});
