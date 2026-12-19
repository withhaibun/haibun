/**
 * The quorum an instance declares: the count of distinct principals that request or
 * grant a change before it runs, the actions that run only as the call of an invoked change request, and the steps that invoke a granted
 * change request and propose one, which a refusal names. The stepper whose store enforces the quorum declares it once as actuality starts,
 * and core's dispatch gate reads it for every call.
 */
import * as z from "zod";
import { NamedActionSchema, type TAction } from "./actions.js";
import { StepMethodSchema } from "../steps/domains/step-method.js";
import { canonicalJson } from "./content-address.js";
import type { TRuntime } from "../actuality/domains/world.js";

/** The quorum an instance declares: `required` distinct principals, the `actions` that run only as an invoked change request's call, which
 *  a quorum of 1 doesn't list since one principal grants alone there, and the methods of the steps that invoke and propose a change. */
export const DeclaredQuorumSchema = z
	.object({ required: z.number().int().min(1), actions: z.array(NamedActionSchema), invokeStep: StepMethodSchema, proposeStep: StepMethodSchema })
	.strict()
	.refine(({ required, actions }) => required >= 2 || actions.length === 0, {
		path: ["actions"],
		message: "a quorum of 1 can't list actions: an action that runs only through an invoked change request needs a quorum of 2 or more",
	});
export type TDeclaredQuorum = z.infer<typeof DeclaredQuorumSchema>;

// X-DECISION: the quorum is a field of actuality's runtime, which the stepper whose store enforces it declares through `declareQuorum`, as
// the logic stepper sets the prover, since core's gate reads it for every call and core doesn't read a downstream stepper's options.
/** The refusal of a second quorum declared beside the one an instance holds, which says to declare one quorum. */
export const twoQuorumsRefusal = (held: TDeclaredQuorum, declared: TDeclaredQuorum): string =>
	`two different quorums are declared: ${canonicalJson(held)} first, and then ${canonicalJson(declared)}. Declare one quorum`;

/** Declares `stated` as actuality's quorum. A stepper declares it as each feature starts, so the same quorum declared again is kept, and
 *  another is refused, since one instance holds one quorum. */
export function declareQuorum(runtime: TRuntime, stated: TDeclaredQuorum): void {
	const declared = DeclaredQuorumSchema.parse(stated);
	const held = runtime.quorum;
	if (held !== undefined && canonicalJson(held) !== canonicalJson(declared)) throw new Error(twoQuorumsRefusal(held, declared));
	runtime.quorum = declared;
}

/** Whether `action` runs only as the call of an invoked change request under `quorum`. */
export const invokedOnly = (quorum: TDeclaredQuorum, action: TAction): boolean => quorum.actions.includes(action);
