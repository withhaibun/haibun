/** The logic engine's stepper, which a test of core lists in its steppers as a configuration lists it. It loads by the path a
 *  configuration names, since @haibun/logic depends on core and core doesn't import it. A test of another module imports it. */
import { getSteppers } from "../adapters/workspace-lib.js";
import { LOGIC_STEPPER } from "../domains/protocol.js";
import { declaredSteps } from "../steps/derivations/predicate-registry.js";
import { declaredSteps as declaredStepsInPackage } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import type { CStepper } from "../steps/domains/stepper.js";

const [loaded] = await getSteppers([LOGIC_STEPPER]);
if (loaded === undefined) throw new Error(`${LOGIC_STEPPER} didn't load; install @haibun/logic`);
// The package specifier resolves to the build when the run lacks the root config's haibun-source condition. A test run from a module
// folder then loads @haibun/logic's build against a second copy of core, and the two copies refuse each other's declarations.
if (declaredSteps !== declaredStepsInPackage)
	throw new Error(`${LOGIC_STEPPER} loaded against a second copy of @haibun/core: run the test from the repository root, where npm test resolves each module to its source`);
export const LogicStepper: CStepper = loaded;
