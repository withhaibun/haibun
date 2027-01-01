import { describe, it, expect } from "vitest";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TStatedGrant } from "@haibun/core/lib/domains/stated-grant.js";
import { stepsNeeded } from "./steps-needed.js";

const WRITE = ActionSchema.parse("Graph:write");
const READ = ActionSchema.parse("Graph:read");
const STEP = stepMethodName("GraphStepper", "createTyped");
const OTHER = stepMethodName("GraphStepper", "updateVertex");
const CALLED = { persistedAs: "Agent", id: "another" };
const GRANT: TStatedGrant = { id: "urn:grant:1", actions: [WRITE], target: "http://page.test", expires: "2099-01-01T00:00:00.000Z" };
const call = (args: Record<string, unknown>, requires = { step: STEP, actions: [WRITE] }) => ({ step: STEP, action: WRITE, args, requires });
const request = (reason: string, actions = [WRITE]) => ({ step: STEP, actions, reason });

describe("the steps a turn needs permission for", () => {
	it("name a step once, however often the agent asked for it and was refused it, with every action, reason and call", () => {
		const calls = [call({ n: 1 }), call({ n: 2 })];
		expect(stepsNeeded({ requested: [request("to write", [READ]), request("to write"), request("again")], refused: calls, decided: [] })).toEqual([
			{ allowed: { step: STEP, actions: [READ, WRITE] }, reasons: ["to write", "again"], calls, decision: undefined },
		]);
	});

	it("keep the step of another agent apart, and the step beneath a call is the one needed", () => {
		const needed = stepsNeeded({
			requested: [request("to write"), { ...request("to write"), agent: CALLED }],
			refused: [call({}, { step: OTHER, actions: [WRITE] })],
			decided: [],
		});
		expect(needed.map(({ allowed }) => [allowed.agent, allowed.step])).toEqual([
			[undefined, STEP],
			[CALLED, STEP],
			[undefined, OTHER],
		]);
	});

	it("state what the reader decided of a step whether the agent asked for it or was refused it, and nothing of a step that now requires an action their permission lacks", () => {
		const allowed = { step: STEP, actions: [WRITE] };
		const declined = [{ allowed }];
		const decisionOf = (of: Partial<Parameters<typeof stepsNeeded>[0]>) => stepsNeeded({ requested: [], refused: [], decided: [], ...of })[0]?.decision;
		expect(decisionOf({ refused: [call({})], decided: declined })).toEqual({ allowed });
		expect(decisionOf({ requested: [{ ...request("to write"), agent: CALLED }], decided: declined }), "another agent's step is decided apart").toBeUndefined();
		const given = [{ allowed, grant: GRANT }];
		expect(decisionOf({ refused: [call({})], decided: given })?.grant?.id).toBe("urn:grant:1");
		expect(decisionOf({ requested: [request("to read it back", [READ])], refused: [call({})], decided: given })).toBeUndefined();
	});
});
