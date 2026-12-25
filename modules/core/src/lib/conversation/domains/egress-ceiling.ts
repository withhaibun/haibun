/**
 * The one egress rule of every conversation target: a turn's context that names a record the target doesn't receive is refused. A
 * target is any receiver outside the instance's records, a model's endpoint or another instance's group among them, and each states
 * its ceiling, the widest level it receives, and, where it receives one audience's records alone, as a group's members do, that
 * audience. The rule compares the level and the audience of each record a context names with the target's, so each target applies it
 * the same way: a public record, and an opened one, which leaves as a public one does, are received within the ceiling, and a private
 * one where the target receives private records and either its audience is the record's or it receives every audience's.
 *
 * The rule also checks what a call of a model's turn sends, such as a post or a mail, against what the turn opened at. The model writes it
 * from what the turn reads, and the context doesn't name those reads. The target receives it when it receives a record at the turn's ceiling
 * in the turn's audience.
 */
import { Access, AccessQuery, type AccessLevel } from "../../domains/resources.js";
import { audienceFields } from "../../domains/actions.js";
import { isReadable, limitSaid, readableBy, receivedSaid, type TReaderLimit } from "../../domains/readable.js";
import { REFUSAL_CAUSE, REMEDY, type TCausedRefusal } from "../../domains/refusal-terms.js";
import { turnOfBoth, type TTurn } from "../../domains/turn.js";
import { StatedRefusalError } from "../../domains/util.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import type { TTurnEnvelope } from "./conversation.js";

/** The HTTP status of a turn refused for its context: forbidden. A caller that changes the context sends the turn again. */
export const CONTEXT_REFUSED_STATUS = 403;

/** A record a turn's context names, by its type and id, with its stored level and the audience it is posted in, where it is posted in
 *  one, as a Note posted in a group and its Body are. */
export type TContextRecord = { label: string; id: string; accessLevel: AccessLevel; audience?: string };

/** A turn's target as the rule reads it: its name, the widest level it receives, and the audience whose private records alone it
 *  receives, where it states one. */
export type TEgressTarget = TReaderLimit & { name: string };

/** A party outside the instance whose delegation the instance doesn't hold, such as the reader of a mail, as a target: it receives what a public reader does. */
export const outsideReceiver = (name: string): TEgressTarget => ({ name, ceiling: Access.public });

/** The level a record leaves the instance at: an opened record, a private one widened, leaves as a public one does, and every other
 *  record at its own level. */
const egressLevel = (level: AccessLevel): AccessLevel => (level === Access.opened ? Access.public : level);

/** Whether `target` receives `record`. */
const receives = ({ ceiling, audience }: TReaderLimit, record: Pick<TContextRecord, "accessLevel" | "audience">): boolean =>
	isReadable(readableBy({ ceiling, ...audienceFields(audience) }, AccessQuery.all), { level: egressLevel(record.accessLevel) }, () => record.audience === audience);

/** Returns the first record of `named` that `target` doesn't receive, or undefined where it receives each. */
export const contextAbove = (target: TReaderLimit, named: readonly TContextRecord[]): TContextRecord | undefined => named.find((record) => !receives(target, record));

/** Returns why a turn to `target` is refused for the context `named`, or undefined where the target receives each record of it. */
export function contextRefusal(target: TEgressTarget, named: readonly TContextRecord[]): string | undefined {
	const above = contextAbove(target, named);
	if (above === undefined) return undefined;
	const stored = `${above.label} ${above.id}, stored at ${above.accessLevel}${above.audience === undefined ? "" : ` in ${above.audience}`}`;
	return `${target.name} receives ${receivedSaid(target)}, and the context names ${stored}: remove the record from the context, or send the turn to a target that receives it`;
}

/** Throws `StatedRefusalError` with `CONTEXT_REFUSED_STATUS` where `contextRefusal` refuses the context. */
export function refuseContextAbove(target: TEgressTarget, named: readonly TContextRecord[]): void {
	const refusal = contextRefusal(target, named);
	if (refusal !== undefined) throw new StatedRefusalError(refusal, CONTEXT_REFUSED_STATUS);
}

/** The field of a question that states the level its turn reads at, which the person who asks it corrects. */
const TURN_LEVEL: keyof TTurnEnvelope = "readingAt";

/** Returns why `target` refuses what a call of a turn that opened at `opened` sends. Returns undefined when the target receives a record at the
 *  turn's ceiling in the turn's audience. */
export function turnRefusal({ name, ceiling, audience }: TEgressTarget, opened: TReaderLimit): TCausedRefusal | undefined {
	const target = { ceiling, ...audienceFields(audience) };
	const turn = { ceiling: opened.ceiling, ...audienceFields(opened.audience) };
	if (receives(target, { accessLevel: opened.ceiling, audience: opened.audience })) return undefined;
	return { refused: { cause: REFUSAL_CAUSE.sendsAbove, to: name, receives: target, turn }, remedy: { do: REMEDY.edit, field: TURN_LEVEL } };
}

/** The turn a call runs in, as a field of its caller, where one is stated, or why the turns stated for it aren't one. */
export type TNarrowedTurn = { turn?: TTurn } | { refused: string };
/** The refusal of a call stated to run in two turns of which neither reads what the other does, such as turns of two audiences. */
export const twoTurnsRefusal = ([one, other]: readonly [TReaderLimit, TReaderLimit]): string =>
	`the call is stated to run in two turns, one that reads at ${limitSaid(one)} and one that reads at ${limitSaid(other)}. What they read can't be compared, so nothing states where the call may send it. Make the call in one of them`;

/** Returns the one turn that a call stated to run in `one` and in `other` runs in (`turnOfBoth`): their limit of both, which a receiver receives where it receives what each turn
 *  reads, with the agents of each. Returns a refusal for two turns that read the private records of two audiences, since neither reads what the other does. */
export function narrowedTurn(one: TTurn | undefined, other: TTurn | undefined): TNarrowedTurn {
	if (one === undefined) return other === undefined ? {} : { turn: other };
	if (other === undefined) return { turn: one };
	const both = turnOfBoth(one, other);
	const ofTwoAudiences = both.ceiling === Access.private && both.audience === undefined && one.audience !== undefined && other.audience !== undefined;
	return ofTwoAudiences ? { refused: twoTurnsRefusal([one, other]) } : { turn: both };
}

/** Throws the refusal of `turnRefusal` as a `CausedRefusal`. An undefined `turn` marks a call outside a turn, which this check passes. */
export function refuseTurnAbove(target: TEgressTarget, turn: TReaderLimit | undefined): void {
	const refusal = turn === undefined ? undefined : turnRefusal(target, turn);
	if (refusal !== undefined) throw new CausedRefusal(refusal.refused, refusal.remedy);
}
