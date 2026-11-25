/**
 * The one egress rule of every conversation target: a turn's context that names a record above the level its target receives is
 * refused. A target is any receiver outside the instance's records, a model's endpoint or another instance's group among them, and
 * each states its ceiling, the widest level it receives. The rule compares the levels of the records a context names with that
 * ceiling, so each target applies it the same way.
 */
import { ACCESS_BROADEST_FIRST, type AccessLevel, withinAccess } from "../../domains/resources.js";
import { StatedRefusalError } from "../../domains/util.js";

/** The HTTP status of a turn refused for its context: forbidden. A caller that changes the context sends the turn again. */
export const CONTEXT_REFUSED_STATUS = 403;

/** A record a turn's context names, by its type and id, with its stored level. */
export type TContextRecord = { label: string; id: string; accessLevel: AccessLevel };

/** Returns the first record of `named` stored above `ceiling`, or undefined where each is at or below it. */
export const contextAbove = (ceiling: AccessLevel, named: readonly TContextRecord[]): TContextRecord | undefined =>
	named.find((record) => !withinAccess(record.accessLevel, ceiling));

/** Returns why a turn to `target`, which receives records at `ceiling` and narrower, is refused for the context `named`, or undefined
 *  where the target receives each record of it. */
export function contextRefusal(target: string, ceiling: AccessLevel, named: readonly TContextRecord[]): string | undefined {
	const above = contextAbove(ceiling, named);
	if (above === undefined) return undefined;
	const narrower = ACCESS_BROADEST_FIRST.slice(ACCESS_BROADEST_FIRST.indexOf(ceiling)).join(", ");
	return `${target} receives records at ${narrower}, and the context names ${above.label} ${above.id}, stored at ${above.accessLevel}: remove the record from the context, or send the turn to a target that receives ${above.accessLevel}`;
}

/** Throws `StatedRefusalError` with `CONTEXT_REFUSED_STATUS` where `contextRefusal` refuses the context. */
export function refuseContextAbove(target: string, ceiling: AccessLevel, named: readonly TContextRecord[]): void {
	const refusal = contextRefusal(target, ceiling, named);
	if (refusal !== undefined) throw new StatedRefusalError(refusal, CONTEXT_REFUSED_STATUS);
}
