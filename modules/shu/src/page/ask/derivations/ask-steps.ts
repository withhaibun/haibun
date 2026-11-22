/**
 * The conversations a page offers, found through core's conversation contract rather than by the names a stepper gives its methods:
 * each type that states itself a conversation target (`CONVERSATION_MODEL_CLASS`) names, by its `converse` link, the step that sends its
 * records a turn, which takes a question and returns a response; and the steps of that step's stepper that return a session, the
 * sessions and a turn's key are that conversation's. A question's file is the question's, whichever target it is sent to, so the one
 * step the page holds that keeps a file is each conversation's. A deployment offers one conversation for each target type, a model's
 * and a group's among them.
 */
import { CONVERSATION_DOMAIN, CONVERSATION_LINK, CONVERSATION_MODEL_CLASS } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import type { TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import type { TStepList } from "../../machines/registry.js";
import { stepsJoining } from "../../derivations/steps.js";

/** The steps of a conversation: the one that sends a turn, and those that read a session, list the sessions, open a turn's
 *  key and keep a question's file, where its stepper declares them. */
export type TAskSteps = { ask: TStepDefinition; session?: TStepDefinition; sessions?: TStepDefinition; turnKey?: TStepDefinition; file?: TStepDefinition };

/** A conversation a page offers: the type of its targets, and its steps. */
export type TConversation = { targetType: string; steps: TAskSteps };

/** Returns the one step of `steps`, or undefined where `steps` is empty. Throws where it holds more than one. */
function onePage(steps: TStepDefinition[], what: string): TStepDefinition | undefined {
	const [first, ...others] = steps;
	if (others.length > 0) throw new Error(`${steps.map((step) => step.method).join(", ")} each ${what}; a page holds one`);
	return first;
}

/** Returns the one step of `steps` that `stepper` declares, or undefined where its steps leave it out. Throws where it declares more than one. */
function ofStepper(steps: TStepDefinition[], stepper: string, what: string): TStepDefinition | undefined {
	const declared = steps.filter((step) => step.stepperName === stepper);
	return onePage(declared, what);
}

/** Returns the conversation of `targetType`, whose `converse` link names `method`, or undefined where the page doesn't hold the step or
 *  may not call it. Throws where the step doesn't take a question and return a response. */
function conversationOf(list: TStepList, targetType: string, method: string): TConversation | undefined {
	const ask = list.steps.find((step) => step.method === method);
	if (ask === undefined) return undefined;
	const answers = stepsJoining(list, CONVERSATION_DOMAIN.RESPONSE).returning;
	if (!stepsJoining(list, CONVERSATION_DOMAIN.QUESTION).taking.includes(ask) || !answers.includes(ask))
		throw new Error(`${targetType}'s ${CONVERSATION_LINK} link names ${method}, which doesn't take ${CONVERSATION_DOMAIN.QUESTION} and return ${CONVERSATION_DOMAIN.RESPONSE}`);
	const returning = (domain: string): TStepDefinition | undefined => ofStepper(stepsJoining(list, domain).returning, ask.stepperName, `return ${domain}`);
	const session = returning(CONVERSATION_DOMAIN.SESSION);
	const sessions = returning(CONVERSATION_DOMAIN.SESSIONS);
	const turnKey = returning(CONVERSATION_DOMAIN.TURN_KEY);
	const file = onePage(stepsJoining(list, CONVERSATION_DOMAIN.FILE).returning, `return ${CONVERSATION_DOMAIN.FILE}`);
	const steps: TAskSteps = { ask, ...(session ? { session } : {}), ...(sessions ? { sessions } : {}), ...(turnKey ? { turnKey } : {}), ...(file ? { file } : {}) };
	return { targetType, steps };
}

/** The types the catalog declares conversation targets, each by its label. */
export const targetTypes = (catalog: TConcernCatalog): string[] =>
	Object.values(catalog.persisted)
		.filter((concern) => concern.subClassOf.includes(CONVERSATION_MODEL_CLASS))
		.map((concern) => concern.label);

/** Returns the conversations a page offers: one for each conversation target type of `catalog` whose `converse` link names a step the
 *  page holds and may call. Throws where a target type lacks a `converse` link, since a target is reached through the step its type names. */
export function conversationsOf(list: TStepList, catalog: TConcernCatalog): TConversation[] {
	return targetTypes(catalog).flatMap((targetType) => {
		const link = catalog.persisted[targetType]?.links[CONVERSATION_LINK];
		if (link === undefined) throw new Error(`${targetType} states itself ${CONVERSATION_MODEL_CLASS} without a ${CONVERSATION_LINK} link naming the step that sends it a turn`);
		const conversation = conversationOf(list, targetType, link.method);
		return conversation === undefined ? [] : [conversation];
	});
}
