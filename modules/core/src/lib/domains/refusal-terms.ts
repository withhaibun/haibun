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

/** The remedies that name a step to call, a step to call again, an input field to correct, a call the person approves on the instance's approval page, a
 *  delegation the caller signs with its own key, a time to wait until, and what a person does where no call and no control of a page does it. */
export const REMEDY = { call: "call", again: "again", instruct: "instruct", edit: "edit", approve: "approve", delegate: "delegate", sign: "sign", wait: "wait" } as const;

/** A refusal as data: its cause and its remedy. */
export type TCausedRefusal = { refused: TRefusalCause; remedy: TRemedy };
/** The verdict of an access decision: what was asked, and the refusal of each premise it lacks, such as an action, a read at a level or the attestations of a quorum. It holds where it lacks none. */
export type TAccessVerdict = { readonly asked: string; readonly lacks: readonly TCausedRefusal[] };
/** Returns the remedy a person performs outside a call, such as a setting of the deployment: `instruction`, which reads after "to resolve it," and so starts with its verb. */
export const instructed = (instruction: string): Extract<TRemedy, { do: typeof REMEDY.instruct }> => ({ do: REMEDY.instruct, instruction });
/** The refusal of a field's value. */
export type TFieldRefusal = { refused: Extract<TRefusalCause, { cause: typeof REFUSAL_CAUSE.invalid }>; remedy: TRemedy };
/** Returns the refusal of the value `field` states, with the issue it has, which correcting the field remedies. */
export const fieldRefusal = (field: string, issue: string): TFieldRefusal => ({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue }, remedy: { do: REMEDY.edit, field } });

/** Returns the refusal of what the field `field` states as `place` where a read of it takes what git holds of a checkout, and no checkout holds it or the host has no git. */
export const checkoutNeeded = (field: string, place: string): TFieldRefusal =>
	fieldRefusal(field, `git can't read ${place}: no git checkout holds it, or this host has no git executable. Name a place in a git checkout, on a host that has git`);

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
