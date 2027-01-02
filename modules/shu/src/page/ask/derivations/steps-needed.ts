/** The steps a turn needs its reader's permission for: each once, by its agent and its step, whether the agent asked for the step, was refused a call of it, or both. */
import type { TRefusedCall, TStepAllowed } from "@haibun/core/lib/step-stream-context.js";
import { stepKey, type TStepDecision, type TTurn } from "../domains/conversation.js";

/** A step that an agent needs with every action its requests and its refused calls require, the reasons the agent gave, the calls that were refused, and what its reader decided of it, where they
 *  did. A permission of fewer actions than it requires now decides nothing. */
export type TStepNeeded = { allowed: TStepAllowed; reasons: string[]; calls: TRefusedCall[]; decision: TStepDecision | undefined };

export function stepsNeeded({ requested, refused, decided }: Pick<TTurn, "requested" | "refused" | "decided">): TStepNeeded[] {
	const steps = new Map<string, Omit<TStepNeeded, "decision">>();
	const needed = (of: TStepAllowed): Omit<TStepNeeded, "decision"> => {
		const key = stepKey(of);
		const { step, agent, notAllowable } = of;
		const held = steps.get(key) ?? { allowed: { step, actions: [], ...(agent === undefined ? {} : { agent }) }, reasons: [], calls: [] };
		// A person's own permissions change while a turn runs, so the step stands as it was stated last.
		if (notAllowable === undefined) delete held.allowed.notAllowable;
		else held.allowed.notAllowable = notAllowable;
		held.allowed.actions = [...new Set([...held.allowed.actions, ...of.actions])];
		steps.set(key, held);
		return held;
	};
	for (const request of requested) {
		const { reasons } = needed(request);
		if (!reasons.includes(request.reason)) reasons.push(request.reason);
	}
	for (const call of refused) needed(call.requires).calls.push(call);
	const decides = (of: TStepAllowed, { allowed, grant }: TStepDecision) =>
		stepKey(allowed) === stepKey(of) && (grant === undefined || of.actions.every((action) => allowed.actions.includes(action)));
	return [...steps.values()].map((step) => ({ ...step, decision: decided.filter((decision) => decides(step.allowed, decision)).at(-1) }));
}
