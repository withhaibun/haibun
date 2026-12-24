/**
 * The read an empty state of a view leads on to, by the method of its step: the read of the unification, which fills the
 * Unification view and the domain chain.
 */
import { LOGIC_STEPPER_NAME } from "@haibun/logic/domains/logic.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** The logic stepper's read of the unification. */
export const SHOW_UNIFICATION_METHOD = stepMethodName(LOGIC_STEPPER_NAME, "showUnification");
