import { describe, expect, it } from "vitest";
import { heldTurnServes, type THeldTurn } from "./held-turn.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const OPENS = stepMethodName("AskingStepper", "openTurn");
const HELD: THeldTurn = {
	method: OPENS,
	delegation: { id: "urn:uuid:turn" },
	wanted: [`Read:${Access.private}`, "LlmStepper:ask"],
	turnActions: ["LlmStepper:ask"],
	opened: 1_000,
	expires: 11_000,
};

describe("the delegation a page holds for its turns", () => {
	it("goes with a later question that names the actions it grants, in any order, while half its key's span remains", () => {
		expect(heldTurnServes(HELD, OPENS, ["LlmStepper:ask", `Read:${Access.private}`], 2_000)).toBe(true);
		expect(heldTurnServes(HELD, OPENS, HELD.wanted, 6_000), "at half the span").toBe(true);
	});

	it("gives way to another key once less than half its span remains, or the question names other actions", () => {
		expect(heldTurnServes(HELD, OPENS, HELD.wanted, 6_001), "past half the span").toBe(false);
		expect(heldTurnServes(HELD, OPENS, [`Read:${Access.public}`, "LlmStepper:ask"], 2_000), "another read level").toBe(false);
		expect(heldTurnServes(HELD, OPENS, [...HELD.wanted, "WebPlaywright:act"], 2_000), "an action the reader allowed since").toBe(false);
		expect(heldTurnServes(HELD, stepMethodName("OtherStepper", "openTurn"), HELD.wanted, 2_000), "a conversation of another stepper").toBe(false);
	});
});
