/**
 * The record of the activity in progress, which a store names as what wrote each version of a record: the step a call is part of, or the
 * actuality itself for what the instance writes outside every step.
 */
import { inCall, type TCallContext } from "../../domains/capability-context.js";
import { isObserving } from "../../domains/observation.js";
import { actualityFeatureOf, actualityOf, formatRecordName, parseSeqPath } from "./seq-path.js";

/** Returns the record name of the step `call` is part of in the actuality feature `actuality` names, or undefined outside a dispatch. A step path
 *  repeats in every actuality of a feature, so the name holds the actuality feature as well as the path. */
function stepOf(call: TCallContext | undefined, actuality: string): string | undefined {
	const path = call?.step === undefined ? null : parseSeqPath(call.step.seqPath);
	return path === null ? undefined : formatRecordName({ actuality, path });
}

/** The refusal of a write that a principal outside the instance makes outside a step, whose record would name the instance as its writer. */
export const OUTSIDE_STEP_WRITE_REFUSAL =
	"a caller that proved its key can write a record only in a step, since the step's record states who wrote it, and no step is running. Write the record in a declared step that the route or the method calls";

/** Returns the record name of the actuality that the actuality feature `actuality` names belongs to. */
export const actualityRecordOf = (actuality: string): string => formatRecordName({ actuality: actualityFeatureOf({ key: actualityOf(actuality), featureNum: 0 }), path: [] });

/** Returns the record name of the activity that writes now in the actuality feature `actuality` names. It is the step in progress, and outside a step it is the actuality, whose record states
 *  the principal the instance acts as. Throws for a caller outside actuality that proved its key and no step runs for, since the actuality's record would state the instance
 *  as the writer. A component of the instance and a request that proved nobody act as the instance (`performingPrincipal`), and so does an observing write, by which the
 *  instance records what any call logged or produced. */
export function activityInFlight(actuality: string): string {
	const call = inCall();
	const step = stepOf(call, actuality);
	if (step !== undefined) return step;
	if (call?.outside === true && call.principal !== undefined && !isObserving()) throw new Error(OUTSIDE_STEP_WRITE_REFUSAL);
	return actualityRecordOf(actuality);
}

/** Returns the record name of the step in progress in the actuality feature `actuality` names. Throws outside a dispatch, naming
 *  what `writes` writes, since that record is identified by the step that writes it. */
export function stepRecordWriting(actuality: string, writes: string): string {
	const step = stepOf(inCall(), actuality);
	if (step === undefined) throw new Error(`${writes} can only be written while a step is running, and no step is running now`);
	return step;
}
