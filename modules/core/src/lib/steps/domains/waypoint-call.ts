/**
 * A call of a waypoint by its outcome and its values, as a caller over a transport states a statement. WayfareStepper's `ensure` step
 * takes the call as its outcome, and the instance quotes the values into the waypoint's line, so a page that offers the call doesn't
 * write the line itself.
 */
import * as z from "zod";
import { stepMethodName } from "./step-method.js";
import { phraseParts } from "./phrase.js";

/** The stepper's name, with which its actions and its steps' methods begin. */
export const WAYFARE_STEPPER = "WayfareStepper";
/** The parameter of the `ensure` step that takes the waypoint's outcome. */
export const WAYPOINT_OUTCOME_PARAM = "outcome";
/** The step that ensures a waypoint, which a record's link to a waypoint names. */
export const WAYPOINT_ENSURE_METHOD = stepMethodName(WAYFARE_STEPPER, "ensure");

/** A statement as a call of a waypoint states it: the waypoint's outcome and a value for each of its placeholders. */
export const WaypointCallSchema = z.object({ waypoint: z.string().min(1), params: z.record(z.string(), z.string()) }).strict();
export type TWaypointCall = z.infer<typeof WaypointCallSchema>;

/** Returns the names of the placeholders of the waypoint outcome `outcome`, in the order the outcome names them. */
export const waypointPlaceholders = (outcome: string): string[] => phraseParts(outcome).map(({ name }) => name);
