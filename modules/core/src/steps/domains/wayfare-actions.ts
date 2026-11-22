/** The stepper's name, with which its actions and its steps' methods begin. */
export const WAYFARE_STEPPER = "WayfareStepper";

/** The actions a delegation names to let another party save a waypoint, run a saved waypoint's lines, and apply a waypoint,
 *  saved or stated, through a line that states its head. Each line of a waypoint requires its own action under the caller's
 *  invocation, so holding one of these never allows more than calling the lines one by one. Kept apart from the stepper, so a
 *  page names them without bundling the stepper. */
export const WAYFARE_ACTIONS = {
	saveWaypoint: `${WAYFARE_STEPPER}:saveWaypoint`,
	runSavedWaypoint: `${WAYFARE_STEPPER}:runSavedWaypoint`,
	applyWaypoint: `${WAYFARE_STEPPER}:applyWaypoint`,
} as const;
