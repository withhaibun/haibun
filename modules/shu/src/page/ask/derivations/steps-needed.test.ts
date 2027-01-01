import { describe, it, expect } from "vitest";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { stepsNeeded } from "./steps-needed.js";

const WRITE = ActionSchema.parse("Graph:write");
const READ = ActionSchema.parse("Graph:read");
const STEP = stepMethodName("GraphStepper", "createTyped");
const OTHER = stepMethodName("GraphStepper", "updateVertex");
const CALLED = { persistedAs: "Agent", id: "another" };
const call = (args: Record<string, unknown>, requires = { step: STEP, actions: [WRITE] }) => ({ step: STEP, action: WRITE, args, requires });
const request = (reason: string, actions = [WRITE]) => ({ step: STEP, actions, reason });

describe("the steps a turn needs permission for", () => {
	it("name a step once, however often the agent asked for it and was refused it, with every action, reason and call", () => {
		const calls = [call({ n: 1 }), call({ n: 2 })];
		expect(stepsNeeded({ requested: [request("to write", [READ]), request("to write"), request("again")], refused: calls, denied: [] })).toEqual([
			{ allowed: { step: STEP, actions: [READ, WRITE] }, reasons: ["to write", "again"], calls, denied: false },
		]);
	});

	it("keep the step of another agent apart, and the step beneath a call is the one needed", () => {
		const needed = stepsNeeded({ requested: [request("to write"), { ...request("to write"), agent: CALLED }], refused: [call({}, { step: OTHER, actions: [WRITE] })], denied: [] });
		expect(needed.map(({ allowed }) => [allowed.agent, allowed.step])).toEqual([
			[undefined, STEP],
			[CALLED, STEP],
			[undefined, OTHER],
		]);
	});

	it("state a step declined whether the agent asked for it or was refused it", () => {
		const denied = [{ step: STEP, actions: [WRITE] }];
		expect(stepsNeeded({ requested: [], refused: [call({})], denied })[0]?.denied).toBe(true);
		expect(stepsNeeded({ requested: [{ ...request("to write"), agent: CALLED }], refused: [], denied })[0]?.denied).toBe(false);
	});
});
