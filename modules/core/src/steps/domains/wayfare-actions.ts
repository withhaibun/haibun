import { WAYFARE_STEPPER } from "../../lib/steps/domains/waypoint-call.js";

/** The actions a delegation names to let another party save a declaration, remove one, run a saved waypoint's wayfare, and apply a waypoint,
 *  saved or stated, through a line that states its outcome. Each line of a waypoint requires its own action under the caller's
 *  invocation, so holding one of these never allows more than calling the lines one by one. Kept apart from the stepper, so a
 *  page names them without bundling the stepper. */
export const WAYFARE_ACTIONS = {
	saveDeclaration: `${WAYFARE_STEPPER}:saveDeclaration`,
	removeDeclaration: `${WAYFARE_STEPPER}:removeDeclaration`,
	runSavedWaypoint: `${WAYFARE_STEPPER}:runSavedWaypoint`,
	applyWaypoint: `${WAYFARE_STEPPER}:applyWaypoint`,
} as const;
