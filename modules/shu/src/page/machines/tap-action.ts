/**
 * The tap action machine: holds the action primed from the toolbar, or null when idle, whether Shift is keeping it primed
 * across repeated clicks, and what the last copy did.
 */
import { RPC_METHOD, SHU_EVENT, type TTapAction } from "../../domains/elements.js";

/** What a copy did: the clipboard holds the text, the target didn't hold any, or the clipboard didn't take it. */
export const COPY_RESULT = { copied: "copied", empty: "empty", refused: "refused" } as const;
export type TCopyResult = (typeof COPY_RESULT)[keyof typeof COPY_RESULT];

/** `of` is what the clipboard holds of the last copy, where the copy states it. */
export type TTapActionState = { primed: TTapAction | null; copied: TCopyResult | null; keepWhileShift: boolean; of?: string | undefined };

export const TAP_ACTION_EVENT = { TOGGLE: "toggle", APPLY: "apply", RELEASE_SHIFT: "release-shift", CLEAR: "clear", COPIED: "copied" } as const;

/** What a tap action runs (A1): the page event that applies it, and the step whose products it presents, where it presents a step's
 *  products. An action without a step changes only how the page presents a pane, which the address and the reader's preferences hold. */
export type TTapActionRun = { event: string; step?: string };

// U-DECISION (A1): a tap action other than inspect doesn't write or read a record, so it states the page event that applies it in place
// of a step; inspect states the step its logic view reads.
/** What each tap action runs. Inspect opens the logic view of the records a view presents, which reads their axioms through the
 *  step it names, and each other action changes the presentation of its pane. */
export const TAP_ACTION_RUNS: Readonly<Record<TTapAction, TTapActionRun>> = {
	close: { event: SHU_EVENT.COLUMN_CLOSE },
	minimize: { event: SHU_EVENT.COLUMN_MINIMIZE },
	maximize: { event: SHU_EVENT.COLUMN_MAXIMIZE },
	settings: { event: SHU_EVENT.STATE_CHANGE },
	pin: { event: SHU_EVENT.STATE_CHANGE },
	position: { event: SHU_EVENT.COLUMN_DOCK },
	copy: { event: TAP_ACTION_EVENT.COPIED },
	jsonld: { event: TAP_ACTION_EVENT.COPIED },
	inspect: { event: SHU_EVENT.PANE_OPEN, step: RPC_METHOD.SHOW_AXIOMS },
	graph: { event: SHU_EVENT.PANE_OPEN },
};

export type TTapActionEvent =
	| { type: typeof TAP_ACTION_EVENT.TOGGLE; action: TTapAction }
	| { type: typeof TAP_ACTION_EVENT.APPLY; shiftKey: boolean }
	| { type: typeof TAP_ACTION_EVENT.RELEASE_SHIFT }
	| { type: typeof TAP_ACTION_EVENT.CLEAR }
	| { type: typeof TAP_ACTION_EVENT.COPIED; copied: TCopyResult; of?: string | undefined };

export const INITIAL_TAP_ACTION: TTapActionState = { primed: null, copied: null, keepWhileShift: false };

/** A toggle primes its action, or clears it where it is primed, and clears the last copy's result. An apply clears the
 *  primed action unless Shift is held, in which case it stays primed until Shift is released. A clear keeps the copy's
 *  result, since a press that copies clears the action before the clipboard responds. */
export function tapActionTransition(state: TTapActionState, event: TTapActionEvent): TTapActionState {
	if (event.type === TAP_ACTION_EVENT.CLEAR) return { ...state, primed: null, keepWhileShift: false };
	if (event.type === TAP_ACTION_EVENT.APPLY) {
		if (state.primed === null) return state;
		return event.shiftKey ? { ...state, keepWhileShift: true } : { ...state, primed: null, keepWhileShift: false };
	}
	if (event.type === TAP_ACTION_EVENT.RELEASE_SHIFT) {
		return state.keepWhileShift ? { ...state, primed: null, keepWhileShift: false } : state;
	}
	if (event.type === TAP_ACTION_EVENT.COPIED) return { ...state, copied: event.copied, of: event.of };
	return { primed: state.primed === event.action ? null : event.action, copied: null, keepWhileShift: false };
}
