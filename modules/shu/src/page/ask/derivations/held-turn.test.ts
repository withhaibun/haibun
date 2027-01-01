import { describe, expect, it } from "vitest";
import { heldTurnServes, type THeldTurn } from "./held-turn.js";
import { givenToTurn, type TGivenToTurn } from "./given-to-turn.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const OPENS = stepMethodName("AskingStepper", "openTurn");
const ASKS = "LlmStepper:ask";
const GIVEN: TGivenToTurn = { reads: Access.confidential, uses: [ASKS], conversation: true };
const HELD: THeldTurn = { method: OPENS, delegations: [{ id: "urn:uuid:turn" }], given: GIVEN, turnActions: [ASKS], opened: 1_000, expires: 11_000 };

describe("the delegations a page holds for the turns of a conversation", () => {
	it("go with a later question that gives the same, while half their key's span remains", () => {
		expect(heldTurnServes(HELD, OPENS, { ...GIVEN, uses: [ASKS] }, 2_000)).toBe(true);
		expect(heldTurnServes(HELD, OPENS, GIVEN, 6_000), "at half the span").toBe(true);
	});

	it("give way to another key once less than half its span remains, or the question gives something else", () => {
		expect(heldTurnServes(HELD, OPENS, GIVEN, 6_001), "past half the span").toBe(false);
		expect(heldTurnServes(HELD, OPENS, { ...GIVEN, reads: Access.unrestricted }, 2_000), "another read level").toBe(false);
		expect(heldTurnServes(HELD, OPENS, { ...GIVEN, uses: [ASKS, "WebPlaywright:act"] }, 2_000), "an action the reader allowed since").toBe(false);
		expect(heldTurnServes(HELD, OPENS, { ...GIVEN, conversation: false }, 2_000), "without the read of its conversation").toBe(false);
		expect(heldTurnServes(HELD, stepMethodName("OtherStepper", "openTurn"), GIVEN, 2_000), "a conversation of another stepper").toBe(false);
	});
});

describe("what a question gives its turn", () => {
	const may = (action: string) => action !== "Graph:write";
	const page = { ceiling: Access.confidential, readLevel: Access.confidential, receives: Access.confidential, may };

	it("reads no more of the instance than its page, its question and its target's host each do", () => {
		expect(givenToTurn(page, []).reads).toBe(Access.confidential);
		for (const narrower of [{ ceiling: Access.unrestricted }, { readLevel: Access.unrestricted }, { receives: Access.unrestricted }])
			expect(givenToTurn({ ...page, ...narrower }, []).reads, JSON.stringify(narrower)).toBe(Access.unrestricted);
	});

	it("reads its own conversation where the page reads confidential records, whatever its question and its host read, and not where the page doesn't", () => {
		expect(givenToTurn({ ...page, readLevel: Access.unrestricted, receives: Access.unrestricted }, []).conversation).toBe(true);
		expect(givenToTurn({ ...page, ceiling: Access.unrestricted }, []).conversation).toBe(false);
	});

	it("uses each action the page may give once", () => {
		expect(givenToTurn(page, [ASKS, "Graph:write", ASKS, "Change:propose"]).uses).toEqual(["Change:propose", ASKS]);
	});
});
