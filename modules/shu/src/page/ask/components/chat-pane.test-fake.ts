/**
 * The page on which a pane test drives the Ask pane.
 *
 * Several test files drive the pane and the conversation, and each needs the same actuality behind it: one that offers the
 * steps the pane calls, lists them when the page reads its steps, and takes the page's reports. Only the responses differ
 * between cases, so only the responses are written per case, and a change to what the pane calls is one edit rather than
 * one per file.
 */

import type { TLink } from "../../domains/links.js";
import { buildConcernCatalog, counted, type TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { CLIENT_LOG_METHOD } from "../../domains/page-calls.js";
import {
	ASK_PARAM,
	CONVERSATION_DOMAIN,
	CONVERSATION_LINK,
	CONVERSATION_MODEL_CLASS,
	FILE_PARAM,
	GRANTS_PARAM,
	SESSION_PARAM,
} from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { DOMAIN_FILE_DATA } from "@haibun/core/lib/domains/media-object.js";
import { type TSessionTurn } from "@haibun/core/lib/conversation/domains/conversation.js";
import { persistedTypeDefinition, stepsShown, type TDispatch } from "../../../test/setup.js";
import type { TStatedContract } from "@haibun/core/lib/contract.js";
import { nothing, render } from "lit";
import { SHU_EVENT } from "../../../domains/elements.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import type { TViewDrawerUpdate, ViewDrawerController } from "../../controllers/view-drawer-controller.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

/** Captures the settings a view sends to the drawer. The shared drawer's dismissal and ownership have separate cases. */
export function captureViewDrawer(): { root: HTMLElement; dispose: () => void } {
	const root = document.createElement("section");
	let from: ViewDrawerController | null = null;
	const update = (event: Event): void => {
		const drawer = (event as CustomEvent<TViewDrawerUpdate>).detail;
		if (!drawer.shown) {
			if (drawer.from === from) render(nothing, root);
			return;
		}
		from = drawer.from;
		if (!root.isConnected) document.body.append(root);
		render(drawer.content(), root);
	};
	document.addEventListener(SHU_EVENT.VIEW_DRAWER, update);
	return {
		root,
		dispose: () => {
			document.removeEventListener(SHU_EVENT.VIEW_DRAWER, update);
			root.remove();
		},
	};
}

/** Opens the agent in the shared drawer, by the symbol a reader presses in the input line. */
export async function openAgent(pane: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> {
	const toggle = pane.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["agent-settings"]));
	if (!toggle) throw new Error("the ask pane doesn't show the symbol that opens the agent");
	toggle.click();
	await pane.updateComplete;
}

/** The consumer's stepper that offers the steps the pane calls. */
export const CHAT_STEPPER = "AskingStepper";
/** The steps the pane and the conversation call, by name. The names are the fixture's own: the pane finds each step by the
 *  domains core's conversation contract declares, so a stepper names its methods as it chooses. */
export const CHAT_STEP = { ask: "putQuestion", keepFile: "holdQuestionFile", sessions: "listConversations", session: "readConversation", catalog: "graphQuery" } as const;

/** The step that reads one record with its edges, which the pane finds by this name. A case that reads a record lists it among the steps. */
export const RECORD_READ_STEP = "getIndividualWithEdges";

/** The steps that read an agent and record grants to it, which a case lists among the steps where its turns act under grants. */
export const AGENT_STEP = { read: "readAgent", grant: "allowAgent" } as const;

/** The domain of the model an ask names, as the consumer declares it. */
const MODEL_DOMAIN = "asking-model";
/** What each step takes and returns, by name. */
export const CHAT_DECLARED: Record<string, { paramDomains: Record<string, string>; contract?: TStatedContract }> = {
	[CHAT_STEP.ask]: {
		paramDomains: { [ASK_PARAM.model]: MODEL_DOMAIN, [ASK_PARAM.prompt]: "text", [ASK_PARAM.question]: CONVERSATION_DOMAIN.QUESTION },
		contract: { read: false, products: CONVERSATION_DOMAIN.RESPONSE },
	},
	[CHAT_STEP.keepFile]: { paramDomains: { [FILE_PARAM.file]: DOMAIN_FILE_DATA, [FILE_PARAM.name]: "text" }, contract: { read: false, products: CONVERSATION_DOMAIN.FILE } },
	[CHAT_STEP.sessions]: { paramDomains: {}, contract: { read: false, products: CONVERSATION_DOMAIN.SESSIONS } },
	[CHAT_STEP.session]: { paramDomains: { [SESSION_PARAM]: "text" }, contract: { read: false, products: CONVERSATION_DOMAIN.SESSION } },
	[CHAT_STEP.catalog]: { paramDomains: {} },
	[AGENT_STEP.read]: { paramDomains: { [ASK_PARAM.model]: MODEL_DOMAIN }, contract: { read: false, products: CONVERSATION_DOMAIN.AGENT } },
	[AGENT_STEP.grant]: {
		paramDomains: { [ASK_PARAM.model]: MODEL_DOMAIN, [GRANTS_PARAM]: CONVERSATION_DOMAIN.GRANTS },
		contract: { read: false, products: CONVERSATION_DOMAIN.AGENT },
	},
	[RECORD_READ_STEP]: { paramDomains: { label: "text", id: "text", accessLevel: "text" } },
};
/** The type the consumer's models are records of, which states itself a conversation model. */
export const MODEL_TYPE = "AskingModel";
/** The call each model offers, which names the step that sends it a turn. */
export const CONVERSE_LINKS = { [CONVERSATION_LINK]: { method: stepMethodName(CHAT_STEPPER, CHAT_STEP.ask), param: ASK_PARAM.model, summary: "Ask the model" } };
/** The consumer's model type, which states itself a conversation target and links the step that sends its records a turn. */
export const MODEL_TYPE_DEFINITION = persistedTypeDefinition(MODEL_TYPE, { subClassOf: CONVERSATION_MODEL_CLASS, links: CONVERSE_LINKS });
/** The catalog of a run that declares only its model type. */
export const MODELS_ONLY = buildConcernCatalog(mapDefinitionsToDomains([MODEL_TYPE_DEFINITION], resolveOrigin), []);
/** The domains the steps name, as a read of the steps lists them. */
export const CHAT_DOMAINS = Object.fromEntries([...Object.values(CONVERSATION_DOMAIN), DOMAIN_FILE_DATA, MODEL_DOMAIN, "text"].map((key) => [key, { description: key }]));

/** What a run that offers the step that sends a turn adds to the steps another fixture lists: the conversation's steps, their domains and the model type. */
export const ASKING = {
	steps: Object.entries(CHAT_DECLARED).map(([stepName, declared]) => ({
		method: stepMethodName(CHAT_STEPPER, stepName),
		stepperName: CHAT_STEPPER,
		stepName,
		pattern: stepName,
		...declared,
	})),
	domains: CHAT_DOMAINS,
	concerns: MODELS_ONLY,
};

/**
 * A dispatch that responds to the pane as an actuality that offers the steps named: the show steps step lists them with the types the
 * catalog declares, a call to one of them returns what `respond` gives under the step's name, the page's reports to actuality are
 * taken as the monitor takes them, and any other call throws.
 */
export function chatDispatch(
	respond: (step: string, params: Record<string, unknown>, link: TLink) => unknown,
	{ steps = Object.values(CHAT_STEP), concerns = MODELS_ONLY }: { steps?: string[]; concerns?: TConcernCatalog } = {},
): TDispatch {
	const byMethod = new Map<string, string>(steps.map((step) => [stepMethodName(CHAT_STEPPER, step), step]));
	const listed = stepsShown(
		[...byMethod].map(([method, stepName]) => ({ method, stepperName: CHAT_STEPPER, stepName, pattern: stepName, ...CHAT_DECLARED[stepName] })),
		CHAT_DOMAINS,
		concerns,
	);
	return (method, params, link) => {
		if (method === SHOW_STEP_DEFINITIONS_METHOD) return listed;
		if (method === CLIENT_LOG_METHOD) return {};
		const step = byMethod.get(method);
		if (!step) throw new Error(`unexpected ${method}`);
		return respond(step, params, link);
	};
}

/** A catalog read that returns one model, which takes tool calls. */
export const A_CATALOG = { vertices: [{ id: "openai:a-model", displayName: "a model", capabilities: { tools: true } }], ...counted(1) };

/** The question record of the turn a case names, which names the turn, and the response record of that turn. */
export const question = (turn: string): string => `question-${turn}`;
export const answer = (turn: string): string => `response-${turn}`;

/** A turn of a session as the store reads it back, completed, its question and response named by the turn a case names. */
export const readBack = (turn: string, inReplyTo?: string, bundle: TSessionTurn["bundle"] = []): TSessionTurn => ({
	prompt: `asked ${turn}`,
	response: `answered ${turn}`,
	context: [],
	askId: question(turn),
	sayId: answer(turn),
	...(inReplyTo ? { inReplyTo: question(inReplyTo) } : {}),
	bundle,
	generatedAtTime: `2026-01-01T00:00:${turn.replace(/\D/g, "").slice(-2).padStart(2, "0")}.000Z`,
	status: "completed",
	calls: [],
});
