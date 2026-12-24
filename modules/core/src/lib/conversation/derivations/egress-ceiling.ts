/**
 * The one egress rule of every conversation target: a turn's context that names a record the target doesn't receive is refused. A
 * target is any receiver outside the instance's records, a model's endpoint or another instance's group among them, and each states
 * its ceiling, the widest level it receives, and, where it receives one audience's records alone, as a group's members do, that
 * audience. The rule compares the level and the audience of each record a context names with the target's, so each target applies it
 * the same way: a public record, and an opened one, which leaves as a public one does, are received within the ceiling, and a private
 * one where the target receives private records and either its audience is the record's or it receives every audience's.
 *
 * The rule also checks a post that a model's turn makes against the turn's bound. The model writes the post from what the turn's calls
 * read, and the context doesn't name those reads. The target receives the post when it receives a record at the turn's ceiling in the
 * turn's audience.
 */
import { Access, AccessQuery, type AccessLevel, levelsWithin, narrowerCeiling } from "../../domains/resources.js";
import { audienceFields } from "../../domains/actions.js";
import { isReadable, readableBy, type TReadBound } from "../../domains/readable.js";
import { StatedRefusalError } from "../../domains/util.js";

/** The HTTP status of a turn refused for its context: forbidden. A caller that changes the context sends the turn again. */
export const CONTEXT_REFUSED_STATUS = 403;

/** A record a turn's context names, by its type and id, with its stored level and the audience it is posted in, where it is posted in
 *  one, as a Note posted in a group and its Body are. */
export type TContextRecord = { label: string; id: string; accessLevel: AccessLevel; audience?: string };

/** A turn's target as the rule reads it: its name, the widest level it receives, and the audience whose private records alone it
 *  receives, where it states one. */
export type TEgressTarget = { name: string; ceiling: AccessLevel; audience?: string };

/** The level a record leaves the instance at: an opened record, a private one widened, leaves as a public one does, and every other
 *  record at its own level. */
const egressLevel = (level: AccessLevel): AccessLevel => (level === Access.opened ? Access.public : level);

/** Whether `target` receives `record`. */
const receives = ({ ceiling, audience }: Pick<TEgressTarget, "ceiling" | "audience">, record: Pick<TContextRecord, "accessLevel" | "audience">): boolean =>
	isReadable(readableBy({ ceiling, ...audienceFields(audience) }, AccessQuery.all), { level: egressLevel(record.accessLevel) }, () => record.audience === audience);

/** The levels `target` receives, as a refusal states them. */
function receivedBy({ ceiling, audience }: TEgressTarget): string {
	const narrower = levelsWithin(ceiling).join(", ");
	return audience === undefined ? `records at ${narrower}` : `records at ${narrower}, and private records only from ${audience}`;
}

/** Returns `level`, and `audience` where one is stated, as a refusal states them. */
const levelWithin = (level: AccessLevel, audience: string | undefined): string => `${level}${audience === undefined ? "" : ` within ${audience}`}`;

/** Returns the first record of `named` that `target` doesn't receive, or undefined where it receives each. */
export const contextAbove = (target: Pick<TEgressTarget, "ceiling" | "audience">, named: readonly TContextRecord[]): TContextRecord | undefined =>
	named.find((record) => !receives(target, record));

/** Returns why a turn to `target` is refused for the context `named`, or undefined where the target receives each record of it. */
export function contextRefusal(target: TEgressTarget, named: readonly TContextRecord[]): string | undefined {
	const above = contextAbove(target, named);
	if (above === undefined) return undefined;
	const stored = `${above.label} ${above.id}, stored at ${above.accessLevel}${above.audience === undefined ? "" : ` in ${above.audience}`}`;
	return `${target.name} receives ${receivedBy(target)}, and the context names ${stored}: remove the record from the context, or send the turn to a target that receives it`;
}

/** Throws `StatedRefusalError` with `CONTEXT_REFUSED_STATUS` where `contextRefusal` refuses the context. */
export function refuseContextAbove(target: TEgressTarget, named: readonly TContextRecord[]): void {
	const refusal = contextRefusal(target, named);
	if (refusal !== undefined) throw new StatedRefusalError(refusal, CONTEXT_REFUSED_STATUS);
}

/** The bound of a model's turn: the ceiling of its reads and the audience of its private reads. An undefined ceiling marks a turn that
 *  the instance runs, which reads every level. */
export type TTurnBound = Pick<TReadBound, "ceiling" | "audience">;

/** Returns why `target` refuses a post from a turn with `bound`. Returns undefined when the target receives a record at the turn's
 *  ceiling in the turn's audience. */
export function turnRefusal(target: TEgressTarget, bound: TTurnBound): string | undefined {
	const accessLevel = narrowerCeiling(bound.ceiling, Access.private);
	if (receives(target, { accessLevel, audience: bound.audience })) return undefined;
	const reads = levelWithin(accessLevel, bound.audience);
	return `the turn reads at ${reads}, and ${target.name} receives ${receivedBy(target)}. The model writes its post from what the turn reads. Run the turn at ${levelWithin(target.ceiling, target.audience)}`;
}

/** Throws `StatedRefusalError` with `CONTEXT_REFUSED_STATUS` when `turnRefusal` refuses the post. An undefined `bound` marks a post
 *  outside a turn, which this check passes. */
export function refuseTurnAbove(target: TEgressTarget, bound: TTurnBound | undefined): void {
	const refusal = bound === undefined ? undefined : turnRefusal(target, bound);
	if (refusal !== undefined) throw new StatedRefusalError(refusal, CONTEXT_REFUSED_STATUS);
}
