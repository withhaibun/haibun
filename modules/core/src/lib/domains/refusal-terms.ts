/**
 * The terms of a refusal that every module reads without the schemas of its causes: each cause's term, the remedies a refusal names,
 * and the error a refusal is thrown as. A module that the refusal schemas' module imports, such as the actions' module, reads these.
 */
import type { TExceededBound, TRefusalCause } from "./refusal.js";
import type { TRemedy } from "../transport/domains/rpc-wire.js";

/** The cause of each refusal, by its term. */
export const REFUSAL_CAUSE = {
	lacksAction: "lacks-action",
	exceeds: "exceeds",
	witness: "witness",
	stated: "stated",
	egress: "egress",
	lifecycle: "lifecycle",
	stale: "stale",
	unheld: "unheld",
	mismatch: "mismatch",
	invalid: "invalid",
	uninvoked: "uninvoked",
	unproven: "unproven",
	cycle: "cycle",
	corrected: "corrected",
	quorum: "quorum",
	sendsAbove: "sends-above",
	unelapsed: "unelapsed",
} as const;
/** The name of a refusal's cause. */
export type TRefusalCauseName = (typeof REFUSAL_CAUSE)[keyof typeof REFUSAL_CAUSE];
/** The causes that refuse a call before what it states is checked: a value that doesn't read, a permission its caller doesn't hold, a bound the call exceeds, and a period
 *  that hasn't ended. */
// C-DECISION: only a check that ran and didn't hold refutes a statement. A call refused for one of these causes isn't judged, so its verdict is unknown and its negation
// isn't proved. Every other cause states what a check found, such as a record the instance doesn't hold, which refutes the statement.
export const UNJUDGED_CAUSES: ReadonlySet<TRefusalCauseName> = new Set([
	REFUSAL_CAUSE.invalid,
	REFUSAL_CAUSE.lacksAction,
	REFUSAL_CAUSE.unproven,
	REFUSAL_CAUSE.uninvoked,
	REFUSAL_CAUSE.exceeds,
	REFUSAL_CAUSE.egress,
	REFUSAL_CAUSE.sendsAbove,
	REFUSAL_CAUSE.unelapsed,
]);

/** The remedies that name a step to call, an input field to correct, a call the person approves on the instance's approval page, a
 *  delegation the caller signs with its own key, and a time to wait until. */
export const REMEDY = { call: "call", edit: "edit", approve: "approve", delegate: "delegate", sign: "sign", wait: "wait" } as const;

/** A refusal as data: its cause and its remedy. */
export type TCausedRefusal = { refused: TRefusalCause; remedy: TRemedy };
/** The refusal of a field's value. */
export type TFieldRefusal = { refused: Extract<TRefusalCause, { cause: typeof REFUSAL_CAUSE.invalid }>; remedy: TRemedy };
/** Returns the refusal of the value `field` states, with the issue it has, which correcting the field remedies. */
export const fieldRefusal = (field: string, issue: string): TFieldRefusal => ({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue }, remedy: { do: REMEDY.edit, field } });

/** Returns the refusal of an attempt that makes `stated` of what `bound` counts, where the limit is `held`, with its remedy. */
export const boundRefusal = (bound: TExceededBound, stated: number, held: number, remedy: TRemedy): TCausedRefusal => ({
	refused: { cause: REFUSAL_CAUSE.exceeds, bound, stated: String(stated), held: String(held) },
	remedy,
});

/** The statement that a record isn't one of `holder`'s, which a refusal of a record outside an audience states. */
export const notRecordOf = (holder: string): string => `isn't a record of ${holder}`;
/** The remedies that reload, by what they read again. */
export const RELOAD = {
	client: { do: "reload", what: "client" },
	actuality: { do: "reload", what: "actuality" },
	authority: { do: "reload", what: "authority" },
} as const satisfies Record<string, TRemedy>;

/** The name a thrown refusal states, by which a reader matches it. */
export const CAUSED_REFUSAL = "CausedRefusal";

/** A refusal thrown below a step: its cause, its remedy and its message. `CausedRefusal` states its message from the cause and the remedy
 *  where its thrower doesn't, and a module that `CausedRefusal`'s module imports throws this one. */
export class RefusalError extends Error {
	constructor(
		readonly refused: TRefusalCause,
		readonly remedy: TRemedy,
		message: string,
	) {
		super(message);
		this.name = CAUSED_REFUSAL;
	}
}
