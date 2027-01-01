/**
 * A feature that stops at a line that is unknown because a service it reads doesn't respond, such as an `ensure` of a waypoint whose
 * environment is down, is untested, with that line and why, directly or through a wayfare, and the actuality's other features still
 * run. A line unknown for another cause, such as a wayfare that fails, fails its feature. An actuality whose every feature is untested
 * fails, naming each.
 */
import { describe, expect, it } from "vitest";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { actionUnresponsive } from "@haibun/core/lib/domains/util.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "../logic-stepper.js";
import { EVERY_FEATURE_UNTESTED, untestedAt } from "@haibun/core/lib/actuality/derivations/actuality-end.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const REFUSED = "connection refused";

class Unresponsive extends AStepper {
	description = "Reads a service that doesn't respond";
	steps = declareSteps({
		responds: {
			description: "Reads a service that doesn't respond.",
			gwta: "service responds",
			contract: {},
			readsAt: Access.confidential,
			action: () => Promise.resolve(actionUnresponsive(REFUSED)),
		},
	});
}

const STEPPERS = [Haibun, VariablesStepper, WayfareStepper, LogicStepper, Unresponsive];
const LIBRARY = [
	{
		path: "/backgrounds/env.feature",
		content: [
			`${FEATURE_HEADING.wayfare}: Env`,
			"waypoint Env with service responds",
			"ensure Env",
			'given svc as "up"',
			"waypoint Svc with variable svc is set",
			`${FEATURE_HEADING.wayfare}: Broken`,
			"variable missing is set",
			"waypoint Broken with variable broken is set",
		].join("\n"),
	},
];
const feature = (name: string, line: string) => ({ path: `/features/${name}.feature`, content: [`${FEATURE_HEADING.feature}: ${name}`, line].join("\n") });

describe("a feature stopped at an unknown verdict", () => {
	it("is untested with its line and why, directly and through a wayfare, and the other features run", async () => {
		const result = await passWithDefaults([feature("direct", "ensure Env"), feature("nested", "ensure Svc"), feature("own", 'given own as "yes"')], STEPPERS, undefined, LIBRARY);
		expect(result.featureResults.map(({ ok, untested }) => ({ ok, line: untested?.line }))).toEqual([
			{ ok: true, line: "ensure Env" },
			{ ok: true, line: "ensure Svc" },
			{ ok: true, line: undefined },
		]);
		expect(result.featureResults.every(({ untested }) => untested === undefined || untested.why.endsWith(REFUSED))).toBe(true);
		expect(result.actuality.features.map(({ status }) => status)).toEqual([STATUS.untested, STATUS.untested, STATUS.completed]);
	});

	it("fails a feature that is unknown for another cause, such as a wayfare that fails", async () => {
		const result = await failWithDefaults([feature("broken", "ensure Broken")], STEPPERS, undefined, LIBRARY);
		expect(result.featureResults.map(({ ok, untested }) => ({ ok, untested }))).toEqual([{ ok: false, untested: undefined }]);
	});

	it("fails an actuality whose every feature is untested, naming each", async () => {
		const direct = feature("direct", "ensure Env");
		const result = await failWithDefaults([direct], STEPPERS, undefined, LIBRARY);
		expect(result.failure?.error.message).toContain(`${EVERY_FEATURE_UNTESTED}: `);
		expect(result.failure?.error.message).toContain(untestedAt(direct.path, "ensure Env"));
		expect(result.failure?.error.message).toContain(REFUSED);
		expect(result.actuality.status).toBe(STATUS.failed);
	});
});
