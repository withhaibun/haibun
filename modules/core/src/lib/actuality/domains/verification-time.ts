/**
 * The time of verification: the time at which a statement is proved, which a comparison of a time names in place of a value. It is the
 * time `as of` states around the comparison, and else the time on actuality's clock. A period that hasn't ended by then is unknown and
 * not refuted, since time alone ends it, so its refusal states when it ends and to prove the statement again after that.
 */
import * as z from "zod";
import { inCall } from "../../domains/capability-context.js";
import { REFUSAL_CAUSE, REMEDY, type TCausedRefusal, fieldRefusal } from "../../domains/refusal-terms.js";
import { QUALIFIER } from "../../domains/qualifiers.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { VERIFICATION_TIME } from "../../steps/domains/names.js";
import { recordTime, timeAfter } from "./record-time.js";
import type { TWorld } from "./world.js";

/** The refusal of a period that isn't an ISO 8601 duration. */
export const notPeriodRefusal = (period: string): string => `${period} isn't an ISO 8601 duration, such as P14D or PT1H`;
/** The refusal of `as of` a step's path around a comparison with the time of verification. */
export const stepNotTimeRefusal = "a step's path doesn't state a time, so state an ISO 8601 date and time, such as 2027-01-01T00:00:00Z";
/** The refusal of `as of` a time around a read of actuality at a step. */
export const timeNotStepRefusal = "a time doesn't name a step of actuality, so state a step's path, such as 0.1.5.3";

/** The time of verification as a comparison reads it: the time, and the period that ends by it where the comparison states one. */
export const VerificationTimeSchema = z.object({ at: z.iso.datetime(), period: z.string().optional() }).strict();
export type TVerificationTime = z.infer<typeof VerificationTimeSchema>;

/** Returns the time of verification `term` names, or undefined where it names none. Throws where its period isn't a duration, and where `as of` states a step. */
export function verificationTimeOf(term: string, world: Pick<TWorld, "clock">): TVerificationTime | undefined {
	const named = VERIFICATION_TIME.exec(term);
	if (named === null) return undefined;
	const [, period] = named;
	if (period !== undefined && timeAfter(0, period) === undefined) throw new Error(notPeriodRefusal(period));
	const stated = inCall()?.qualified?.asOf;
	if (stated !== undefined && typeof stated !== "string") throw refusalError(fieldRefusal(QUALIFIER.asOf.slot, stepNotTimeRefusal));
	return { at: stated === undefined ? recordTime(world) : new Date(stated).toISOString(), ...(period === undefined ? {} : { period }) };
}

/** Returns the step of actuality `as of` states around a read, or undefined where none does. Throws where it states a time. */
export function stepAsOf(): readonly number[] | undefined {
	const stated = inCall()?.qualified?.asOf;
	if (typeof stated === "string") throw refusalError(fieldRefusal(QUALIFIER.asOf.slot, timeNotStepRefusal));
	return stated;
}

/** Returns when the period that starts at `start` ends: the time itself where the comparison states no period. */
export function endOf(start: Date, { period }: TVerificationTime): Date {
	const end = period === undefined ? start.getTime() : timeAfter(start.getTime(), period);
	if (end === undefined) throw new Error(notPeriodRefusal(String(period)));
	return new Date(end);
}

/** States on the step in flight that its verdict holds until `ends`, the end of a period that hasn't ended by the time of verification `at`. A time `as of` states doesn't pass, so a
 *  verdict read under one doesn't end. */
export function stateEnd(ends: Date, { at }: TVerificationTime): void {
	const call = inCall();
	if (call?.qualified?.asOf === undefined && ends.getTime() >= Date.parse(at)) call?.step?.ends.push(ends.toISOString());
}

/** The refusal of a statement that a period has ended, where it ends at `ends`, after the time of verification. */
export const unelapsedRefusal = (ends: Date, { at }: TVerificationTime): TCausedRefusal => ({
	refused: { cause: REFUSAL_CAUSE.unelapsed, ends: ends.toISOString(), verifiedAt: at },
	remedy: { do: REMEDY.wait, until: ends.toISOString() },
});
