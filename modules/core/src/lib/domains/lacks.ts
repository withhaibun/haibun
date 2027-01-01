/**
 * What a step lacks before it is called, as a proof states it and a page shows it. A premise of its access is read from the gate's verdict (`accessVerdict`), so a proof says what the gate refuses.
 */
import * as z from "zod";
import { ActionSchema } from "./actions.js";
import { DomainKeySchema } from "./domains.js";
import { REFUSAL_CAUSE, type TAccessVerdict } from "./refusal-terms.js";
import { StepMethodSchema } from "../steps/domains/step-method.js";

/** The kinds of what a step lacks before it is called: an action its caller doesn't hold, the attestations that grant a change request of its call, or a value of a domain that its caller supplies,
 *  since nothing held or reached gives it. */
export const LACK = { action: "action", attestations: "attestations", domain: "domain" } as const;
export const LackSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal(LACK.action), action: ActionSchema }),
	z.strictObject({ kind: z.literal(LACK.attestations), invokedBy: StepMethodSchema.describe("The step that runs the call once its change request is granted.") }),
	z.strictObject({ kind: z.literal(LACK.domain), domain: DomainKeySchema }),
]);
export type TLack = z.infer<typeof LackSchema>;

// C-DECISION: one granted change request runs one call with every action its step requires, so the actions of a step that a quorum lists lack one thing together.
/** Returns what the call of `verdict` lacks, each once. */
export function lacksOf({ asked, lacks }: TAccessVerdict): TLack[] {
	const stated = lacks.map(({ refused }): TLack => {
		if (refused.cause === REFUSAL_CAUSE.lacksAction) return { kind: LACK.action, action: ActionSchema.parse(refused.action) };
		if (refused.cause === REFUSAL_CAUSE.uninvoked) return { kind: LACK.attestations, invokedBy: StepMethodSchema.parse(refused.requires) };
		throw new Error(
			`the verdict of a call of ${asked} states the cause ${refused.cause}, and a call lacks an action or the attestations of a change request. State what the cause lacks in lacksOf.`,
		);
	});
	return [...new Map(stated.map((lack) => [JSON.stringify(lack), lack])).values()];
}
