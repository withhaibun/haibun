/**
 * A call of a waypoint by its outcome and its values, as a caller over a transport states a statement. WayfareStepper's `ensure` step
 * takes the call as its outcome, and the instance quotes the values into the waypoint's line, so a page that offers the call doesn't
 * write the line itself.
 */
import * as z from "zod";
import { StepMethodSchema, stepMethodName, type TStepMethod } from "./step-method.js";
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
/** The parameters of the `ensure` step that call the waypoint `waypoint` with `params`. */
export const waypointParams = (waypoint: string, params: TWaypointCall["params"] = {}): Record<typeof WAYPOINT_OUTCOME_PARAM, TWaypointCall> => ({
	[WAYPOINT_OUTCOME_PARAM]: { waypoint, params },
});

/** Returns the names of the placeholders of the waypoint outcome `outcome`, in the order the outcome names them. */
export const waypointPlaceholders = (outcome: string): string[] => phraseParts(outcome).map(({ name }) => name);

// X-DECISION: an entry of the list of steps states its kind in the words the feature language already has: a line states a step, and
// the `waypoint` line of the wayfare stepper states a waypoint. A reader switches on the kind, and reads no other field to tell them apart.
/** The kinds of an entry of the list of steps: a step a stepper declares, or a waypoint a wayfare states. */
export const ENTRY_KIND = { step: "step", waypoint: "waypoint" } as const;

// X-DECISION: a waypoint is listed and called by a method in the grammar of a step's method, `Waypoint-` and its outcome's words in
// camel case with each placeholder by its name, so one name is its method over RPC, its tool over MCP and for a model, and the text a
// read by `Waypoint-` lists every waypoint with. The name holds letters, digits and underscores alone, which MCP's and each model
// provider's form of a tool name take; a letter outside ASCII is written as `u` and its code point.
/** The name waypoints are listed under, as steps are listed under their stepper's name. */
export const WAYPOINTS_LISTED_AS = "Waypoint";
/** What the list of steppers states of the waypoints. */
export const WAYPOINTS_DESCRIPTION = "Waypoints, each composed of steps: a call of one proves its outcome, and runs its wayfare where its proof doesn't hold";

const ASCII_WORD = /^[A-Za-z0-9]$/;
const spelled = (word: string): string => [...word].map((letter) => (ASCII_WORD.test(letter) ? letter : `u${letter.codePointAt(0)?.toString(16)}`)).join("");

/** Returns the method of the waypoint whose outcome is `outcome`. Throws for an outcome without a letter or a digit. */
export function waypointMethod(outcome: string): TStepMethod {
	const words = outcome.replace(/\{\s*([^}:\s]+)[^}]*\}/g, " $1 ").match(/[\p{L}\p{N}]+/gu) ?? [];
	const name = words.map((word, at) => spelled(at === 0 ? word.charAt(0).toLowerCase() + word.slice(1) : word.charAt(0).toUpperCase() + word.slice(1))).join("");
	return StepMethodSchema.parse(stepMethodName(WAYPOINTS_LISTED_AS, name));
}
