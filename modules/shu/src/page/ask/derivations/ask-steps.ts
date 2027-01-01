/**
 * The conversations a page offers, found through core's conversation contract rather than by the names a stepper gives its methods:
 * each type that states itself a conversation target (`CONVERSATION_MODEL_CLASS`) names, by its `converse` link, the step that sends its
 * records a turn, which takes a question and returns a response; and the steps of that step's stepper that return a session, the
 * sessions and an agent, and that record grants to one or decline steps it asks for, are that conversation's, on its host. A question's file is the question's, whichever target it is sent to, so
 * the one step of the conversation's host that keeps a file is each conversation's. A deployment offers one conversation for each target type, a model's
 * and a group's among them.
 */
import { CONVERSATION_DOMAIN, CONVERSATION_LINK, CONVERSATION_MODEL_CLASS } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { DOMAIN_FILE_DATA } from "@haibun/core/lib/domains/media-object.js";
import type { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import type { TOfferedCall } from "@haibun/core/lib/domains/resources.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { hostOfMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TStepList } from "../../machines/registry.js";
import { stepsJoining } from "../../derivations/steps.js";

/** The steps of a conversation: the one that sends a turn, and those that read a session, list the sessions, read the agent
 *  a target names, record grants to it, decline steps it asks for and keep a question's file, where its stepper declares them. */
export type TAskSteps = {
	ask: TStepDefinition;
	session?: TStepDefinition;
	sessions?: TStepDefinition;
	agent?: TStepDefinition;
	grant?: TStepDefinition;
	decline?: TStepDefinition;
	file?: TStepDefinition;
};

/** A conversation a page offers: the type of its targets, its steps, and the types whose records a write beside its turns changes
 *  its sessions with, as its `converse` link states them. */
export type TConversation = { targetType: string; steps: TAskSteps; changedBy: readonly string[] };

/** Whether the page makes the id of each session of `conversation`, whose turns act under grants to an agent: the session is a Conversation record, and one of another conversation is its first record. */
export const namesItsConversations = (conversation: TConversation | undefined): boolean => conversation?.steps.agent !== undefined;

/** Returns the one step of `steps`, or undefined where `steps` is empty. Throws where it holds more than one. */
function onePage(steps: TStepDefinition[], what: string): TStepDefinition | undefined {
	const [first, ...others] = steps;
	if (others.length > 0)
		throw new Error(`more than one step can ${what}: ${steps.map((step) => step.method).join(", ")}. A conversation needs exactly one, so declare only one of them.`);
	return first;
}

/** Whether `step` runs on the host the conversation's `ask` runs on: this page's own instance, or the one another host's method names. A conversation's
 *  steps are those of its own host, since another host's stepper of the same name holds another instance's sessions. */
function onHostOf(ask: TStepDefinition, step: TStepDefinition): boolean {
	return hostOfMethodName(step.method) === hostOfMethodName(ask.method);
}

/** Returns the step that keeps a file a person adds: the one among those `ofHost` names that takes a file's data and returns its record, or
 *  undefined where the page holds none. A step that keeps a file from elsewhere, such as a captured response, doesn't take its data. */
export const fileStepOf = (list: TStepList, ofHost: (step: TStepDefinition) => boolean): TStepDefinition | undefined => {
	const takingData = stepsJoining(list, DOMAIN_FILE_DATA).taking;
	return onePage(
		stepsJoining(list, CONVERSATION_DOMAIN.FILE).returning.filter((step) => ofHost(step) && takingData.includes(step)),
		`keep a file's data as ${CONVERSATION_DOMAIN.FILE}`,
	);
};

/** Returns the conversation of `targetType`, whose `converse` link is `link`, or undefined where the page doesn't hold the step it
 *  names or may not call it. Throws where the step doesn't take a question and return a response. */
function conversationOf(list: TStepList, targetType: string, link: TOfferedCall): TConversation | undefined {
	if (!("method" in link)) throw new Error(`${targetType}'s ${CONVERSATION_LINK} link calls the waypoint "${link.waypoint}", but it must call a step that takes a question`);
	const { method } = link;
	const ask = list.steps.find((step) => step.method === method && list.mayCall(step));
	if (ask === undefined) return undefined;
	const answers = stepsJoining(list, CONVERSATION_DOMAIN.RESPONSE).returning;
	if (!stepsJoining(list, CONVERSATION_DOMAIN.QUESTION).taking.includes(ask) || !answers.includes(ask))
		throw new Error(
			`${targetType}'s ${CONVERSATION_LINK} link calls ${method}, but that step doesn't take ${CONVERSATION_DOMAIN.QUESTION} and return ${CONVERSATION_DOMAIN.RESPONSE}`,
		);
	const onHost = (step: TStepDefinition): boolean => onHostOf(ask, step);
	const ofAsk = (step: TStepDefinition): boolean => onHost(step) && step.stepperName === ask.stepperName;
	const returning = (domain: string): TStepDefinition | undefined => onePage(stepsJoining(list, domain).returning.filter(ofAsk), `return ${domain}`);
	const session = returning(CONVERSATION_DOMAIN.SESSION);
	const sessions = returning(CONVERSATION_DOMAIN.SESSIONS);
	// The steps that record grants and decline steps return the agent too, so the step that reads one is the one that takes neither.
	const granting = stepsJoining(list, CONVERSATION_DOMAIN.GRANTS).taking;
	const declining = stepsJoining(list, CONVERSATION_DOMAIN.STEPS).taking;
	const ofAgent = stepsJoining(list, CONVERSATION_DOMAIN.AGENT).returning.filter(ofAsk);
	const agent = onePage(
		ofAgent.filter((step) => !granting.includes(step) && !declining.includes(step)),
		`return ${CONVERSATION_DOMAIN.AGENT}`,
	);
	const grant = onePage(
		ofAgent.filter((step) => granting.includes(step)),
		`record ${CONVERSATION_DOMAIN.GRANTS}`,
	);
	const decline = onePage(
		ofAgent.filter((step) => declining.includes(step)),
		`decline ${CONVERSATION_DOMAIN.STEPS}`,
	);
	const file = fileStepOf(list, onHost);
	const steps: TAskSteps = {
		ask,
		...(session ? { session } : {}),
		...(sessions ? { sessions } : {}),
		...(agent ? { agent } : {}),
		...(grant ? { grant } : {}),
		...(decline ? { decline } : {}),
		...(file ? { file } : {}),
	};
	return { targetType, steps, changedBy: link.changedBy === undefined ? [] : link.changedBy };
}

/** The types the catalog declares conversation targets, each by its label. */
export const targetTypes = (catalog: ConcernCatalogModel): string[] => catalog.typesOfClass(CONVERSATION_MODEL_CLASS);

/** The refusal of a conversation target type that is declared as a model but has no `converse` link to the step that sends it a turn. */
export const unlinkedModelRefusal = (targetType: string): string =>
	`${targetType} is declared as a ${CONVERSATION_MODEL_CLASS} but has no ${CONVERSATION_LINK} link. Declare the link with the step that sends a turn to it.`;

/** Returns the conversations a page offers: one for each conversation target type of `catalog` whose `converse` link names a step the
 *  page holds and may call. Throws where a target type lacks a `converse` link, since a target is reached through the step its type names. */
export function conversationsOf(list: TStepList, catalog: ConcernCatalogModel): TConversation[] {
	return targetTypes(catalog).flatMap((targetType) => {
		const link = catalog.requireType(targetType).declared.links[CONVERSATION_LINK];
		if (link === undefined) throw new Error(unlinkedModelRefusal(targetType));
		const conversation = conversationOf(list, targetType, link);
		return conversation === undefined ? [] : [conversation];
	});
}
