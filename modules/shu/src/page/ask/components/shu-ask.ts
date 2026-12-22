/**
 * The ask: its settings, the transcript, and the input line with the question, Send and Stop. The settings hold the
 * session, the model and the tool limit in the shared page drawer. The transcript scrolls above the input line.
 * The conversation and the page's turn are page-level machines, and the bar's
 * activity history renders the transcript from them into this element's transcript slot. This element doesn't hold either, so
 * the bar removes it when it closes and the conversation continues.
 */
import { pageConcern, SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { fieldLabel } from "../../../domains/aria.js";
import { controlState, labelledAs, liveStatus, roleOf } from "../../components/accessible-attributes.js";
import { ARIA_PARTS } from "../../../domains/aria.js";
import { assumingLink, otherOutcome } from "../../derivations/assume-otherwise.js";
import { writeAssumedOtherwise } from "../../controllers/assume-otherwise-controller.js";
import { followLink } from "../../controllers/read-controller.js";
import { TurnEnvelopeSchema } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { ShuActivityHistory } from "../../components/shu-activity-history.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import * as z from "zod";
import type { TRefusedCall } from "@haibun/core/lib/step-stream-context.js";
import { nothing, html, css, unsafeCSS, type TemplateResult } from "lit";
import { customElementsHtml, safeHTML } from "../../derivations/safe-html.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { disclosure, iconToggle, shuBaseStyles, shuIconButtonStyles, SHU_ACCENT_CONTROL_CSS, SHU_METADATA_CSS } from "../../components/styles.js";
import { acts, actsInReplyTo, reads } from "../../domains/links.js";
import { conduit } from "../../controllers/conduit-controller.js";
import { isImageFormat } from "@haibun/core/lib/domains/media-types.js";
import { DENOTES, IndividualAddressSchema, individualRemedy, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import type { TPageRefusal } from "../../domains/refusal.js";
import "../../components/shu-refusal.js";
import { deploymentAskToolLimit } from "../../controllers/hydration-controller.js";
import { chooseConversation, chosenConversation, findStep, getAvailableSteps, requireStep } from "../../controllers/registry-controller.js";
import {
	conversationTargetTypes,
	edgeRecordType,
	getActionBarAskExtensionTags,
	getActionBarChatExtensionTags,
	getEdgeRanges,
	getFieldRel,
} from "../../controllers/catalog-controller.js";
import type { TComboboxOption, TDiscussion, TPassageQuote, TQuestionAgain, TQuestionFork } from "../../../domains/schemas.js";
import { CONVERSATION_DOMAIN, FILE_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import {
	ConversationModelSchema,
	ConversationProviderSchema,
	SessionListSchema,
	type TConversationModel,
	type TConversationProvider,
} from "@haibun/core/lib/conversation/domains/conversation.js";
import { anIndividual, type TContextIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { GraphQueryResultSchema, pageBound } from "@haibun/core/lib/quad-types.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { AccessQuery, LinkRelations, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { STATUS, TRACE_RECORD } from "@haibun/core/lib/domains/protocol.js";
import { hasEventStream, subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import { currentSubjectState } from "../../controllers/subject-controller.js";
import { SignalController } from "../../controllers/signal-controller.js";
import { nextQuestion, startTurn, allowForTurns, readTurnAllowance, turnAllowance, withdrawFromTurns } from "../controllers/conversation-controller.js";
import {
	askDraft,
	closeConversation,
	conversationState,
	dispatchConversationEvent,
	STOPPED_BY_THE_READER,
	followReportedTurns,
	gainedSince,
	sessionsRead,
	inFlight,
	openConversation,
	turnEnded,
	type TAskedTurn,
	type TConversationState,
} from "../controllers/conversation-controller.js";
import { pageMay } from "../../controllers/authority-controller.js";
import { harvestChatViewLd } from "./context-harvest.js";
import { RUN_OR_ALLOW_LABEL, runRefusedLabel, SHU_TAG } from "../../../domains/elements.js";
import { openAuthority } from "../../controllers/remedy-controller.js";
import { ViewDrawerController } from "../../controllers/view-drawer-controller.js";
import { defineElement } from "../../controllers/element-controller.js";
import { actionRef, recordRef, stepRef } from "../../components/shu-ref.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import { embeddedPageView } from "../../controllers/page-cell-controller.js";
import { embeddedViewLd } from "../../derivations/embedding.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { readerZone } from "../../derivations/time-format.js";
import { sessionLabel, type TListedSession } from "../derivations/session-label.js";
import "../../components/shu-combobox.js";
import { LinkCompletionController } from "../../controllers/link-completion-controller.js";
import { linkVocabulary, searchLinkTargets } from "../../controllers/read-controller.js";
import { linkCompletionTemplate } from "../../components/link-completion.js";
import "../../components/shu-field.js";
import { LoadController } from "../../controllers/load-controller.js";
import { readOutcome } from "../../controllers/read-controller.js";
import { AnnounceController } from "../../controllers/announce-controller.js";
import { POLITENESS } from "../../../domains/announcement.js";
import { ASK_TOOL_LIMIT_MOST } from "../../../domains/hydration.js";

const TOOL_LIMIT_MIN = 0;
/** The attach icon's glyph and its title, which names what it does. */
const ATTACH_GLYPH = "📎";
/** The state of a provider whose discovery returned no answer, which the reason of the failure completes. */
export const DISCOVERY_NO_RESPONSE = "did not respond to discovery";
/** The notice shown where the catalog completed with no model to choose. */
export const NO_MODELS_SAID = "Actuality offers no model.";
/** The accessible name of a file's Remove control, which names the file it removes. */
export const removeFileLabel = (name: string): string => `Remove ${name}`;
/** The note beside the draft of a question from the history being edited, which a send starts as a new branch. */
export const FORK_STARTS_BRANCH = "Send starts a new branch from that question.";
/** The phrase that states a discussion is a branch of its turn, where the question replies to one. */
export const AS_BRANCH_OF_TURN = "as a branch of its turn";
const ATTACH_TITLE = "Add files to the question";
/** The label of the question settings' field that states what these turns may do. */
const AUTHORITY_LABEL = "Authority";
/** The session selector's choice that leaves the conversation, so the next question starts a session. */
export const NEW_CONVERSATION: TComboboxOption = { value: "new", label: "new conversation" };

/** A page of the models, and how many models actuality offers; a response without a list is a failed read. */
const CatalogPageSchema = GraphQueryResultSchema.extend({ vertices: z.array(ConversationModelSchema) });
/** The read that pages through the records of any declared type. */
const READS_A_TYPE = "graphQuery";
/** How many models one read of the catalog requests. */
const CATALOG_PAGE = 50;

/** What the model catalog's read holds: each target the reader may choose, the conversation target type of each by its id (the
 *  type whose conversation carries a turn to it), and the providers whose models actuality didn't register, as their records state
 *  it, for each target type grouped by one. */
type TAskCatalog = { models: TConversationModel[]; targetTypeOf: ReadonlyMap<string, string>; providersWithout: { type: string; providers: TConversationProvider[] }[] };
/** The catalog of a run without a conversation target type or a step that reads one. */
const EMPTY_CATALOG: TAskCatalog = { models: [], targetTypeOf: new Map(), providersWithout: [] };
/** A page of the providers the models are grouped under. */
const ProviderPageSchema = GraphQueryResultSchema.extend({ vertices: z.array(ConversationProviderSchema) });

/** The type under which the records of the model type `models` are grouped, as that type declares it: the provider
 *  that serves each model. */
function providerType(models: string): string | undefined {
	const ranges = getEdgeRanges(models);
	if (ranges === undefined) return undefined;
	const grouping = Object.keys(ranges).find((field) => getFieldRel(models, field) === LinkRelations.CONTEXT.rel);
	return grouping ? edgeRecordType(models, grouping) : undefined;
}

/** The types of the conversation targets and of their provider records. A write of any of them reads the targets again. */
function modelTypes(): string[] {
	return conversationTargetTypes().flatMap((targets) => {
		const providers = providerType(targets);
		return providers === undefined ? [targets] : [targets, providers];
	});
}
/** A file the reader added to a question: its name, the record actuality keeps it as, and the page's own copy of it where
 *  it is an image. */
type TAddedFile = { name: string; record: TContextIndividual; shown?: string };

/** A file's bytes as a data: URL. */
function readAsDataUrl(file: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error === null ? new Error(`the file ${file instanceof File ? file.name : "chosen"} couldn't be read`) : reader.error);
		reader.readAsDataURL(file);
	});
}

/** What the chat stores between visits: the model that receives a question, and how many chained tool calls a turn may make.
 *  The view hash addresses the conversation, so the chat doesn't store it. */
const ChatSchema = z.object({
	/** The model the reader chose; unset until the reader or the catalog names one. */
	model: z.string().optional().describe("Model"),
	toolLimit: z.number().int().min(TOOL_LIMIT_MIN).max(ASK_TOOL_LIMIT_MOST).describe("Tool calls"),
	showControls: z.boolean(),
});

/** The labels of the chat's controls, each its field's description: a question's session, the model, and the tool calls. */
const SESSION_LABEL = fieldLabel(TurnEnvelopeSchema.shape.session);
const MODEL_LABEL = fieldLabel(ChatSchema.shape.model);
const TOOL_CALLS_LABEL = fieldLabel(ChatSchema.shape.toolLimit);

/** Size a text input to the lines it holds. */
function fitToText(input: HTMLTextAreaElement): void {
	input.style.height = "auto";
	input.style.height = `${input.scrollHeight}px`;
}

/** Put a question that wasn't sent back in the input and in the page's draft, where the reader hasn't written another. */
function restoreQuestion(input: HTMLTextAreaElement, prompt: string): void {
	input.value ||= prompt;
	askDraft.set(input.value);
}

/** The key of a refused call: its turn's question, its step and its arguments, so two calls of one step with other arguments, or of
 *  another turn, run apart. The step leads the key, so a reader locates a call's control by its step. */
const runKey = (askId: string, { step, args }: TRefusedCall): string => `${step} ${askId} ${JSON.stringify(args)}`;
/** What a run of a refused call returns: the record of the step it ran. */
const RanSchema = z.looseObject({ [TRACE_RECORD]: IndividualAddressSchema });

/** A discussion the next question carries, with the assertion set its branch runs under once the reader assumed otherwise. */
type TDiscussing = TDiscussion & { readonly assuming?: TIndividualAddress };

/** The records the next question of `discussing` names: the discussion's, and the assertion set its branch runs under, by which the
 *  branch's turns name the set. */
const discussedPatterns = ({ patterns, assuming }: TDiscussing): TContextPattern[] => [
	...patterns,
	...(assuming === undefined ? [] : [anIndividual(assuming.persistedAs, assuming.id)]),
];

/** How a call the reader ran ended: as the record of its step, as proved under the assertion set of its branch, which records no step,
 *  or as refused. */
type TRan = { running: true } | { record: TIndividualAddress } | { assuming: TIndividualAddress } | { refusal: TPageRefusal };

export class ShuAsk extends ShuElement<typeof ChatSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		shuIconButtonStyles,
		css`
		:host, .transcript { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1 1 auto; }
		.input-line {
			display: flex; flex-wrap: wrap; gap: var(--shu-space-2); align-items: center;
			min-width: 0;
		}
		.input-line {
			padding: var(--shu-space-3) var(--shu-space-4); flex-shrink: 0;
		}
		.chat-input {
			flex: 1 1 0; min-width: 16ch; resize: none;
			max-height: calc(var(--shu-input-h) * 4);
			overflow-y: auto; line-height: 1.4;
		}
		::slotted([slot="mode-toggle"]), ::slotted(.mode-select) { flex: 0 0 auto; }
		.refusal { flex-basis: 100%; font-size: var(--shu-font-sm); color: var(--shu-error); }
		.link-completion { flex-basis: 100%; list-style: none; margin: 0; padding: 0; border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); }
		.link-completion li { padding: var(--shu-space-1) var(--shu-space-3); cursor: pointer; }
		.link-completion li[aria-selected="true"], .link-completion li:hover { background: var(--shu-bg-hover); }
		.link-completion .secondary, .link-unread { font-size: var(--shu-font-sm); color: var(--shu-fg-faded); }
		.link-unread { flex-basis: 100%; }
		.ask-files, .turn-authority { flex: 0 0 auto; padding: 0 var(--shu-space-4); margin: 0; ${unsafeCSS(SHU_METADATA_CSS)} }
		.ask-files > .shu-disclosure > summary { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
		.ask-files img { max-height: 4rem; }
		.turn-authority { list-style: none; }
		.forking { ${unsafeCSS(SHU_METADATA_CSS)} }
		.send-btn, .stop-btn {
			padding: var(--shu-space-1) var(--shu-space-4); border: var(--shu-border-w) solid transparent;
			border-radius: var(--shu-radius); font: inherit; font-size: var(--shu-font-md);
			cursor: pointer; flex-shrink: 0; min-height: var(--shu-input-h);
		}
		button.send-btn:not(:disabled) { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
		.stop-btn { background: var(--shu-error); color: var(--shu-accent-fg); border-color: var(--shu-error); }
		.send-btn:hover, .stop-btn:hover { filter: brightness(1.1); }
	`,
	];
	static schema = ChatSchema;
	static domainSelector = SHU_TAG.ASK;
	/** A new visit restores the chosen model and tool limit. */
	static persistFields = ["model", "toolLimit"] as const;

	readonly #settings = new ViewDrawerController(this, {
		concern: pageConcern("question-settings"),
		title: "Question settings",
		shown: () => this.showControls,
		setShown: (showControls) => this.setState({ showControls }),
		content: () => this.settingsTemplate(this.#conversation.state),
	});

	/** The targets the reader may choose, of each conversation target type. A question asked while it reads waits on that read
	 *  rather than making another, and a read that fails is left for the next question to make again. */
	readonly #catalog = new LoadController<TAskCatalog>(this, () => readOutcome(() => this.readCatalog()));
	/** The sessions actuality lists, as data: what each is called is derived where it renders, so what a session gained
	 *  goes as soon as this page reads it. */
	readonly #sessions = new LoadController<TListedSession[]>(this, (signal) => readOutcome(() => this.listSessions(signal)));
	/** Why the reader's last question was not sent. It shows beside the input until the turn or the conversation moves,
	 *  so a refusal is never shown for a question the reader did not submit. */
	#refusal: string | null = null;
	/** The refusal of a question cell sent again, which states its cause and its remedy. */
	#againRefused: TPageRefusal | null = null;
	/** Why the question wasn't sent, announced at once as the pane shows it. */
	readonly #refused = new AnnounceController(this, POLITENESS.assertive);
	/** The records of the site's store a typed link in the question can name. */
	readonly #links = new LinkCompletionController(this, searchLinkTargets, linkVocabulary);
	/** The files the reader added to the question being written: the record actuality keeps each as, which the question
	 *  names among the records it is about, and the page's own copy of an image, which it shows. */
	#files: TAddedFile[] = [];
	/** Whether the disclosure of the added files is open. */
	#filesOpen = false;
	/** Each refused call the reader ran, by its turn, its step and its arguments: running, or how it ended. A call is marked running
	 *  before its request is sent, so a second press doesn't run it twice. */
	#ran = new Map<string, TRan>();
	/** The records of the steps the reader ran since the last question, each with the session of its turn, which the next question
	 *  of that session names among the records it is about, so the model reads what each step did. */
	#runsCarried: Array<{ session: string | null; pattern: TContextPattern }> = [];
	/** A question from the history put in the input to edit: the records it was about and the turn it replied to, which
	 *  the edited question is sent with in place of the active record and the bar's turn. */
	#forking: Omit<TQuestionFork, "prompt" | "send"> | null = null;
	/** The records a badge's Discuss control added to the next question, the turn it replies to where the badge is inside a turn, the
	 *  assertion the badge's state rests on, and the assertion set the reader assumed in its place. */
	#discussing: TDiscussing | null = null;
	/** Whether the discussion's assertion set is being written, and the refusal of its last write. */
	#assumeWriting = false;
	#assumeRefused: TPageRefusal | null = null;
	#conversation = new SignalController(
		this,
		conversationState,
		(conversation, before) => this.onConversationMove(conversation, before),
		(conversation) => [conversation.status, conversation.session, conversation.asked?.status, conversation.asked?.refused.length],
	);

	/** The input's placeholder, which names the embedded page's view where the page embeds one. */
	private inputPlaceholder(): string {
		const view = embeddedPageView.get();
		return `Ask about ${view === null ? "this" : view.name}...`;
	}

	constructor() {
		// A deployment sets the tool limit an ask starts with, and a limit the reader chose is remembered over it.
		super(ChatSchema, { toolLimit: deploymentAskToolLimit(), showControls: false });
	}

	protected override onConnected(): void {
		this.#readModels();
		// Actuality's models are the records of its model type, which discovery and a new profile write, and discovery records
		// each provider it queried, so the models are read again when actuality records either.
		if (hasEventStream())
			this.autoTeardown(
				subscribeBatchedEvents({
					onBatch: (events) => {
						const read = modelTypes();
						if (!extractQuadsFromEvents(events).some((quad) => read.includes(quad.namedGraph))) return;
						void this.#catalog.refresh().then(() => this.#settleModel());
					},
				}),
			);
		void this.refreshSessionList();
		// A turn that any page sends changes what a session holds, so the list is read again on actuality's reports rather
		// than on this page's own turns alone.
		this.autoTeardown(followReportedTurns(() => void this.refreshSessionList()));
		// What this page has read of a session sets what the list shows each gained, so opening one states the list again.
		this.watchSignal(sessionsRead);
		this.watchSignal(turnAllowance);
		this.watchSignal(embeddedPageView);
		readTurnAllowance().catch((err: unknown) => reportToRun("error", "shu-ask", `what this page allows its turns was not read: ${errorDetail(err)}`));
	}

	/** What the selector offers: a new conversation, then each session actuality lists. */
	private sessionOptions(): TComboboxOption[] {
		return [
			NEW_CONVERSATION,
			...(this.#sessions.page === undefined ? [] : this.#sessions.page).map((session) => ({
				value: session.session,
				label: sessionLabel(session, gainedSince(session.session, session.turns), new Date(), readerZone()),
			})),
		];
	}

	/** Fetch the persisted chat sessions (newest first) for the selector. */
	private async listSessions(signal: AbortSignal): Promise<TListedSession[]> {
		await getAvailableSteps();
		const list = chosenConversation()?.steps.sessions;
		if (list === undefined) return [];
		// A response that doesn't carry a list is a failed read, not an empty one: the schema states what came back instead.
		return (await conduit().follow(reads(list.method), "ask: list the sessions", SessionListSchema, signal)).sessions;
	}

	/** Refresh the selector's sessions. A failed read leaves the selector as it was and is reported: which sessions exist
	 *  is beside the conversation, which continues whether or not the list came back. */
	private async refreshSessionList(): Promise<void> {
		const refused = await this.#sessions.refresh();
		if (refused !== undefined) reportToRun("error", "shu-ask", `the session list did not refresh: ${refused.error}`);
	}

	/** Any move clears the refusal. The page's turn that ends while the pane is mounted lists its session, and a completed
	 *  response is spoken. */
	private onConversationMove(conversation: TConversationState, before: TConversationState | undefined): void {
		this.#refusal = null;
		this.#againRefused = null;
		const turn = conversation.asked;
		if (!turn || !turnEnded(before?.asked?.status, turn.status)) return;
		if (turn.status === STATUS.completed) {
			this.shadowRoot?.querySelectorAll<HTMLElement>("shu-voice-client").forEach((el) => {
				const maybeSpeak = (el as { speak?: unknown }).speak;
				if (typeof maybeSpeak === "function") maybeSpeak.call(el, turn.response);
			});
		}
		// Actuality writes the turn, so the session list changes.
		void this.refreshSessionList();
	}

	private onSessionChange = (e: CustomEvent<{ value: string }>): void => {
		const { value } = e.detail;
		if (value === NEW_CONVERSATION.value) closeConversation();
		else void openConversation(value, "activate");
	};

	/** Read the model catalog, reporting a read that fails to actuality. */
	#readModels(): void {
		this.loadModels().catch((err: unknown) => reportToRun("error", "shu-ask", `the model catalog was not read: ${errorDetail(err)}`));
	}

	/** Reads the model catalog where it isn't read, and settles the chosen model on one it offers. */
	private async loadModels(): Promise<void> {
		await this.#catalog.settled();
		this.#settleModel();
	}

	/** The targets the catalog read, empty before it completes. */
	get #models(): TConversationModel[] {
		const catalog = this.#catalog.page;
		return catalog === undefined ? [] : catalog.models;
	}

	/** Every target actuality offers, of each conversation target type, each read a page at a time until the pages hold as many as the
	 *  listing states, with the type of each and the providers whose models actuality didn't register. */
	private async readCatalog(): Promise<TAskCatalog> {
		await getAvailableSteps();
		const types = conversationTargetTypes();
		if (types.length === 0 || findStep(READS_A_TYPE)?.callable !== true) return EMPTY_CATALOG;
		const targets = await Promise.all(types.map(async (type) => ({ type, models: await this.readTargets(type) })));
		return {
			models: targets.flatMap(({ models }) => models),
			targetTypeOf: new Map(targets.flatMap(({ type, models }) => models.map((model) => [model.id, type] as const))),
			providersWithout: (await Promise.all(types.map((type) => this.readProvidersWithout(type)))).flatMap((without) => (without === undefined ? [] : [without])),
		};
	}

	/** The targets of `type`, read a page at a time until the pages hold as many as the listing states. */
	private async readTargets(type: string): Promise<TConversationModel[]> {
		const models: TConversationModel[] = [];
		for (;;) {
			const page = await conduit().follow(
				reads(requireStep(READS_A_TYPE), { query: { label: type, accessLevel: AccessQuery.all, offset: models.length, bound: pageBound(CATALOG_PAGE) } }),
				`ask: read the targets of ${type}`,
				CatalogPageSchema,
			);
			models.push(...page.vertices);
			if (page.vertices.length === 0 || (!page.saturated && models.length >= page.total)) return models;
		}
	}

	/** The providers whose models actuality didn't register, read from the records of the type its models are grouped under. */
	private async readProvidersWithout(models: string): Promise<{ type: string; providers: TConversationProvider[] } | undefined> {
		const type = providerType(models);
		if (!type || findStep(READS_A_TYPE)?.callable !== true) return undefined;
		const page = await conduit().follow(
			reads(requireStep(READS_A_TYPE), { query: { label: type, accessLevel: AccessQuery.all, offset: 0, bound: pageBound(CATALOG_PAGE) } }),
			"ask: read the providers",
			ProviderPageSchema,
		);
		return { type, providers: page.vertices.filter((provider) => provider.models === 0) };
	}

	/** The providers whose models actuality didn't register, each linked to its record, with why. */
	private providersWithoutTemplate(): TemplateResult | typeof nothing {
		const catalog = this.#catalog.page;
		const without = (catalog === undefined ? [] : catalog.providersWithout).flatMap(({ type, providers }) => providers.map((provider) => ({ type, provider })));
		if (without.length === 0) return nothing;
		return html`<span class="providers-without" data-concern=${SHU_CONCERNS["providers-without"]}>${without.map(
			({ type, provider }) =>
				html`<span>${recordRef({ persistedAs: type, id: provider.id })}: ${provider.answered ? "didn't list a model" : provider.why === undefined ? DISCOVERY_NO_RESPONSE : `${DISCOVERY_NO_RESPONSE}: ${provider.why}`}</span>`,
		)}</span>`;
	}

	/** Settle the chosen model on one actuality offers. A stored model choice that actuality no longer offers, as one stored
	 *  under a provider since renamed, is replaced by actuality's standing model. Where actuality doesn't state a standing
	 *  model, it is replaced by a model that states it does not reason, since a reasoning model's response can spend the
	 *  turn's token budget on reasoning and return without text. Without a catalog, the stored choice stands. */
	#settleModel(): void {
		const models = this.#models;
		if (models.length > 0 && !models.some((m) => m.id === this.state.model))
			this.setState({ model: (models.find((m) => m.standing) ?? models.find((m) => m.capabilities?.thinking === false) ?? itemAt(models, 0)).id });
		const { model } = this.state;
		const type = model === undefined ? undefined : this.#catalog.page?.targetTypeOf.get(model);
		// A turn is sent through the conversation of the chosen target's type.
		if (type !== undefined) chooseConversation(type);
	}

	/** The model a question is sent to: the settled choice. */
	private offeredModel(): string {
		this.#settleModel();
		const { model } = this.state;
		if (model === undefined) throw new Error("the question can't be sent because no model is chosen and actuality's model catalog is empty. Register a model with actuality.");
		return model;
	}

	// U-DECISION: up front the ask keeps the draft, Send or Stop, the attach icon, the context line its extensions render, a refused
	// call's one line and a fork's one line; the session, the model, the tool limit and the turns' authority are question settings.
	render(): TemplateResult {
		const conversation = this.#conversation.state;
		const running = inFlight(conversation.asked?.status);
		const refusal = this.#refusal;
		// The input line's own extensions, and the ask pane's: this pane owns the line in its mode, so it renders both.
		const uiExtensionTags = [...getActionBarChatExtensionTags(), ...getActionBarAskExtensionTags()];
		return html`
			<div class="transcript"><slot></slot></div>
			${this.refusedCallsTemplate(conversation.asked)}
			${this.filesTemplate()}
			<div class="input-line">
				<slot name="mode-toggle"></slot>
				${this.#settings.inPane || !this.columnActive ? nothing : iconToggle(this.#settings.settingsToggle)}
				${this.forkingTemplate()}${this.discussingTemplate()}
				<textarea class="chat-input" placeholder=${this.inputPlaceholder()} data-concern=${SHU_CONCERNS["chat-input"]} rows="1" autofocus @input=${this.onChatInput} @keydown=${this.onChatKeydown}></textarea>
				${linkCompletionTemplate(this.#links)}
				${this.attachTemplate()}
				${safeHTML(customElementsHtml(uiExtensionTags))}
				<button type="button" class="send-btn" data-concern=${SHU_CONCERNS["chat-submit"]} style=${running ? "display:none" : ""} @click=${this.submitChat}>Send</button>
				<button type="button" class="stop-btn" style=${running ? "" : "display:none"} @click=${this.onStop}>Stop</button>
				${refusal ? html`<span class="refusal">${this.#refused.holds(refusal)}</span>` : nothing}
				${this.#againRefused === null ? nothing : html`<shu-refusal class="refusal" .refusal=${this.#againRefused}></shu-refusal>`}
			</div>
		`;
	}

	// U-DECISION: an edited earlier question states its branch on one line beside the draft, with Cancel, rather than a block above the line.
	/** The line beside the draft that states a question from the history is being edited, with the control that cancels the edit. */
	private forkingTemplate(): TemplateResult | typeof nothing {
		if (this.#forking === null) return nothing;
		return html`<span class="forking" ${roleOf("status")} data-concern=${SHU_CONCERNS["chat-forking"]}
			>Editing an earlier question. ${FORK_STARTS_BRANCH} <button type="button" @click=${this.onCancelFork}>Cancel</button></span
		>`;
	}

	/** The line beside the draft that names the records a badge's Discuss control added to the next question, with the control that
	 *  removes them. A discussion of a badge whose state rests on an assertion offers "Assume otherwise", which writes the assertion set
	 *  that states the assertion's other outcome; the line then names the set, which the branch's steps run under. */
	private discussingTemplate(): TemplateResult | typeof nothing {
		const discussing = this.#discussing;
		if (discussing === null) return nothing;
		const { assertion, assuming, inReplyTo } = discussing;
		const records = discussing.patterns.flatMap((pattern) => (pattern.kind === DENOTES.individual ? [recordRef({ persistedAs: pattern.persistedAs, id: pattern.id })] : []));
		const other = assertion === undefined || assuming !== undefined ? undefined : otherOutcome(assertion.outcome);
		const writing = this.#assumeWriting;
		const refused = this.#assumeRefused;
		return html`<span class="forking" data-concern=${SHU_CONCERNS["chat-discussing"]}
			>Discussing ${records.map((record, at) => html`${at === 0 ? "" : ", "}${record}`)}${inReplyTo === undefined ? "" : `, ${AS_BRANCH_OF_TURN}`}${
				assuming === undefined
					? ""
					: html`, <span data-concern=${SHU_CONCERNS["chat-assuming"]} ${liveStatus(`The steps of this branch run assuming ${assuming.persistedAs} ${assuming.id}`)}>assuming ${recordRef(assuming)}</span>`
			}.
			${
				other === undefined
					? nothing
					: html`<button
						type="button" data-concern=${SHU_CONCERNS["chat-assume-otherwise"]}
						title=${`Records the hypothesis that the assertion's outcome is ${other}. The steps of this branch then run under that hypothesis.`}
						?disabled=${writing} ${controlState(ARIA_PARTS.busy, writing)}
						@click=${this.onAssumeOtherwise}
					>Assume otherwise</button>`
			}
			<button type="button" @click=${this.onCancelDiscussion}>Cancel</button>
			${refused === null ? nothing : html`<shu-refusal data-concern=${SHU_CONCERNS["chat-assume-refusal"]} .refusal=${refused}></shu-refusal>`}</span
		>`;
	}

	/** Writes the assertion set that states the other outcome of the assertion the discussed badge's state rests on, and adds the set to
	 *  the discussion, or shows the refusal of its write. A discussion the reader cancelled or replaced during the write doesn't take it. */
	private onAssumeOtherwise = async (): Promise<void> => {
		const discussing = this.#discussing;
		if (discussing?.assertion === undefined || this.#assumeWriting) return;
		this.#assumeWriting = true;
		this.#assumeRefused = null;
		this.requestUpdate();
		const written = await writeAssumedOtherwise(discussing.assertion);
		this.#assumeWriting = false;
		this.requestUpdate();
		if (this.#discussing !== discussing) return;
		if (written.ok) this.#discussing = { ...discussing, assuming: written.value };
		else this.#assumeRefused = written.refusal;
	};

	// U-DECISION: the native file input is hidden behind an attach icon after the draft, which opens it; the input keeps its page target,
	// so a feature sets its files as a reader choosing them does.
	/** The attach icon and the file input it opens, where the conversation holds the step that keeps a question's file. */
	private attachTemplate(): TemplateResult | typeof nothing {
		if (chosenConversation()?.steps.file === undefined) return nothing;
		return html`${iconToggle({ concern: pageConcern("ask-attach"), glyph: ATTACH_GLYPH, title: ATTACH_TITLE, press: this.onAttach })}<input
				type="file" multiple hidden data-concern=${SHU_CONCERNS["ask-file"]} @change=${this.onFilesChosen} />`;
	}

	/** Opens the file input, as the attach icon's press. */
	private readonly onAttach = (): void => this.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]')?.click();

	// U-DECISION: the files a question carries are one line, their count and names, and each file with its Remove is behind that
	// line's disclosure.
	/** The files added to the question being written: one line with their count and names, each file with Remove behind it. */
	private filesTemplate(): TemplateResult | typeof nothing {
		const files = this.#files;
		if (files.length === 0) return nothing;
		const named = `${files.length} ${files.length === 1 ? "file" : "files"}: ${files.map((file) => file.name).join(", ")}`;
		const each = html`<ul>
			${files.map(
				(file) =>
					html`<li><span data-concern=${SHU_CONCERNS["ask-file-shown"]}>${file.shown ? html`<img src=${file.shown} alt=${file.name} />` : file.name}</span>
						<button type="button" ${labelledAs(removeFileLabel(file.name))} @click=${() => this.removeFile(file)}>Remove</button></li>`,
			)}
		</ul>`;
		return html`<div class="ask-files">${disclosure(named, each, this.#filesOpen, { onToggle: this.onFilesToggle })}</div>`;
	}

	/** Holds whether the files' disclosure is open, which a render keeps. */
	private readonly onFilesToggle = (open: boolean): void => {
		this.#filesOpen = open;
		this.requestUpdate();
	};

	// U-DECISION: a refused call stays up front as one line naming its step and the action it lacked, with its arguments, Run, Allow
	// and the control that shows this key behind "Run or allow"; the key is linked through the remedy controller's openAuthority.
	/** Each call the last turn was refused, as one line, with the controls that run it and allow its action behind a disclosure. */
	private refusedCallsTemplate(asked: TAskedTurn | null): TemplateResult | typeof nothing {
		if (asked === null || asked.refused.length === 0) return nothing;
		const ended = !inFlight(asked.status);
		const allowed = turnAllowance.get();
		return html`<ul class="turn-authority">
			${asked.refused.map((call) => {
				const { step, action, args } = call;
				const key = asked.askId === null ? undefined : runKey(asked.askId, call);
				const ran = key === undefined ? undefined : this.#ran.get(key);
				const runs = ended && pageMay(action) && key !== undefined && ran === undefined;
				const allows = ended && pageMay(action) && !allowed.includes(action);
				const controls = html`<code>${JSON.stringify(args)}</code>
					${runs ? html`<button type="button" data-concern=${SHU_CONCERNS["turn-run"]} value=${key} ${labelledAs(runRefusedLabel(step))} @click=${this.onRun}>Run it with this key</button>` : nothing}
					${allows ? html`<button type="button" data-concern=${SHU_CONCERNS["turn-allow"]} value=${action} @click=${this.onAllow}>Allow ${action} for these turns</button>` : nothing}
					${this.thisKeyTemplate()}`;
				return html`<li>
					${stepRef(step)} was refused because the turn didn't have ${actionRef(action)}.
					${this.ranTemplate(ran)}
					${disclosure(RUN_OR_ALLOW_LABEL, controls, false)}
				</li>`;
			})}
		</ul>`;
	}

	/** How a call the reader ran ended: the record of its step, which the next question carries; that it was proved under the assertion
	 *  set of its branch; or its refusal. */
	private ranTemplate(ran: TRan | undefined): TemplateResult | typeof nothing {
		if (ran === undefined || "running" in ran) return nothing;
		if ("record" in ran) return html`<span data-concern=${SHU_CONCERNS["turn-ran"]}>Ran as ${recordRef(ran.record)}. The next question includes this record.</span>`;
		if ("assuming" in ran)
			return html`<span data-concern=${SHU_CONCERNS["turn-proved-assuming"]}>Proved under the assumption ${recordRef(ran.assuming)}. No step was recorded.</span>`;
		return html`<shu-refusal data-concern=${SHU_CONCERNS["turn-run-refusal"]} .refusal=${ran.refusal}></shu-refusal>`;
	}

	/** The words that name the key these turns and a run act with, linked to the page's key. */
	private thisKeyTemplate(): TemplateResult {
		return html`<span>Running a call and allowing an action both use <button type="button" @click=${openAuthority}>this key</button>.</span>`;
	}

	/**
	 * What these turns may do, in the question settings under Authority: what the last turn was delegated, and what the reader
	 * allowed, each with the control that withdraws it.
	 */
	private authorityTemplate(asked: TAskedTurn | null): TemplateResult {
		const allowed = turnAllowance.get();
		const delegated = asked === null ? [] : asked.delegated;
		return html`<shu-field label=${AUTHORITY_LABEL}>
			<div class="authority">
				${delegated.length > 0 ? html`<p data-concern=${SHU_CONCERNS["turn-held"]}>The last turn was delegated ${delegated.map((action, i) => html`${i ? ", " : ""}${actionRef(action)}`)}.</p>` : nothing}
				${
					allowed.length > 0
						? html`<p>These turns are also allowed:</p>
							<ul>
								${allowed.map((action) => html`<li>${actionRef(action)} <button type="button" value=${action} @click=${this.onWithdraw}>Withdraw</button></li>`)}
							</ul>`
						: delegated.length === 0
							? html`<p>These turns can use the actions that <button type="button" @click=${openAuthority}>this key</button> delegates to them.</p>`
							: nothing
				}
			</div>
		</shu-field>`;
	}

	/** Allow the action for the page's later turns. The refused turn stays as it ended; the reader runs its call, or asks again. */
	private onAllow = (e: Event): void => void this.showingRefusal(() => allowForTurns((e.currentTarget as HTMLButtonElement).value));

	/** Run a call the turn was refused, with the arguments of the model's call, under the page's own key, as a reply to the turn's
	 *  question, so the step's record replies to that question. The next question names the step's record, so the model reads what
	 *  the step did. A turn of a branch that runs under an assertion set proves the call under the set, through the `assuming` combinator,
	 *  which reads and records no step. Where the call is refused, the page shows its refusal beside the call. */
	private onRun = (e: Event): void => {
		const key = (e.currentTarget as HTMLButtonElement).value;
		const asked = this.#conversation.state.asked;
		if (!asked || asked.askId === null || this.#ran.has(key)) return;
		const { askId, session } = asked;
		const call = asked.refused.find((refused) => runKey(askId, refused) === key);
		if (call === undefined) return;
		const { assuming } = asked;
		this.#ran.set(key, { running: true });
		this.requestUpdate();
		void (async () => {
			this.#ran.set(key, assuming === null ? await this.ranRecorded(call, askId, session) : await this.ranAssuming(call, assuming));
			this.requestUpdate();
		})();
	};

	/** Runs the refused call `call` as a reply to the question `askId`, and carries its step's record to the session's next question. */
	private async ranRecorded(call: TRefusedCall, askId: string, session: string | null): Promise<TRan> {
		const ran = await followLink(actsInReplyTo(call.step, call.args, askId), "ask: run a refused call with the page's key", RanSchema);
		if (!ran.ok) return { refusal: ran.refusal };
		const record = ran.value[TRACE_RECORD];
		this.#runsCarried = [...this.#runsCarried, { session, pattern: anIndividual(record.persistedAs, record.id) }];
		return { record };
	}

	/** Proves the refused call `call` under the assertion set `assuming`. */
	private async ranAssuming(call: TRefusedCall, assuming: TIndividualAddress): Promise<TRan> {
		const proved = await followLink(assumingLink(assuming, call.step, call.args), "ask: prove a refused call under the assertion set of its branch", z.unknown());
		return proved.ok ? { assuming } : { refusal: proved.refusal };
	}
	private onWithdraw = (e: Event): void => void this.showingRefusal(() => withdrawFromTurns((e.currentTarget as HTMLButtonElement).value));

	/** Do what the reader asked for here, and show why it failed where a question's refusal is shown. */
	private async showingRefusal(doing: () => Promise<unknown>): Promise<void> {
		try {
			await doing();
		} catch (err) {
			this.#refusal = errorDetail(err);
			this.requestUpdate();
		}
	}

	/** What the reader states about the conversation: the session the questions
	 *  join, the model that responds to them, how many tool calls a turn chains, and what a turn sends about the records. */
	private settingsTemplate(conversation: TConversationState): TemplateResult {
		return html`
			<shu-field label=${SESSION_LABEL}>
				<shu-combobox class="session-select" concern=${SHU_CONCERNS["session-select"]} label=${SESSION_LABEL} placeholder="session..." .options=${this.sessionOptions()} .value=${conversation.session === null ? NEW_CONVERSATION.value : conversation.session} @combo-change=${this.onSessionChange}></shu-combobox>
			</shu-field>
				${
					this.#models.length > 0
						? html`<shu-field label=${MODEL_LABEL}><shu-combobox class="model-select" concern=${SHU_CONCERNS["model-select"]} label=${MODEL_LABEL} placeholder="model..." .options=${this.#models.map((m) => ({ value: m.id, label: m.displayName || m.id }))} .value=${this.offeredModel()} @combo-change=${this.onModelChange}></shu-combobox></shu-field>`
						: this.#catalog.completed
							? html`<span data-concern=${SHU_CONCERNS["no-models"]}>${NO_MODELS_SAID}</span>`
							: nothing
				}
				${this.providersWithoutTemplate()}
				<shu-field label=${TOOL_CALLS_LABEL} title="The most rounds of tool calls a turn makes. A round is one reply from the model with the calls it requests. A turn that uses every round without a response fails. With 0, the model is offered no tools.">
					<input class="tool-limit" type="number" ${labelledAs(TOOL_CALLS_LABEL)} min=${TOOL_LIMIT_MIN} max=${ASK_TOOL_LIMIT_MOST} step="1" .value=${String(this.state.toolLimit)} data-concern=${SHU_CONCERNS["tool-limit"]} @change=${this.onToolLimitChange}>
				</shu-field>
				${this.authorityTemplate(conversation.asked)}
		`;
	}

	private onModelChange = (e: CustomEvent<{ value: string }>): void => {
		const model = e.detail.value;
		if (model === this.state.model) return;
		this.setState({ model });
		this.#settleModel();
	};
	private onToolLimitChange = (e: Event): void => {
		const el = e.target as HTMLInputElement;
		const raw = Number.parseInt(el.value, 10);
		// An entry that isn't a number leaves the limit the reader last stated.
		const clamped = Number.isFinite(raw) ? Math.max(TOOL_LIMIT_MIN, Math.min(ASK_TOOL_LIMIT_MOST, raw)) : this.state.toolLimit;
		this.setState({ toolLimit: clamped });
		el.value = String(clamped);
	};
	private onChatInput = (e: Event): void => {
		const el = e.target as HTMLTextAreaElement;
		askDraft.set(el.value);
		fitToText(el);
		void this.#links.read(el);
	};

	protected override firstUpdated(): void {
		// The input holds its own text, so a keystroke writes the page's draft without drawing the pane again. A question written
		// before the pane last closed is back in the input, at the height its lines take, and a draft another view writes, as a
		// fork's question, replaces the input's text.
		this.watchSignal(askDraft, (draft) => this.showDraft(draft));
	}

	/** Puts the page's draft in the input, at the height its lines take, where the input holds other text. */
	private showDraft(draft: string): void {
		const input = this.shadowRoot?.querySelector<HTMLTextAreaElement>(".chat-input");
		if (input === null || input === undefined || input.value === draft) return;
		input.value = draft;
		fitToText(input);
	}
	private onChatKeydown = (e: KeyboardEvent): void => {
		if (this.#links.keydown(e)) return;
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			void this.submitChat();
		}
	};
	/**
	 * Send the question in the conversation, or show why it cannot be sent. Send is hidden while a turn is in flight, and
	 * the refusal covers the Enter key and a conversation still opening, stated once the catalog read in flight has
	 * returned, so the refusal reads the context the question would carry. A question not sent stays in the input, and a
	 * turn that ended before actuality recorded its question puts it back.
	 *
	 * The question carries the active record's bundle, and replies to the actions bar's turn where the scope holds one:
	 * the latest response, or the message the reader selected, where the conversation branches.
	 */
	private submitChat = async (): Promise<void> => {
		const chatInput = this.shadowRoot?.querySelector(".chat-input") as HTMLTextAreaElement | null;
		const prompt = chatInput?.value;
		if (!chatInput || !prompt) return;
		try {
			await this.loadModels();
			// A file the reader added is kept before the question names it, so a question sent during the keep carries it.
			await this.#keeping;
			const { carries, repliesTo } = nextQuestion(currentSubjectState.get());
			const forking = this.#forking;
			this.#forking = null;
			const discussing = this.#discussing;
			this.#discussing = null;
			// A file the reader added is a record actuality keeps, so the question names it as it names any record, and so is each
			// step the reader ran.
			const { session } = this.#conversation.state;
			// The runs of this session are carried, and the runs of another session wait for its next question.
			const carried = this.#runsCarried.filter((run) => run.session === session);
			const added = [...this.#files.map((file) => file.record), ...carried.map(({ pattern }) => pattern)];
			this.#runsCarried = this.#runsCarried.filter((run) => run.session !== session);
			// A question that isn't sent leaves its runs for the next question, as it leaves its files.
			const keepCarried = () => (this.#runsCarried = [...carried, ...this.#runsCarried]);
			// The reader's own question returns the transcript to the newest, as sending a message does in any chat.
			this.querySelector<ShuActivityHistory>(SHU_TAG.ACTIVITY_HISTORY)?.followNewest();
			const asking = forking
				? this.askWith(prompt, [...forking.patterns, ...added], forking.inReplyTo, this.offeredModel())
				: this.askWith(
						prompt,
						[...(carries === null ? [] : carries.bundle.patterns), ...(discussing === null ? [] : discussedPatterns(discussing)), ...added],
						discussing?.inReplyTo ?? repliesTo?.turn,
						this.offeredModel(),
					);
			const files = this.#files;
			this.#files = [];
			chatInput.value = "";
			askDraft.set("");
			chatInput.style.height = "auto";
			const ended = await asking.catch((err: unknown) => {
				this.#files = files;
				this.#discussing = discussing;
				keepCarried();
				throw err;
			});
			for (const file of files) if (file.shown) URL.revokeObjectURL(file.shown);
			if (ended.askId === null) {
				restoreQuestion(chatInput, prompt);
				this.#discussing = discussing;
				keepCarried();
			}
		} catch (err) {
			restoreQuestion(chatInput, prompt);
			this.#refusal = errorDetail(err);
			this.requestUpdate();
		}
	};
	/** Send `prompt` about the records `patterns` name, replying to the turn `inReplyTo` names, in the open conversation, to the
	 *  model `target`, with the tool limit and the context reading the reader set. The view data is the active pane's, whether
	 *  it is a column of the workspace or the bar through which the reader acts. */
	private askWith(prompt: string, patterns: TContextPattern[], inReplyTo: string | undefined, target: string): Promise<TAskedTurn> {
		return startTurn({
			prompt,
			envelope: {
				patterns,
				// The page the reader is on, where a page embedding shu posts it, is part of the view with only the bar open.
				viewLd: [...harvestChatViewLd(document), ...embeddedViewLd(embeddedPageView.get())],
				maxToolCalls: this.state.toolLimit,
				session: this.#conversation.state.session ?? undefined,
				inReplyTo,
			},
			target,
		});
	}

	/** The keep of the files the reader chose last, which a question sent before it ends awaits. */
	#keeping: Promise<void> = Promise.resolve();

	/** Keep each file the reader chose as a record of actuality's, which the question then names. */
	private readonly onFilesChosen = (e: Event): Promise<void> => (this.#keeping = this.keepFiles(e.target as HTMLInputElement));

	/** Keeps each file `input` holds, and adds each record to the files the next question names. A refusal is shown. */
	private async keepFiles(input: HTMLInputElement): Promise<void> {
		try {
			if (input.files === null) throw new Error("the changed input has no file list, so no file was added. Files are added only from an input of type file.");
			for (const file of input.files) {
				const keep = chosenConversation()?.steps.file;
				if (keep === undefined) throw new Error(`the file can't be added to the question because actuality declares no step that returns ${CONVERSATION_DOMAIN.FILE}`);
				const params = { [FILE_PARAM.file]: await readAsDataUrl(file), [FILE_PARAM.name]: file.name };
				const { persistedAs, id } = await conduit().follow(acts(keep.method, params), "ask: keep the question's file", IndividualAddressSchema);
				const shown = isImageFormat(file.type) ? URL.createObjectURL(file) : undefined;
				this.#files = [...this.#files, { name: file.name, record: anIndividual(persistedAs, id), shown }];
			}
		} catch (err) {
			this.#refusal = errorDetail(err);
		}
		input.value = "";
		this.requestUpdate();
	}

	private removeFile(file: TAddedFile): void {
		if (file.shown) URL.revokeObjectURL(file.shown);
		this.#files = this.#files.filter((kept) => kept !== file);
		this.requestUpdate();
	}

	/** Moves the focus to the question draft once the pane renders it, as the input line of the ask mode takes it. */
	override focus(options?: FocusOptions): void {
		void this.updateComplete.then(() => this.shadowRoot?.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(options));
	}

	/** Sends `text`, as the reader typing it and pressing Send does. */
	async enter(text: string): Promise<void> {
		await this.updateComplete;
		const input = this.shadowRoot?.querySelector<HTMLTextAreaElement>(".chat-input");
		if (!input) throw new Error("the ask pane's question input isn't rendered, so the text can't be entered");
		input.value = text;
		askDraft.set(text);
		await this.submitChat();
	}

	/**
	 * Send a question from the history again, replying where it replied, as a branch there: at once as it was, or put in
	 * the input to edit, sent with the records it was about when the reader sends it. A question sent at once is started,
	 * as Send starts one, and the turn responds on the stream.
	 */
	async fork({ prompt, patterns, inReplyTo, send }: TQuestionFork): Promise<void> {
		if (send) {
			void this.showingRefusal(async () => {
				await this.loadModels();
				await this.askWith(prompt, patterns, inReplyTo, this.offeredModel());
			});
			return;
		}
		this.#forking = { patterns, inReplyTo };
		askDraft.set(prompt);
		this.requestUpdate();
		await this.updateComplete;
		this.focus();
	}

	/** Sends the question of the turn `question` of `session` again to the model `target` of `targetType`, the model its turn named, as a
	 *  reply to the turn it replied to, with the records it carried. The conversation opens on the session where it isn't open. */
	async askAgain({ session, question, targetType, target }: TQuestionAgain): Promise<void> {
		await this.showingRefusal(async () => {
			chooseConversation(targetType);
			if (this.#conversation.state.session !== session) await openConversation(session, "update");
			const turn = this.#conversation.state.turns.find(({ askId }) => askId === question);
			if (turn === undefined) {
				// The session as the page read it doesn't hold the question, so the refusal opens the session's first question.
				const refused: TRefusalCause = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: NOTE_LABEL, id: question } };
				const remedy = individualRemedy({ persistedAs: NOTE_LABEL, id: session });
				this.#againRefused = { refused, remedy, error: refusalSaid(refused, remedy) };
				this.requestUpdate();
				return;
			}
			await this.askWith(turn.prompt, turn.bundle, turn.inReplyTo, target);
		});
	}

	/** Quotes the passage a reader selected in a column at the start of the draft, keeping a question the reader already began there, so the
	 *  reader's words stay beside the passage. The column's subject is already the context the question carries. */
	async quotePassage({ quote }: TPassageQuote): Promise<void> {
		askDraft.set(`“${quote}” ${askDraft.get()}`);
		this.requestUpdate();
		await this.updateComplete;
		this.focus();
	}

	/** Adds the records `discussion` names to the next question, which replies to its turn where it names one, and moves the focus to the
	 *  draft. */
	async discuss(discussion: TDiscussion): Promise<void> {
		this.#discussing = discussion;
		this.#assumeRefused = null;
		this.requestUpdate();
		await this.updateComplete;
		this.focus();
	}

	private onCancelDiscussion = (): void => {
		this.#discussing = null;
		this.#assumeRefused = null;
		this.requestUpdate();
	};

	private onCancelFork = (): void => {
		this.#forking = null;
		this.requestUpdate();
	};

	private onStop = (): void => {
		dispatchConversationEvent({ type: "stop", reason: STOPPED_BY_THE_READER });
	};
}

defineElement(SHU_TAG.ASK, ShuAsk);
