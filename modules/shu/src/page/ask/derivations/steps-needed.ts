/** The steps a turn needs its reader's permission for: each once, by its agent and its step, whether the agent asked for the step, was refused a call of it, or both. */
import type { TRefusedCall, TStepAllowed } from "@haibun/core/lib/step-stream-context.js";
import { stepKey, type TTurn } from "../domains/conversation.js";

/** A step that an agent needs with every action its requests and its refused calls require, the reasons the agent gave, the calls that were refused, and whether the reader declined it. */
export type TStepNeeded = { allowed: TStepAllowed; reasons: string[]; calls: TRefusedCall[]; denied: boolean };

export function stepsNeeded({ requested, refused, denied }: Pick<TTurn, "requested" | "refused" | "denied">): TStepNeeded[] {
	const declined = new Set(denied.map(stepKey));
	const steps = new Map<string, TStepNeeded>();
	const needed = (of: TStepAllowed): TStepNeeded => {
		const key = stepKey(of);
		const { step, agent } = of;
		const held = steps.get(key) ?? { allowed: { step, actions: [], ...(agent === undefined ? {} : { agent }) }, reasons: [], calls: [], denied: declined.has(key) };
		held.allowed.actions = [...new Set([...held.allowed.actions, ...of.actions])];
		steps.set(key, held);
		return held;
	};
	for (const request of requested) {
		const { reasons } = needed(request);
		if (!reasons.includes(request.reason)) reasons.push(request.reason);
	}
	for (const call of refused) needed(call.requires).calls.push(call);
	return [...steps.values()];
}
