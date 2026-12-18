/** The logic engine's stepper, which a test lists in its steppers as a configuration lists it. It loads by the path a
 *  configuration names, since @haibun/logic depends on core and core doesn't import it.
 *  A process's first proof starts the logic engine and the reasoner's runtime and translates the rule sets, and each proof after it
 *  reuses them. This module proves one waypoint as it loads, so those starts end before a test begins and a test's time limit covers
 *  the test's own steps. */
import { getSteppers } from "../adapters/workspace-lib.js";
import { FEATURE_HEADING } from "../domains/feature-headings.js";
import { LOGIC_STEPPER } from "../domains/protocol.js";
import type { CStepper } from "../steps/domains/stepper.js";
import Haibun from "../../steps/haibun-stepper.js";
import VariablesStepper from "../../steps/variables-stepper.js";
import WayfareStepper from "../../steps/wayfare-stepper.js";
import { passWithDefaults } from "./lib.js";

const [loaded] = await getSteppers([LOGIC_STEPPER]);
if (loaded === undefined) throw new Error(`${LOGIC_STEPPER} didn't load; install @haibun/logic`);
export const LogicStepper: CStepper = loaded;

const FIRST_PROOF = {
	backgrounds: [
		{ path: "/backgrounds/first-proof.feature", content: `${FEATURE_HEADING.wayfare}: First proof\nset proved to "yes"\nwaypoint Proved with variable "proved" exists\n` },
	],
	features: [{ path: "/features/first-proof.feature", content: "Feature: First proof\nensure Proved\n" }],
};
const first = await passWithDefaults(FIRST_PROOF.features, [Haibun, VariablesStepper, WayfareStepper, LogicStepper], undefined, FIRST_PROOF.backgrounds);
if (!first.ok) throw new Error(`The first proof of ${LOGIC_STEPPER} failed: ${first.failure?.error.message}. Check the engine and the reasoner start.`);
