/**
 * The conversations a page offers: one for each type that states itself a conversation target, through the step its `converse` link
 * names, with the session steps of that step's stepper, so a page that offers a model's conversation and a group's routes a turn to the
 * one the reader chose.
 */
import { describe, expect, it } from "vitest";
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
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { hostScopedMethodName, stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { listHeld, persistedTypeDefinition, stepsShown } from "../../../test/setup.js";
import { CHAT_DOMAINS } from "../components/chat-pane.test-fake.js";
import { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import { conversationsOf, unlinkedModelRefusal } from "./ask-steps.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

const ASK = stepMethodName("GroupStepper", "ask");
const SESSION_METHOD = stepMethodName("GroupStepper", "session");

/** A stepper's conversation steps: one that sends a turn, and one that reads a session back. */
const conversationSteps = (stepperName: string): Parameters<typeof stepsShown>[0] => [
	{
		method: stepMethodName(stepperName, "ask"),
		stepperName,
		stepName: "ask",
		pattern: `ask ${stepperName}`,
		paramDomains: { [ASK_PARAM.model]: "text", [ASK_PARAM.prompt]: "text", [ASK_PARAM.question]: CONVERSATION_DOMAIN.QUESTION },
		contract: { read: false, products: CONVERSATION_DOMAIN.RESPONSE },
	},
	{
		method: stepMethodName(stepperName, "session"),
		stepperName,
		stepName: "session",
		pattern: `read ${stepperName} session`,
		paramDomains: { [SESSION_PARAM]: "text" },
		contract: { read: false, products: CONVERSATION_DOMAIN.SESSION },
	},
];
/** A target type that states itself a conversation target and links the step of `stepperName` that sends its records a turn. */
const targetType = (label: string, stepperName: string) =>
	persistedTypeDefinition(label, {
		subClassOf: CONVERSATION_MODEL_CLASS,
		links: { [CONVERSATION_LINK]: { method: stepMethodName(stepperName, "ask"), param: ASK_PARAM.model, summary: `Ask a ${label}` } },
	});

/** The page's steps of `steppers`, with the catalog of `types`. */
const page = (steppers: string[], types: ReturnType<typeof persistedTypeDefinition>[]) => {
	const catalog = buildConcernCatalog(mapDefinitionsToDomains(types, resolveOrigin), []);
	return { list: listHeld(stepsShown(steppers.flatMap(conversationSteps), CHAT_DOMAINS, catalog)), catalog };
};

describe("the conversations a page offers", () => {
	it("offers one for each conversation target type, each through its link's step and that step's stepper's session step", () => {
		const { list, catalog } = page(["ModelStepper", "GroupStepper"], [targetType("Model", "ModelStepper"), targetType("Group", "GroupStepper")]);
		const offered = conversationsOf(list, new ConcernCatalogModel(catalog));
		expect(offered.map(({ targetType, steps }) => [targetType, steps.ask.method, steps.session?.method])).toEqual([
			["Model", stepMethodName("ModelStepper", "ask"), stepMethodName("ModelStepper", "session")],
			["Group", ASK, SESSION_METHOD],
		]);
	});

	it("refuses a conversation target type that doesn't link the step that sends it a turn", () => {
		const unlinked = persistedTypeDefinition("Model", { subClassOf: CONVERSATION_MODEL_CLASS });
		const { list, catalog } = page(["ModelStepper"], [unlinked]);
		expect(() => conversationsOf(list, new ConcernCatalogModel(catalog))).toThrow(unlinkedModelRefusal("Model"));
	});

	it("gives each conversation the one step the page holds that keeps a question's file, whichever stepper declares it", () => {
		const keepsFile = {
			method: stepMethodName("FileStepper", "keep"),
			stepperName: "FileStepper",
			stepName: "keep",
			pattern: "keep a question's file",
			paramDomains: { [FILE_PARAM.file]: DOMAIN_FILE_DATA },
			contract: { read: false, products: CONVERSATION_DOMAIN.FILE },
		};
		const keepsResponse = {
			method: stepMethodName("FileStepper", "keepFrom"),
			stepperName: "FileStepper",
			stepName: "keepFrom",
			pattern: "keep the file from a response",
			paramDomains: { source: "text" },
			contract: { read: false, products: CONVERSATION_DOMAIN.FILE },
		};
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([targetType("Model", "ModelStepper"), targetType("Group", "GroupStepper")], resolveOrigin), []);
		const list = listHeld(stepsShown([...["ModelStepper", "GroupStepper"].flatMap(conversationSteps), keepsFile, keepsResponse], CHAT_DOMAINS, catalog));
		expect(conversationsOf(list, new ConcernCatalogModel(catalog)).map(({ steps }) => steps.file?.method)).toEqual([keepsFile.method, keepsFile.method]);
	});

	it("takes a conversation's steps from its own host, apart from another host's stepper of the same name", () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([targetType("Group", "GroupStepper")], resolveOrigin), []);
		const remote = conversationSteps("GroupStepper").map((step) => ({ ...step, method: hostScopedMethodName(12, step.method) }));
		const list = listHeld(stepsShown([...conversationSteps("GroupStepper"), ...remote], CHAT_DOMAINS, catalog));
		expect(conversationsOf(list, new ConcernCatalogModel(catalog)).map(({ steps }) => [steps.ask.method, steps.session?.method])).toEqual([[ASK, SESSION_METHOD]]);
	});

	it("tells the step that reads an agent from the one that records grants to it, which returns the agent too", () => {
		const returnsAgent = (stepName: string, paramDomains: Record<string, string>) => ({
			method: stepMethodName("ModelStepper", stepName),
			stepperName: "ModelStepper",
			stepName,
			pattern: stepName,
			paramDomains,
			contract: { read: false, products: CONVERSATION_DOMAIN.AGENT },
		});
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([targetType("Model", "ModelStepper")], resolveOrigin), []);
		const agentSteps = [returnsAgent("grant", { [ASK_PARAM.model]: "text", [GRANTS_PARAM]: CONVERSATION_DOMAIN.GRANTS }), returnsAgent("agent", { [ASK_PARAM.model]: "text" })];
		const list = listHeld(stepsShown([...conversationSteps("ModelStepper"), ...agentSteps], CHAT_DOMAINS, catalog));
		expect(conversationsOf(list, new ConcernCatalogModel(catalog)).map(({ steps }) => [steps.agent?.stepName, steps.grant?.stepName])).toEqual([["agent", "grant"]]);
	});

	it("leaves out a target type whose step the page doesn't hold", () => {
		const { list, catalog } = page(["ModelStepper"], [targetType("Model", "ModelStepper"), targetType("Group", "GroupStepper")]);
		expect(conversationsOf(list, new ConcernCatalogModel(catalog)).map(({ targetType }) => targetType)).toEqual(["Model"]);
	});
});
