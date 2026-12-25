import { describe, it, expect } from "vitest";

import { WayfareStepper } from "./wayfare-stepper.js";
import { passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";

describe("wayfare-stepper proves the proof first", () => {
	it("should execute wayfare when proof fails", async () => {
		const feature = `Feature: Wayfare runs when proof fails

    ${FEATURE_HEADING.wayfare}: Knows about data
        given myVariable as "fromWayfare"
        waypoint Knows about data with variable myVariable is "fromWayfare"

Scenario: Proof fails first time

The variable isn't set, so the proof fails. Ensure runs the wayfare.

    ensure Knows about data

The wayfare set the variable.

    variable myVariable is "fromWayfare"
`;

		const result = await passWithDefaults(feature, [WayfareStepper, VariablesStepper, Haibun, LogicStepper]);

		expect(result.ok).toBe(true);
	});

	it("should not execute wayfare when proof already passes", async () => {
		const feature = `Feature: Proof already passes

    ${FEATURE_HEADING.wayfare}: Knows about data
        given myVariable as "fromWayfare"
        waypoint Knows about data with variable myVariable is "initialValue"

Scenario: The wayfare doesn't run when the proof passes

The feature sets the variable to the value the proof checks.

    given myVariable as "initialValue"

The proof passes on the first check, so ensure doesn't run the wayfare.
Running the wayfare would set myVariable to "fromWayfare" and fail the last line.

    ensure Knows about data
    variable myVariable is "initialValue"
`;

		const result = await passWithDefaults(feature, [WayfareStepper, VariablesStepper, Haibun, LogicStepper]);

		expect(result.ok).toBe(true);
	});
	it("should prevent recursion when wayfare contains waypoint", async () => {
		const feature = `Feature: Ensure doesn't recurse when the wayfare contains its waypoint

    ${FEATURE_HEADING.wayfare}: Recursive wayfare
        given counter as "1"
        waypoint Recursive wayfare with variable counter is "1"

Scenario: A waypoint in its wayfare doesn't recurse

The counter variable isn't set, so the proof fails. Ensure runs the wayfare.
The wayfare sets counter to 1. The wayfare doesn't include the waypoint line, so ensure doesn't run the wayfare again.
WayfareStepper registers the outcome when the waypoint line resolves.

    ensure Recursive wayfare
    variable counter is "1"
`;

		const result = await passWithDefaults(feature, [WayfareStepper, VariablesStepper, Haibun, LogicStepper]);

		expect(result.ok).toBe(true);
	});
});
