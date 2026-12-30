import { describe, expect, it } from "vitest";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { linesStarting, statedLines } from "./text-completions.js";

const step = (pattern: string) => ({ kind: ENTRY_KIND.step, pattern, stepperName: "VariablesStepper" }) as TStepDefinition;
const outcome = { kind: ENTRY_KIND.waypoint, pattern: "a page at {address} is open", library: "page", description: "opens a page" } as TStepDefinition;
const lines = statedLines([step("set {what} to {value}"), step("show vars"), step("show vars"), outcome]);
const offered = (typed: string) => linesStarting(typed, lines).map(({ phrase }) => phrase);

describe("the lines an editor completes", () => {
	it("states each step once by its pattern, and a waypoint by its outcome, with a stop at each value", () => {
		expect(lines.map(({ phrase, snippet }) => [phrase, snippet])).toEqual([
			["set {what} to {value}", "set ${1:what} to ${2:value}"],
			["show vars", "show vars"],
			["a page at {address} is open", "a page at ${1:address} is open"],
		]);
	});

	it("states a step with its stepper, and a waypoint with its description, as a waypoint with its library", () => {
		expect(lines.map(({ detail }) => detail)).toEqual(["VariablesStepper", "VariablesStepper", "opens a page · waypoint · page"]);
	});

	it("offers the lines the text before the cursor starts, and none for prose or for one letter", () => {
		expect(offered("  Sho")).toEqual(["show vars"]);
		expect(offered("a pa")).toEqual(["a page at {address} is open"]);
		expect(offered("s")).toEqual([]);
		expect(offered("The set of notes")).toEqual([]);
	});
});
