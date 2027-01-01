/** The table of the tap action machine: priming, Shift-hold repeat, clearing, and the last copy's result. */
import { describe, expect, it } from "vitest";
import { COPY_RESULT, INITIAL_TAP_ACTION, TAP_ACTION_EVENT, tapActionTransition, type TTapActionEvent, type TTapActionState } from "./tap-action.js";

const at = (primed: TTapActionState["primed"], copied: TTapActionState["copied"] = null, keepWhileShift = false): TTapActionState => ({ primed, copied, keepWhileShift });
const toggle = (action: "close" | "settings" | "copy"): TTapActionEvent => ({ type: TAP_ACTION_EVENT.TOGGLE, action });
const apply = (shiftKey: boolean): TTapActionEvent => ({ type: TAP_ACTION_EVENT.APPLY, shiftKey });
const releaseShift: TTapActionEvent = { type: TAP_ACTION_EVENT.RELEASE_SHIFT };

describe("tap action machine", () => {
	it.each([
		["primes an action from idle", INITIAL_TAP_ACTION, toggle("close"), at("close")],
		["switches to another action", at("close"), toggle("settings"), at("settings")],
		["unprimes the primed action toggled again", at("settings"), toggle("settings"), at(null)],
		["clears the last copy's result on a toggle", at(null, COPY_RESULT.copied), toggle("copy"), at("copy")],
		["clears a primed action on a normal apply", at("close"), apply(false), at(null)],
		["keeps a primed action active on a Shift apply", at("close"), apply(true), at("close", null, true)],
		["keeps applying across repeated Shift clicks", at("close", null, true), apply(true), at("close", null, true)],
		["clears a Shift-held action when Shift is released", at("close", null, true), releaseShift, at(null)],
		["leaves a non-Shift primed action active when Shift is released", at("close"), releaseShift, at("close")],
		["clears a primed action and keeps the copy's result", at("copy", COPY_RESULT.empty), { type: TAP_ACTION_EVENT.CLEAR }, at(null, COPY_RESULT.empty)],
		["states what a copy did", at(null), { type: TAP_ACTION_EVENT.COPIED, copied: COPY_RESULT.refused }, at(null, COPY_RESULT.refused)],
		[
			"states what the clipboard holds of a copy",
			at(null),
			{ type: TAP_ACTION_EVENT.COPIED, copied: COPY_RESULT.copied, of: "2 of 40 records" },
			{ ...at(null, COPY_RESULT.copied), of: "2 of 40 records" },
		],
	] as const)("%s", (_name, state, event, next) => {
		expect(tapActionTransition(state, event)).toEqual(next);
	});
});
