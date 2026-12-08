/**
 * The gate of a feature's waypoints: a waypoint stated outside the feature, without a wayfare, is proved after the feature's heading and before
 * its other lines. A refuted proof fails the feature, and a proof whose service doesn't respond leaves it untested; a proved one lets it run.
 */
import { describe, expect, it } from "vitest";
import { WayfareStepper } from "./wayfare-stepper.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOK, actionUnresponsive } from "../lib/domains/util.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import Haibun from "./haibun-stepper.js";
import { Access } from "../lib/domains/resources.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";

/** The lines of the feature that ran. */
const ran: string[] = [];

/** Reads of a lamp, which a waypoint's proof states, and a line the feature's body runs. */
class Lamp extends AStepper {
	description = "Reads of a lamp for a waypoint's proof, and a line that records it ran.";
	steps = declareSteps({
		lit: { description: TEST_STEP, exact: "the lamp is lit", readsAt: Access.public, contract: { read: true }, action: () => actionOK() },
		broken: { description: TEST_STEP, exact: "the lamp is broken", readsAt: Access.public, contract: { read: true }, action: () => actionNotOK("the bulb is out") },
		unreachable: {
			description: TEST_STEP,
			exact: "the lamp is unreachable",
			readsAt: Access.public,
			contract: { read: true },
			action: () => actionUnresponsive("the lamp's service doesn't respond"),
		},
		body: {
			description: TEST_STEP,
			exact: "the body runs",
			action: () => {
				ran.push("the body runs");
				return actionOK();
			},
		},
	});
}

const STEPPERS = [WayfareStepper, LogicStepper, Haibun, Lamp];
const backgrounds = [
	{
		path: "/backgrounds/lamps.feature",
		content: [
			wayfareHeading("Look at the lamp"),
			"waypoint The lamp works with the lamp is lit",
			"waypoint The lamp is repaired with the lamp is broken",
			"waypoint The lamp answers with the lamp is unreachable",
		].join("\n"),
	},
];
const feature = (outcome: string) => [{ path: "/features/uses.feature", content: ["A feature that uses a lamp.", `ensure ${outcome}`, "the body runs"].join("\n") }];

describe("the gate of a feature's waypoints", () => {
	it("lets a feature run where each waypoint it uses is proved", async () => {
		ran.length = 0;
		const result = await passWithDefaults(feature("The lamp works"), STEPPERS, undefined, backgrounds);
		expect(result.ok, result.failure?.error.message).toBe(true);
		expect(ran).toEqual(["the body runs"]);
	});

	it("fails a feature before its lines run where a waypoint it uses is refuted, naming the waypoint and why", async () => {
		ran.length = 0;
		const result = await failWithDefaults(feature("The lamp is repaired"), STEPPERS, undefined, backgrounds);
		expect(ran, "no line after the heading ran").toEqual([]);
		const [first] = result.featureResults ?? [];
		expect(first?.untested).toBeUndefined();
		expect(first?.stepResults.map((step) => (step.ok ? "" : step.errorMessage)).join("\n")).toContain(
			'the waypoint "The lamp is repaired" is refuted before /features/uses.feature runs',
		);
	});

	it("leaves a feature untested where the service a waypoint reads doesn't respond", async () => {
		ran.length = 0;
		const result = await failWithDefaults(feature("The lamp answers"), STEPPERS, undefined, backgrounds);
		expect(ran).toEqual([]);
		const [first] = result.featureResults ?? [];
		expect(first?.untested?.why).toContain('the waypoint "The lamp answers" is unknown before /features/uses.feature runs');
	});
});
