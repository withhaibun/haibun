import { describe, expect, it } from "vitest";
import { causeLineOf } from "./refusal.js";
import { PAGE_AGAIN } from "../domains/refusal.js";
import { CausedRefusal, remedySaid, unprovenRefusal } from "@haibun/core/lib/rpc-wire.js";
import { REFUSAL_CAUSE, causeSaid } from "@haibun/core/lib/domains/refusal.js";

describe("causeLineOf", () => {
	it("states a structured refusal's cause from its data, without the remedy its error text states", () => {
		const remedy = { do: "edit", field: "disjointWith" } as const;
		const refused = { cause: REFUSAL_CAUSE.invalid, field: "disjointWith", issue: "undeclared-type" } as const;
		const refusal = { refused, remedy, error: `VariablesStepper-declareType: ${causeSaid(refused)} (${remedySaid(remedy)})` };
		expect(causeLineOf(refusal)).toBe(causeSaid(refused));
		expect(causeLineOf(refusal)).not.toContain(remedySaid(remedy));
	});

	it("states the cause of a refusal whose remedy opens the page's key without the remedy's text", () => {
		const refusal = unprovenRefusal("The address names the type Nonesuch");
		expect(causeLineOf(refusal)).toBe("refused" in refusal ? causeSaid(refusal.refused) : "");
		expect(causeLineOf(refusal)).not.toContain("sign the call");
	});

	it("states a failure's message as its cause", () => {
		expect(causeLineOf({ error: "the site didn't respond", remedy: PAGE_AGAIN })).toBe("the site didn't respond");
	});

	it("states the cause of a refusal a throw carries", () => {
		const thrown = new CausedRefusal({ cause: REFUSAL_CAUSE.invalid, field: "x", issue: "too_small" }, { do: "edit", field: "x" });
		expect(causeLineOf({ error: thrown.message, refused: thrown.refused, remedy: thrown.remedy })).toBe(causeSaid(thrown.refused));
	});
});
