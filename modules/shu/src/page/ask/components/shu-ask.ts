/**
 * The ask: its settings, the transcript, and the input line with the question, Send and Stop. The shared page drawer shows the
 * question's settings, which hold the session and the turns' authority, or the agent, which holds the model, the context it takes and its limits. The transcript scrolls above the input line.
 * The conversation and the page's turn are page-level machines, and the bar's
 * activity history renders the transcript from them into this element's transcript slot. This element doesn't hold either, so
 * the bar removes it when it closes and the conversation continues.
 */
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { pageConcern, SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { fieldLabel } from "../../../domains/aria.js";
import { controlState, labelledAs, liveStatus } from "../../components/accessible-attributes.js";
import { ARIA_PARTS } from "../../../domains/aria.js";
import { namesItsConversations, targetTypes } from "../derivations/ask-steps.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ActionSchema, CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { CONVERSATION_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { HOST_IS_SENT, TURN_READS } from "../../../domains/guide.js";
import { phraseTpl, saidTpl } from "../../components/phrase.js";
import { assumingLink, otherOutcome } from "../../derivations/assume-otherwise.js";
import { writeAssumedOtherwise } from "../../controllers/assume-otherwise-controller.js";
import { followLink } from "../../controllers/read-controller.js";
import { CONVERSATION_DOMAIN } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { TurnEnvelopeSchema, type TTurnEnvelope } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { ShuActivityHistory } from "../../components/shu-activity-history.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import * as z from "zod";
import type { TRefusedCall, TStepRequest } from "@haibun/core/lib/step-stream-context.js";
import { nothing, html, css, unsafeCSS, type TemplateResult } from "lit";
import { PERMISSION_CHANGE } from "../../../domains/schemas.js";
import { signerTpl, type TPermissionChange } from "../../components/shu-permission-change.js";
import { customElementsHtml, safeHTML } from "../../derivations/safe-html.js";
import { ariaFlag, SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { disclosure, iconToggle, shuBaseStyles, shuIconButtonStyles, SHU_ACCENT_CONTROL_CSS, SHU_METADATA_CSS } from "../../components/styles.js";
import { actsInReplyTo } from "../../domains/links.js";
import { FileDropController } from "../../controllers/file-drop-controller.js";
import { keepFileBy } from "../../controllers/file-keeping.js";
import { isImageFormat } from "@haibun/core/lib/domains/media-types.js";
import { DENOTES, individualRemedy, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { noteReadAgain, PageRefused, unheldRecordOf, type TPageRefusal } from "../../domains/refusal.js";
import { loadRefusalTpl, refusalTpl } from "../../components/load-renders.js";
import { pageRefusal, refusalOf } from "../../derivations/refusal.js";
import { deploymentAskToolLimit } from "../../controllers/hydration-controller.js";
import { chooseConversation, chosenConversation, findStep, getAvailableSteps } from "../../controllers/registry-controller.js";
import { instantNow } from "../../controllers/clock-controller.js";
import { OfferedSteps } from "../../controllers/pane-access-controller.js";
import { CREATES_A_RECORD } from "../../domains/entity.js";
import { stepControl } from "../../components/step-control.js";
import { catalog, getActionBarAskExtensionTags, getActionBarChatExtensionTags } from "../../controllers/catalog-controller.js";
import { type TComboboxOption, TDiscussion, TPassageQuote, TQuestionAgain } from "../../../domains/schemas.js";
import { ConversationModelSchema, ConversationProviderSchema, type TConversationModel, type TConversationProvider } from "@haibun/core/lib/conversation/domains/conversation.js";
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { RecordedCallSchema } from "../../derivations/step-products.js";
import { TRACE_RECORD } from "@haibun/core/lib/domains/protocol.js";
import { currentSubjectState } from "../../controllers/subject-controller.js";
import { SignalController } from "../../controllers/signal-controller.js";
import {
	contextLimit,
	nextQuestion,
	putBack,
	questionStates,
	startTurn,
	takenFrom,
	withoutRecord,
	allowForTurns,
	readTurnAllowance,
	turnAllowance,
	withdrawFromTurns,
	keepDecision,
	readTurnDecisions,
	turnDecisions,
	conversationTarget,
	givenNow,
	readTurnDelegations,
	targetHost,
	turnDelegations,
} from "../controllers/conversation-controller.js";
import { CARRIES_NOTHING, type TAddedFile, type TQuestionCarries } from "../domains/question-draft.js";
import {
	askCarries,
	askDraft,
	closeConversation,
	conversationState,
	dispatchConversationEvent,
	STOPPED_BY_THE_READER,
	transcript,
	followReportedTurns,
	gainedSince,
	sessionsRead,
	inFlight,
	listSessions,
	openConversation,
	turnEnded,
	type TAskedTurn,
	type TConversationState,
} from "../controllers/conversation-controller.js";
import { harvestChatViewLd } from "./context-harvest.js";
import { ALLOWED_SINCE_REFUSAL, ASK_AGAIN_LABEL, ASK_AGAIN_TITLE, allowOrDenyLabel, runOrAllowLabel, runRefusedLabel, SHU_ATTR, SHU_TAG } from "../../../domains/elements.js";
import { ViewDrawerController } from "../../controllers/view-drawer-controller.js";
import { defineElement } from "../../controllers/element-controller.js";
import { actionRef, recordRef, stepRef } from "../../components/shu-ref.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import { embeddedPageView } from "../../controllers/page-cell-controller.js";
import { embeddedViewLd } from "../../derivations/embedding.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { formatCount, formatInstant, readerZone } from "../../derivations/time-format.js";
import { lastCounted, tokensOf, type TRequestCalled } from "../derivations/turn-calls.js";
import { sessionLabel } from "../derivations/session-label.js";
import { providerOf, type TTargetHost } from "../derivations/target-provider.js";
import type { TListedSessions } from "../pipelines/sessions.js";
import "../../components/shu-combobox.js";
import { LinkCompletionController } from "../../controllers/link-completion-controller.js";
import { linkVocabulary, searchLinkTargets } from "../../controllers/read-controller.js";
import { joined } from "../../components/joined.js";
import { AUTHORITY_LABEL } from "./shu-chat-message.js";
import { emptyState, waitingTpl } from "../../components/empty-state.js";
import { linkCompletionTemplate } from "../../components/link-completion.js";
import "../../components/shu-field.js";
import { LoadController } from "../../controllers/load-controller.js";
import { TypeChangesController } from "../../controllers/type-changes-controller.js";
import { readOutcome, recordsOnSite } from "../../controllers/read-controller.js";
import { ASK_TOOL_LIMIT_MOST } from "../../../domains/hydration.js";
import { isEntered } from "../../domains/keys.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";

const TOOL_LIMIT_MIN = 0;
/** The fewest tokens a question may be limited to. */
const CONTEXT_LIMIT_MIN = 1;
/** The state of a provider whose discovery returned no answer, which the reason of the failure completes. */
export const DISCOVERY_NO_RESPONSE = "did not respond to discovery";
/** The notice shown where the catalog completed with no model to choose. */
export const NO_MODELS_SAID = "Actuality offers no model.";
/** The accessible name of a file's Remove control, which names the file it removes. */
export const removeFileLabel = (name: string): string => `Remove ${name}`;
/** What a drop on the ask does. */
export const DROP_ON_QUESTION = "add them to the question";
/** What the pane states of the file `name` above why actuality refused to keep it. */
export const fileNotAddedSaid = (name: string): string => `${name} wasn't added to the question.`;
/** The phrase that states a discussion is a branch of its turn, where the question replies to one. */
export const AS_BRANCH_OF_TURN = "as a branch of its turn";
/** The session selector's choice that leaves the conversation, so the next question starts a session. */
export const NEW_CONVERSATION: TComboboxOption = { value: "new", label: "new conversation" };

/** The read of the records of any declared type. */
const READS_A_TYPE = "graphQuery";

/** What the model catalog's read holds: each target the reader may choose, the conversation target type of each by its id (the
 *  type whose conversation carries a turn to it), and the providers whose models actuality didn't register, as their records state
 *  it, for each target type grouped by one. */
type TAskCatalog = { models: TConversationModel[]; targetTypeOf: ReadonlyMap<string, string>; providersWithout: { type: string; providers: TConversationProvider[] }[] };
/** The sessions of a deployment whose list the page hasn't read. */
const NO_SESSIONS: TListedSessions = { sessions: [] };
/** The catalog of a run without a conversation target type or a step that reads one. */
const EMPTY_CATALOG: TAskCatalog = { models: [], targetTypeOf: new Map(), providersWithout: [] };

/** The types of the conversation targets and of their provider records. A write of any of them reads the targets again. */
function modelTypes(): string[] {
	return targetTypes(catalog()).flatMap((targets) => {
		const provider = providerOf(catalog(), targets);
		return provider === undefined ? [targets] : [targets, provider.type];
	});
}
/** What the chat stores between visits: the model that receives a question, the most tokens of its window a question may use, and how many chained
 *  tool calls a turn may make.
 *  The page's route names the conversation, so the chat doesn't store it. */
const ChatSchema = z.object({
	/** The model the reader chose; unset until the reader or the catalog names one. */
	model: z.string().optional().describe("Model"),
	toolLimit: z.number().int().min(TOOL_LIMIT_MIN).max(ASK_TOOL_LIMIT_MOST).describe("Tool calls"),
	/** Unset where the model's window alone limits a question. */
	contextLimit: z.number().int().min(CONTEXT_LIMIT_MIN).optional().describe("Context limit (tokens)"),
	showControls: z.boolean(),
	showAgent: z.boolean(),
});

/** What an empty transcript states, and the label of its control that shows the earlier conversations. */
export const NO_QUESTION_YET = "This conversation doesn't hold a question yet.";
const SHOW_EARLIER_CONVERSATIONS = "Choose an earlier conversation";

/** The labels of the chat's controls, each its field's description: a question's session, the model, and the tool calls. */
const SESSION_LABEL = fieldLabel(TurnEnvelopeSchema.shape.session);
const MODEL_LABEL = fieldLabel(ChatSchema.shape.model);
const TOOL_CALLS_LABEL = fieldLabel(ChatSchema.shape.toolLimit);
const CONTEXT_LIMIT_LABEL = fieldLabel(ChatSchema.shape.contextLimit);
/** What the agent states of its context before it responded in the conversation. */
export const NO_REQUEST_YET = "It hasn't responded in this conversation yet, so its use isn't known.";
/** Size a text input to the lines it holds. */
function fitToText(input: HTMLTextAreaElement): void {
	input.style.height = "auto";
	input.style.height = `${input.scrollHeight}px`;
}

/** Changes what the question being written carries. */
const carry = (change: Partial<TQuestionCarries>): void => askCarries.set({ ...askCarries.get(), ...change });

/** Releases the page's own copies of the images among `files`, which no view shows. */
function releaseImages(files: readonly TAddedFile[]): void {
	for (const { shown } of files) if (shown) URL.revokeObjectURL(shown);
}

/** The key of a refused call: its turn's question, its step and its arguments, so two calls of one step with other arguments, or of
 *  another turn, run apart. The step leads the key, so a reader locates a call's control by its step. */
const runKey = (askId: string, { step, args }: TRefusedCall): string => `${step} ${askId} ${JSON.stringify(args)}`;

/** How a call the reader ran ended: as the record of its step, as proved under the assertion set of its branch, which records no step,
 *  or as refused. */
type TRan = { running: true } | { record: TIndividualAddress } | { assuming: TIndividualAddress } | { refusal: TPageRefusal };

/** Whether a reader may run a refused call: one the reader hasn't run, or one refused again, which its remedy may since have settled. */
const mayRun = (ran: TRan | undefined): boolean => ran === undefined || "refusal" in ran;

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
		.input-line shu-refusal { flex-basis: 100%; }
		.link-completion { flex-basis: 100%; list-style: none; margin: 0; padding: 0; border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); }
		.link-completion li { padding: var(--shu-space-1) var(--shu-space-3); cursor: pointer; }
		.link-completion li[aria-selected="true"], .link-completion li:hover { background: var(--shu-bg-hover); }
		.link-completion .secondary, .link-unread { font-size: var(--shu-font-sm); color: var(--shu-fg-faded); }
		.link-unread { flex-basis: 100%; }
		.ask-files, .turn-authority { flex: 0 0 auto; padding: 0 var(--shu-space-4); margin: 0; ${unsafeCSS(SHU_METADATA_CSS)} }
		.ask-files > .shu-disclosure > summary { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
		.ask-files img { max-height: 4rem; }
		:host([data-drop]) { outline: var(--shu-border-w) dashed var(--shu-accent); outline-offset: calc(-1 * var(--shu-border-w)); }
		.turn-authority { list-style: none; max-height: 60%; overflow-y: auto; }
		.turn-authority > li, .turn-authority shu-permission-change { display: flex; flex-direction: column; align-items: flex-start; gap: var(--shu-space-2); }
		.turn-authority > li { padding: var(--shu-space-2) 0; }
		.turn-authority > li + li { border-top: var(--shu-border-w) solid var(--shu-border); }
		.turn-authority p, .turn-authority shu-permission ul, .authority p { margin: 0; }
		.forking, .turn-given { ${unsafeCSS(SHU_METADATA_CSS)} }
		.turn-given { flex-basis: 100%; margin: 0; }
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
	static domainSelector = SHU_TAG.ASK;
	/** A new visit restores the chosen model and its limits. */
	static persistFields = ["model", "toolLimit", "contextLimit"] as const;

	readonly #settings = new ViewDrawerController(this, {
		concern: pageConcern("question-settings"),
		title: "Question settings",
		shown: () => this.showControls,
		setShown: (showControls) => this.setState({ showControls }),
		content: () => this.settingsTemplate(this.#conversation.state),
	});

	/** The agent questions go to, in the shared drawer. */
	readonly #agent = new ViewDrawerController(this, {
		concern: pageConcern("agent-settings"),
		title: SHU_SYMBOLS.agent.title,
		symbol: SHU_SYMBOLS.agent,
		shown: () => this.state.showAgent,
		setShown: (showAgent) => this.setState({ showAgent }),
		content: () => this.agentTemplate(this.#conversation.state),
	});
	/** The targets the reader may choose, of each conversation target type. A question asked while it reads waits on that read
	 *  rather than making another, and a read that fails is left for the next question to make again. */
	readonly #catalog = new LoadController<TAskCatalog>(
		this,
		() => readOutcome(() => this.readCatalog()),
		(outcome) => (outcome.ok ? this.#settleModel() : reportToRun("error", "shu-ask", `the model catalog was not read: ${outcome.refusal.error}`)),
	);
	/** Actuality's models are the records of its model type, which discovery and a new profile write, and discovery records each provider it
	 *  queried, so the models are read again as actuality records either. */
	readonly #modelChanges = new TypeChangesController(
		this,
		() => new Set(modelTypes()),
		() => {
			this.#catalog.reread();
			this.#host.reread();
		},
	);
	/** The host the next question is sent to, read again as the reader chooses another model and as discovery records the providers. */
	readonly #host = new LoadController<TTargetHost | undefined>(
		this,
		() => readOutcome(async () => this.#hostOf(conversationTarget.get())),
		(outcome) => {
			if (!outcome.ok) reportToRun("error", "shu-ask", `the host of the model was not read: ${outcome.refusal.error}`);
		},
	);
	/** The sessions actuality lists, as data: what each is called is derived where it renders, so what a session gained goes as soon as this
	 *  page reads it. A failed read leaves the selector as it was, under why it failed: which sessions exist is beside the conversation,
	 *  which continues whether or not the list came back. */
	readonly #sessions = new LoadController<TListedSessions>(
		this,
		(signal) => readOutcome(() => listSessions(signal)),
		(outcome) => {
			if (!outcome.ok) reportToRun("error", "shu-ask", `the session list was not read: ${outcome.refusal.error}`);
		},
	);
	/** Why the reader's last question was not sent. It shows beside the input until the turn or the conversation moves,
	 *  so a refusal is never shown for a question the reader did not submit. */
	#refusal: TPageRefusal | undefined = undefined;
	/** The records of the site's store a typed link in the question can name. */
	readonly #links = new LinkCompletionController(this, searchLinkTargets, linkVocabulary);
	/** Whether the disclosure of the added files is open. */
	#filesOpen = false;
	/** Each refused call the reader ran, by its turn, its step and its arguments: running, or how it ended. A call is marked running
	 *  before its request is sent, so a second press doesn't run it twice. */
	#ran = new Map<string, TRan>();
	/** Whether the discussion's assertion set is being written, and the refusal of its last write. */
	#assumeWriting = false;
	#assumeRefused: TPageRefusal | null = null;
	#conversation = new SignalController(
		this,
		conversationState,
		(conversation, before) => this.onConversationMove(conversation, before),
		(conversation) => [
			conversation.status,
			conversation.session,
			conversation.asked?.status,
			conversation.asked?.refused.length,
			conversation.asked?.requested,
			conversation.asked?.calls,
		],
	);

	/** The input's placeholder, which names the embedded page's view where the page embeds one. */
	private inputPlaceholder(): string {
		const view = embeddedPageView.get();
		return `Ask about ${view === null ? "this" : view.name}...`;
	}

	readonly #offered = new OfferedSteps(this, () => this.pane);

	constructor() {
		// A deployment sets the tool limit an ask starts with, and a limit the reader chose is remembered over it.
		super(ChatSchema, { toolLimit: deploymentAskToolLimit(), showControls: false, showAgent: false });
	}

	protected override onConnected(): void {
		void this.#catalog.run();
		void this.#host.run();
		void this.#sessions.run();
		// What each question may use is stated to the views that preview one.
		contextLimit.set(this.state.contextLimit ?? null);
		// A turn that any page sends changes what a session holds, so the list is read again on actuality's reports rather
		// than on this page's own turns alone.
		this.autoTeardown(followReportedTurns(() => this.#sessions.reread()));
		// What this page has read of a session sets what the list shows each gained, so opening one states the list again.
		this.watchSignal(sessionsRead);
		this.watchSignal(turnAllowance);
		this.watchSignal(turnDecisions);
		this.watchSignal(turnDelegations);
		this.watchSignal(conversationTarget, () => void this.#host.refresh());
		readTurnDelegations().catch((err: unknown) => reportToRun("error", "shu-ask", `the delegations of this page's turns were not read: ${errorDetail(err)}`));
		readTurnDecisions().catch((err: unknown) => reportToRun("error", "shu-ask", `the decisions on this page's turns were not read: ${errorDetail(err)}`));
		this.watchSignal(askCarries);
		this.watchSignal(embeddedPageView);
		readTurnAllowance().catch((err: unknown) => reportToRun("error", "shu-ask", `what this page allows its turns was not read: ${errorDetail(err)}`));
	}

	/** What the instance listed of its sessions. */
	get #listed(): TListedSessions {
		return this.#sessions.page ?? NO_SESSIONS;
	}

	/** What the selector offers: a new conversation, then each session actuality lists. */
	private sessionOptions(): TComboboxOption[] {
		return [
			NEW_CONVERSATION,
			...this.#listed.sessions.map((session) => ({ value: session.session, label: sessionLabel(session, gainedSince(session.session, session.turns), new Date(), readerZone()) })),
		];
	}

	/** Any move clears the refusal. The page's turn that ends while the pane is mounted lists its session. */
	private onConversationMove(conversation: TConversationState, before: TConversationState | undefined): void {
		this.#refusal = undefined;
		// Actuality writes the turn, so the session list changes.
		if (turnEnded(before?.asked?.status, conversation.asked?.status)) void this.#sessions.refresh();
	}

	private onSessionChange = (e: CustomEvent<{ value: string }>): void => {
		const { value } = e.detail;
		if (value === NEW_CONVERSATION.value) closeConversation();
		else void openConversation(value, "activate");
	};

	/** The targets the catalog read, empty before it completes. */
	get #models(): TConversationModel[] {
		const catalog = this.#catalog.page;
		return catalog === undefined ? [] : catalog.models;
	}

	/** Every target actuality offers, of each conversation target type, with the type of each and the providers whose models actuality didn't register. */
	private async readCatalog(): Promise<TAskCatalog> {
		const callable = await getAvailableSteps();
		const types = targetTypes(catalog());
		if (types.length === 0 || !callable.some((step) => step === findStep(READS_A_TYPE))) return EMPTY_CATALOG;
		const targets = await Promise.all(types.map(async (type) => ({ type, models: await recordsOnSite(type, ConversationModelSchema) })));
		return {
			models: targets.flatMap(({ models }) => models),
			targetTypeOf: new Map(targets.flatMap(({ type, models }) => models.map((model) => [model.id, type] as const))),
			providersWithout: (await Promise.all(types.map((type) => this.readProvidersWithout(type)))).flatMap((without) => (without === undefined ? [] : [without])),
		};
	}

	/** The providers whose models actuality didn't register, read from the records of the type its models are grouped under. */
	private async readProvidersWithout(models: string): Promise<{ type: string; providers: TConversationProvider[] } | undefined> {
		const type = providerOf(catalog(), models)?.type;
		return type ? { type, providers: (await recordsOnSite(type, ConversationProviderSchema)).filter(({ models }) => models === 0) } : undefined;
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
	 *  turn's token budget on reasoning and return without text. Without a catalog, the stored choice stands. The question goes to the settled
	 *  model through the conversation of its type. */
	#settleModel(): void {
		const models = this.#models;
		if (models.length > 0 && !models.some((m) => m.id === this.state.model))
			this.setState({ model: (models.find((m) => m.standing) ?? models.find((m) => m.capabilities?.thinking === false) ?? itemAt(models, 0)).id });
		const { model } = this.state;
		const type = model === undefined ? undefined : (this.#catalog.page?.targetTypeOf.get(model) ?? chosenConversation()?.targetType);
		if (model !== undefined && type !== undefined) chooseConversation({ persistedAs: type, id: model });
	}

	/** The model a question is sent to: the settled choice. */
	private offeredModel(): string {
		this.#settleModel();
		const { model } = this.state;
		if (model === undefined) throw new Error("the question can't be sent because no model is chosen and actuality's model catalog is empty. Register a model with actuality.");
		return model;
	}

	/** Files dropped on the ask are added to the question, as files the reader chooses are. */
	protected readonly fileDrop = new FileDropController(this, {
		accepts: () => chosenConversation()?.steps.file !== undefined,
		take: (files) => this.#addFiles(files),
		target: DROP_ON_QUESTION,
	});

	// U-DECISION: up front the ask keeps the draft, Send or Stop, the attach icon, the context line its extensions render, a refused
	// call's one line and a fork's one line; the session and the turns' authority are question settings, and the model and its limits are
	// the agent's, which the agent's symbol opens in the input line and on each response.
	render(): TemplateResult {
		const conversation = this.#conversation.state;
		const running = inFlight(conversation.asked?.status);
		this.#statesBusy();
		const refusal = this.#refusal;
		// The input line's own extensions, and the ask pane's: this pane owns the line in its mode, so it renders both.
		const uiExtensionTags = [...getActionBarChatExtensionTags(), ...getActionBarAskExtensionTags()];
		return html`
			<div class="transcript">${this.noQuestionTemplate()}<slot></slot></div>
			${this.refusedCallsTemplate(conversation.asked)}
			${this.filesTemplate()}
			${this.#notAdded.map(({ name, refusal }) => html`<div class="ask-files">${fileNotAddedSaid(name)} ${refusalTpl(refusal)}</div>`)}
			<div class="input-line">
				<slot name="mode-toggle"></slot>
				${this.#settings.inPane || !this.columnActive ? nothing : iconToggle(this.#settings.settingsToggle)}
				${this.columnActive ? iconToggle(this.#agent.settingsToggle) : nothing}
				${this.discussingTemplate()}
				<textarea class="chat-input" placeholder=${this.inputPlaceholder()} data-concern=${SHU_CONCERNS["chat-input"]} rows="1" autofocus @input=${this.onChatInput} @keydown=${this.onChatKeydown}></textarea>
				${linkCompletionTemplate(this.#links)}
				${this.attachTemplate()}
				${safeHTML(customElementsHtml(uiExtensionTags))}
				<button type="button" class="send-btn" data-concern=${SHU_CONCERNS["chat-submit"]} style=${running ? "display:none" : ""} @click=${this.submitChat}>Send</button>
				<button type="button" class="stop-btn" style=${running ? "" : "display:none"} @click=${this.onStop}>Stop</button>
				${refusal === undefined ? nothing : refusalTpl(refusal)}
				${running ? nothing : this.givenTemplate()}
			</div>
		`;
	}

	/** What sending the question gives its turn, for how long, and the host that is sent what the turn reads, stated before the question is sent. */
	private givenTemplate(): TemplateResult | typeof nothing {
		const host = this.#host.page;
		if (host === undefined) return nothing;
		const { turn } = this.#listed;
		const given = turn === undefined ? undefined : givenNow({ readLevel: appAccessLevel(), receives: host.receives }, turn.actions);
		const sent = html`${recordRef(host.record, host.said)} ${HOST_IS_SENT}.`;
		if (turn === undefined || given === undefined) return html`<p class="turn-given" data-concern=${SHU_CONCERNS["turn-given"]}>${sent}</p>`;
		const uses = given.uses.map((action) => actionRef(ActionSchema.parse(action)));
		const reads = [saidTpl(TURN_READS[given.reads]), ...(given.conversation ? [phraseTpl("turnConversation")] : [])];
		const minutes = formatCount(Math.ceil(turn.lifetimeMs / 60_000), readerZone().locale);
		return html`<p class="turn-given" data-concern=${SHU_CONCERNS["turn-given"]}>${phraseTpl("turnPermission")} to use ${joined(uses)} and to read ${joined(reads, " and ")}, for at most ${minutes} minutes. ${sent}</p>`;
	}

	/** The host `target` is sent its questions by, undefined where the page hasn't chosen a target. */
	async #hostOf(target: TIndividualAddress | null): Promise<TTargetHost | undefined> {
		// The type of the target is declared in the catalog, which the page reads with the steps.
		await getAvailableSteps();
		return target === null ? undefined : await targetHost(target);
	}

	/** What the transcript states while it doesn't hold a question: that its turns are being read, else the step a question is sent through and,
	 *  where the instance holds earlier conversations, the control that shows them. */
	private noQuestionTemplate(): TemplateResult | typeof nothing {
		const conversation = this.#conversation.state;
		const chosen = chosenConversation();
		if (chosen === undefined || transcript(conversation, undefined, appAccessLevel()).length > 0) return nothing;
		if (conversation.status === "opening") return waitingTpl(html`Reading the conversation's turns…`);
		const { method } = chosen.steps.ask;
		const earlier =
			this.#listed.sessions.length === 0 || this.#settings.inPane ? nothing : html` <button type="button" @click=${this.#settings.toggle}>${SHOW_EARLIER_CONVERSATIONS}</button>`;
		return emptyState({ message: NO_QUESTION_YET, next: html`The line below sends one through ${stepRef(method)}.${earlier}`, concern: pageConcern("chat-empty") });
	}

	/** The line beside the draft that names the records a badge's Discuss control added to the next question, with the control that
	 *  removes them. A discussion of a badge whose state rests on an assertion offers "Assume otherwise", which writes the assertion set
	 *  that states the assertion's other outcome; the line then names the set, which the branch's steps run under. */
	private discussingTemplate(): TemplateResult | typeof nothing {
		const discussing = askCarries.get().branch;
		if (discussing === null) return nothing;
		const { assertion, assuming, inReplyTo } = discussing;
		const records = discussing.patterns.flatMap((pattern) => (pattern.kind === DENOTES.individual ? [recordRef({ persistedAs: pattern.persistedAs, id: pattern.id })] : []));
		const other = assertion === undefined || assuming !== undefined ? undefined : otherOutcome(assertion.outcome);
		const assumes = other === undefined ? undefined : this.#offered.named(CREATES_A_RECORD);
		const writing = this.#assumeWriting;
		const refused = this.#assumeRefused;
		return html`<span class="forking" data-concern=${SHU_CONCERNS["chat-discussing"]}
			>Discussing ${joined(records)}${inReplyTo === undefined ? "" : `, ${AS_BRANCH_OF_TURN}`}${
				assuming === undefined
					? ""
					: html`, <span data-concern=${SHU_CONCERNS["chat-assuming"]} ${liveStatus(`The steps of this branch run assuming ${assuming.persistedAs} ${assuming.id}`)}>assuming ${recordRef(assuming)}</span>`
			}.
			${
				other === undefined || assumes === undefined
					? nothing
					: html`<button
						type="button" data-concern=${SHU_CONCERNS["chat-assume-otherwise"]}
						${stepControl(assumes, { title: `Records the hypothesis that the assertion's outcome is ${other}. The steps of this branch then run under that hypothesis.` }, () => void this.onAssumeOtherwise())}
						?disabled=${writing} ${controlState(ARIA_PARTS.busy, writing)}
					>Assume otherwise</button>`
			}
			<button type="button" @click=${this.onCancelBranch}>Cancel</button>
			${refused === null ? nothing : refusalTpl(refused, { target: SHU_CONCERNS["chat-assume-refusal"] })}</span
		>`;
	}

	/** Writes the assertion set that states the other outcome of the assertion the discussed badge's state rests on, and adds the set to
	 *  the discussion, or shows the refusal of its write. A discussion the reader cancelled or replaced during the write doesn't take it. */
	private onAssumeOtherwise = async (): Promise<void> => {
		const discussing = askCarries.get().branch;
		if (discussing === null || discussing.assertion === undefined || this.#assumeWriting) return;
		this.#assumeWriting = true;
		this.#assumeRefused = null;
		this.requestUpdate();
		const written = await writeAssumedOtherwise(discussing.assertion);
		this.#assumeWriting = false;
		this.requestUpdate();
		if (askCarries.get().branch !== discussing) return;
		if (written.ok) carry({ branch: { ...discussing, assuming: written.value } });
		else this.#assumeRefused = noteReadAgain(written.refusal, () => void this.onAssumeOtherwise());
	};

	// U-DECISION: the native file input is hidden behind an attach icon after the draft, which opens it; the input keeps its page target,
	// so a feature sets its files as a reader choosing them does.
	/** The attach icon and the file input it opens, where the conversation holds the step that keeps a question's file. */
	private attachTemplate(): TemplateResult | typeof nothing {
		if (chosenConversation()?.steps.file === undefined) return nothing;
		return html`${iconToggle({ concern: pageConcern("ask-attach"), symbol: SHU_SYMBOLS.attach, press: this.onAttach })}<input
				type="file" multiple hidden data-concern=${SHU_CONCERNS["ask-file"]} @change=${this.onFilesChosen} />`;
	}

	/** Opens the file input, as the attach icon's press. */
	private readonly onAttach = (): void => this.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]')?.click();

	// U-DECISION: the files a question carries are one line, their count and names, and each file with its Remove is behind that
	// line's disclosure.
	/** The files added to the question being written: one line with their count and names, each file with Remove behind it. */
	private filesTemplate(): TemplateResult | typeof nothing {
		const { files } = askCarries.get();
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
	// and the control that shows this key behind its disclosure; the key is linked as its record (`signerTpl`).
	/** Each step the last turn requested, and each call it was refused, as one line, with the control that changes what later turns are allowed.
	 *  A request the reader answered isn't listed again, since the response states the decision. */
	private refusedCallsTemplate(asked: TAskedTurn | null): TemplateResult | typeof nothing {
		if (asked === null) return nothing;
		const decisions = turnDecisions.get().filter((decision) => decision.turn === asked.askId);
		const allowed = turnAllowance.get();
		const requested = asked.requested.filter(
			(request) =>
				!(decisions.some((decision) => decision.request?.step === request.step) && (request.denied === true || request.actions.every((action) => allowed.includes(action)))),
		);
		if (asked.refused.length === 0 && requested.length === 0) return nothing;
		const ended = !inFlight(asked.status);
		return html`<ul class="turn-authority">
			${requested.map(
				(request) => html`<li data-concern=${SHU_CONCERNS["turn-request"]}>
				<p>The turn requested ${stepRef(request.step)}, which requires ${joined(request.actions.map((action) => actionRef(action)))}, because ${request.reason}.</p>
				<shu-permission-change .label=${allowOrDenyLabel(request.step)} .concern=${pageConcern("turn-review")} .actions=${request.actions} .allowance=${turnAllowance.get()} .delegated=${asked.delegated} .ended=${ended} .deniable=${true} .denied=${request.denied === true}
					@permission-change=${(e: CustomEvent<TPermissionChange>) => this.onPermissionChange(e.detail, asked.askId, request)}></shu-permission-change>
			</li>`,
			)}
			${asked.refused.map((call) => {
				const { step, action, args } = call;
				const key = asked.askId === null ? undefined : runKey(asked.askId, call);
				const ran = key === undefined ? undefined : this.#ran.get(key);
				const runs = ended && key !== undefined && mayRun(ran) ? this.#offered.named(step) : undefined;
				const run = html`<p>${Object.keys(args).length === 0 ? "No inputs." : html`Inputs: <code>${JSON.stringify(args)}</code>`}</p>
					${runs === undefined || key === undefined ? nothing : html`<p>Run it yourself now. Its result goes with your next question.</p><button type="button" data-concern=${SHU_CONCERNS["turn-run"]} value=${key} ${stepControl(runs, { title: runRefusedLabel(step), name: runRefusedLabel(step) }, () => void this.#run(key))}>Run ${step} once</button>`}
					${this.ranTemplate(ran)}`;
				return html`<li>
					<p>${stepRef(step)} was refused because the turn didn't have ${actionRef(action)}.${allowed.includes(action) ? html` ${ALLOWED_SINCE_REFUSAL} ${this.askAgainTemplate(asked)}` : nothing}</p>
					<shu-permission-change .label=${runOrAllowLabel(step, action, allowed.includes(action))} .concern=${pageConcern("turn-review")} .actions=${[action]} .allowance=${allowed} .listed=${decisions.some((decision) => decision.actions.includes(action))} .ended=${ended} .lead=${run}
						@permission-change=${(e: CustomEvent<TPermissionChange>) => this.onPermissionChange(e.detail, asked.askId)}></shu-permission-change>
				</li>`;
			})}
		</ul>`;
	}

	/** The control that sends the question of the ended turn `asked` again, to the model the next question goes to, where the session holds the turn. */
	private askAgainTemplate(asked: TAskedTurn): TemplateResult | typeof nothing {
		const conversation = chosenConversation();
		const { askId, session } = asked;
		if (inFlight(asked.status) || askId === null || session === null || conversation === undefined) return nothing;
		const press = (): void => {
			const target = this.offeredModel();
			void this.askAgain({ session, question: askId, targetType: this.#catalog.page?.targetTypeOf.get(target) ?? conversation.targetType, target });
		};
		return html`<button type="button" data-concern=${SHU_CONCERNS["turn-ask-again"]} ${stepControl(this.#offered.offer(conversation.steps.ask), { title: ASK_AGAIN_TITLE }, press)}>${ASK_AGAIN_LABEL}</button>`;
	}

	/** How a call the reader ran ended: the record of its step, which the next question carries; that it was proved under the assertion
	 *  set of its branch; or its refusal. */
	private ranTemplate(ran: TRan | undefined): TemplateResult | typeof nothing {
		if (ran === undefined || "running" in ran) return nothing;
		if ("record" in ran) return html`<span data-concern=${SHU_CONCERNS["turn-ran"]}>Ran as ${recordRef(ran.record)}. The next question includes this record.</span>`;
		if ("assuming" in ran)
			return html`<span data-concern=${SHU_CONCERNS["turn-proved-assuming"]}>Proved under the assumption ${recordRef(ran.assuming)}. No step was recorded.</span>`;
		return html`<p>You ran it. It was refused:</p>${refusalTpl(ran.refusal, { target: SHU_CONCERNS["turn-run-refusal"] })}`;
	}

	/**
	 * What the next turns may do, in the question settings under Authority: what the reader allowed, each with the control that withdraws it. Each turn's
	 * message states what that turn was delegated and refused.
	 */
	private authorityTemplate(): TemplateResult {
		const allowed = turnAllowance.get();
		return html`<shu-field label=${AUTHORITY_LABEL}>
			<div class="authority">
				${
					allowed.length > 0
						? html`<p>These turns are also allowed:</p>
							<ul>
								${allowed.map(
									(action) => html`<li>${actionRef(action)}
										<shu-permission-change .label=${"What it allows"} .actions=${[action]} .allowance=${allowed} .listed=${true}
											@permission-change=${(e: CustomEvent<TPermissionChange>) => this.onPermissionChange(e.detail, this.#conversation.state.turns.at(-1)?.askId ?? null)}></shu-permission-change></li>`,
								)}
							</ul>`
						: html`<p>These turns can use the actions that ${signerTpl()} delegates to them.</p>`
				}
				${this.conversationDelegationsTemplate()}
			</div>
		</shu-field>`;
	}

	/** Each delegation that lets the turns of a conversation read it and hasn't expired, by the conversation's name. Its record states its terms, and offers the step that revokes it. */
	private conversationDelegationsTemplate(): TemplateResult | typeof nothing {
		const now = instantNow();
		const given = new Map(
			turnDelegations
				.get()
				.flatMap(({ conversation, capability, expires }) => (conversation === undefined || expires <= now ? [] : [[capability, { conversation, expires }] as const])),
		);
		if (given.size === 0) return nothing;
		const nameOf = (id: string): string => this.#listed.sessions.find(({ session }) => session === id)?.label ?? id;
		return html`<p>${phraseTpl("delegation", "Delegations")} that let a conversation's turns read it:</p>
			<ul>
				${[...given].map(
					([id, { conversation, expires }]) =>
						html`<li data-concern=${SHU_CONCERNS["conversation-delegation"]}>${recordRef({ persistedAs: CAPABILITY_LABEL, id }, nameOf(conversation))}, until ${formatInstant(expires, new Date(now), readerZone())}</li>`,
				)}
			</ul>`;
	}

	/** Apply a change of what later turns are allowed, and keep the decision on `turn`, whose response states it with its evidence.
	 *  Allowing doesn't run the refused turn again; the reader runs its call, or asks again. */
	private onPermissionChange(change: TPermissionChange, turn: string | null, request?: TStepRequest): void {
		void this.showingRefusal(async () => {
			if (change.change === PERMISSION_CHANGE.deny) {
				if (request === undefined) return;
				dispatchConversationEvent({ type: "deny-request", request });
			} else await (change.change === PERMISSION_CHANGE.allow ? allowForTurns : withdrawFromTurns)(change.action);
			if (turn === null) return;
			const actions = change.change === PERMISSION_CHANGE.deny ? (request?.actions ?? []) : [change.action];
			const stated = request === undefined ? {} : { request: { step: request.step, reason: request.reason } };
			await keepDecision({ turn, change: change.change, actions, ...stated, decidedAtTime: instantNow() });
		});
	}

	/** Run a call the turn was refused, with the arguments of the model's call, under the page's own key, as a reply to the turn's
	 *  question, so the step's record replies to that question. The next question names the step's record, so the model reads what
	 *  the step did. A turn of a branch that runs under an assertion set proves the call under the set, through the `assuming` combinator,
	 *  which reads and records no step. Where the call is refused, the page shows its refusal beside the call. */
	async #run(key: string): Promise<void> {
		const asked = this.#conversation.state.asked;
		if (!asked || asked.askId === null || !mayRun(this.#ran.get(key))) return;
		const { askId, session, assuming } = asked;
		const call = asked.refused.find((refused) => runKey(askId, refused) === key);
		if (call === undefined) return;
		this.#ran.set(key, { running: true });
		this.requestUpdate();
		const ran = assuming === null ? await this.ranRecorded(call, askId, session) : await this.ranAssuming(call, assuming);
		if ("refusal" in ran) noteReadAgain(ran.refusal, () => void this.#run(key));
		this.#ran.set(key, ran);
		this.requestUpdate();
	}

	/** Runs the refused call `call` as a reply to the question `askId`, and carries its step's record to the session's next question. */
	private async ranRecorded(call: TRefusedCall, askId: string, session: string | null): Promise<TRan> {
		const ran = await followLink(actsInReplyTo(call.step, call.args, askId), "ask: run a refused call with the page's key", RecordedCallSchema);
		if (!ran.ok) return { refusal: ran.refusal };
		const record = ran.value[TRACE_RECORD];
		carry({ runs: [...askCarries.get().runs, { session, pattern: anIndividual(record.persistedAs, record.id) }] });
		return { record };
	}

	/** Proves the refused call `call` under the assertion set `assuming`. */
	private async ranAssuming(call: TRefusedCall, assuming: TIndividualAddress): Promise<TRan> {
		const proved = await followLink(assumingLink(assuming, call.step, call.args), "ask: prove a refused call under the assertion set of its branch", z.unknown());
		return proved.ok ? { assuming } : { refusal: proved.refusal };
	}
	/** Shows the refusal `err` states beside the input, in place of an earlier one. */
	#refuse(err: unknown): void {
		this.#refusal = refusalOf(err);
		this.requestUpdate();
	}

	/** The questions being sent, each from the press that sends it until its turn ends. */
	#sending = 0;

	/** The pane is busy from the press that sends a question, which is before its turn starts, until the turn ends. */
	#statesBusy(): void {
		ariaFlag(this, SHU_ATTR.ARIA_BUSY, this.#sending > 0 || inFlight(this.#conversation.state.asked?.status));
	}

	private async whileSending(sending: () => Promise<void>): Promise<void> {
		this.#sending += 1;
		this.#statesBusy();
		try {
			await sending();
		} finally {
			this.#sending -= 1;
			this.#statesBusy();
		}
	}

	/** Do what the reader asked for here, and show why it failed where a question's refusal is shown. */
	private async showingRefusal(doing: () => Promise<unknown>): Promise<void> {
		try {
			await doing();
		} catch (err) {
			this.#refuse(err);
		}
	}

	/** What the reader states about the conversation: the session the questions join, and what its turns may do. */
	private settingsTemplate(conversation: TConversationState): TemplateResult {
		return html`
			${loadRefusalTpl(this.#sessions)}
			<shu-field label=${SESSION_LABEL}>
				<shu-combobox class="session-select" concern=${SHU_CONCERNS["session-select"]} label=${SESSION_LABEL} placeholder="session..." .options=${this.sessionOptions()} .value=${conversation.session === null ? NEW_CONVERSATION.value : conversation.session} @combo-change=${this.onSessionChange}></shu-combobox>
			</shu-field>
			${this.authorityTemplate()}
		`;
	}

	/** The agent: which model questions go to, what the shown agent can do and how much of its window its last request took, and the limits
	 *  the reader sets for the next questions. */
	private agentTemplate(conversation: TConversationState): TemplateResult {
		return html`
			${loadRefusalTpl(this.#catalog)}
			${
				this.#models.length > 0
					? html`<shu-field label=${MODEL_LABEL}><shu-combobox class="model-select" concern=${SHU_CONCERNS["model-select"]} label=${MODEL_LABEL} placeholder="model..." .options=${this.#models.map((m) => ({ value: m.id, label: m.displayName || m.id }))} .value=${this.offeredModel()} @combo-change=${this.onModelChange}></shu-combobox></shu-field>`
					: this.#catalog.completed
						? html`<span data-concern=${SHU_CONCERNS["no-models"]}>${NO_MODELS_SAID}</span>`
						: nothing
			}
			${this.providersWithoutTemplate()}
			${this.shownAgentTemplate(conversation)}
			<shu-field label=${CONTEXT_LIMIT_LABEL} title="The most tokens of the model's window that a question, with its conversation, its records and what the page shows, and its response use together. Empty, a question may fill the model's window.">
				<input class="context-limit" type="number" ${labelledAs(CONTEXT_LIMIT_LABEL)} min=${CONTEXT_LIMIT_MIN} step="1" placeholder="the model's window" .value=${this.state.contextLimit === undefined ? "" : String(this.state.contextLimit)} data-concern=${SHU_CONCERNS["context-limit"]} @change=${this.onContextLimitChange}>
			</shu-field>
			<shu-field label=${TOOL_CALLS_LABEL} title="The most rounds of tool calls a turn makes. A round is one reply from the model with the calls it requests. A turn that uses every round without a response fails. With 0, the model is offered no tools.">
				<input class="tool-limit" type="number" ${labelledAs(TOOL_CALLS_LABEL)} min=${TOOL_LIMIT_MIN} max=${ASK_TOOL_LIMIT_MOST} step="1" .value=${String(this.state.toolLimit)} data-concern=${SHU_CONCERNS["tool-limit"]} @change=${this.onToolLimitChange}>
			</shu-field>
		`;
	}

	/** The agent the drawer shows, linked to its record: what it can do, the tokens its window holds, and what its last request in the
	 *  conversation took of the most it may use. */
	private shownAgentTemplate(conversation: TConversationState): TemplateResult | typeof nothing {
		const id = this.state.model;
		if (id === undefined) return nothing;
		const model = this.#models.find((offered) => offered.id === id);
		const last = lastCounted(conversation, id);
		const persistedAs = this.#catalog.page?.targetTypeOf.get(id) ?? last?.performer.persistedAs;
		const { locale } = readerZone();
		const holds = model?.contextSize === undefined ? [] : [`a window of ${formatCount(model.contextSize, locale)} tokens`];
		const does = [...(model?.capabilities?.tools ? ["calls steps"] : []), ...(model?.capabilities?.thinking ? ["reasons before it responds"] : [])];
		const stated = [...does, ...holds].join(", ");
		return html`<div class="agent-shown" data-concern=${SHU_CONCERNS["agent-shown"]}>
				${persistedAs === undefined ? id : recordRef({ persistedAs, id })}${stated === "" ? "" : `: ${stated}`}.
			</div>
			${this.contextUsedTemplate(last)}`;
	}

	/** What the agent's last request took of the most it may use, as a meter with its words, and the tokens of its response. */
	private contextUsedTemplate(last: TRequestCalled | undefined): TemplateResult {
		const promptTokens = last?.request.promptTokens;
		if (last === undefined || promptTokens === undefined) return html`<div data-concern=${SHU_CONCERNS["agent-context"]}>${NO_REQUEST_YET}</div>`;
		const { contextSize, responseTokens } = last.request;
		const { locale } = readerZone();
		const said = `Its last request took ${tokensOf(promptTokens, contextSize, locale)}${responseTokens === undefined ? "" : `, and its response ${formatCount(responseTokens, locale)}`}`;
		return html`<div data-concern=${SHU_CONCERNS["agent-context"]}>
			${contextSize === undefined ? "" : html`<meter min="0" max=${contextSize} .value=${promptTokens} ${labelledAs(said)}></meter> `}${said} (${recordRef(last.record, "request")}).
		</div>`;
	}

	private onModelChange = (e: CustomEvent<{ value: string }>): void => {
		const model = e.detail.value;
		if (model === this.state.model) return this.requestUpdate();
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
	/** Limits the tokens a question may use to the reader's entry, or leaves the model's window as the limit where the field is empty. */
	private onContextLimitChange = (e: Event): void => {
		const el = e.target as HTMLInputElement;
		const raw = Number.parseInt(el.value, 10);
		// An entry that isn't a number leaves the limit the reader last stated.
		const limit = el.value === "" && !el.validity.badInput ? undefined : Number.isFinite(raw) ? Math.max(CONTEXT_LIMIT_MIN, raw) : this.state.contextLimit;
		this.setState({ contextLimit: limit });
		contextLimit.set(limit ?? null);
		el.value = limit === undefined ? "" : String(limit);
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
		if (isEntered(e) && !e.shiftKey) {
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
	private submitChat = (): Promise<void> => this.whileSending(() => this.sendDraft());

	private async sendDraft(): Promise<void> {
		const chatInput = this.inputElement;
		const prompt = chatInput?.value;
		if (!chatInput || !prompt) return;
		let taken = CARRIES_NOTHING;
		// The page's draft shows in whichever pane is open, so a question returns to it where this pane closed meanwhile, unless the reader
		// has written another.
		const returnToDraft = (): void => {
			askDraft.set(askDraft.get() || prompt);
			askCarries.set(putBack(askCarries.get(), taken));
		};
		try {
			await this.#catalog.settled();
			// A file the reader added is kept before the question names it, so a question sent during the keep carries it, and one whose file is
			// refused meanwhile stays in the input under the refusal.
			this.#notAdded = [];
			await this.#keeping;
			if (this.#notAdded.length > 0) return;
			const taking = takenFrom(askCarries.get(), this.#conversation.state.session);
			taken = taking.taken;
			askCarries.set(taking.stays);
			// The reader's own question returns the transcript to the newest, as sending a message does in any chat.
			this.querySelector<ShuActivityHistory>(SHU_TAG.ACTIVITY_HISTORY)?.followNewest();
			const { patterns, inReplyTo } = questionStates(taken, nextQuestion(currentSubjectState.get()));
			const asking = this.askWith(prompt, patterns, inReplyTo, this.offeredModel());
			chatInput.value = "";
			askDraft.set("");
			chatInput.style.height = "auto";
			const ended = await asking;
			// A question refused for a record the instance doesn't hold returns to the draft without that record, so sending it again doesn't name it.
			if (ended.askId === null) {
				taken = withoutRecord(taken, unheldRecordOf(ended.refusal));
				return returnToDraft();
			}
			releaseImages(taken.files);
		} catch (err) {
			returnToDraft();
			this.#refuse(err);
		}
	}
	/** Send `prompt` about the records `patterns` name, replying to the turn `inReplyTo` names, in the open conversation, to the
	 *  model `target`, with the limits the reader set. The view data is the active pane's, whether
	 *  it is a column of the workspace or the bar through which the reader acts. */
	private async askWith(prompt: string, patterns: TContextPattern[], inReplyTo: string | undefined, target: string): Promise<TAskedTurn> {
		// Read once, so the views the turn states and the level it is sent at agree where the reader changes the page's level meanwhile.
		const readLevel = appAccessLevel();
		const envelope: TTurnEnvelope = {
			patterns,
			// The page the reader is on, where a page embedding shu posts it, is part of the view with only the bar open.
			viewLd: [...harvestChatViewLd(document, readLevel), ...embeddedViewLd(embeddedPageView.get())],
			maxToolCalls: this.state.toolLimit,
			contextLimit: this.state.contextLimit,
			session: this.#conversation.state.session ?? undefined,
			inReplyTo,
		};
		const host = await this.#hostOf(conversationTarget.get());
		return await startTurn({ prompt, readLevel, envelope, target, receives: host?.receives ?? Access.unrestricted });
	}

	/** The keep of every file the reader chose, one choice after another, which a question sent before it ends awaits. */
	#keeping: Promise<void> = Promise.resolve();
	/** Each file actuality refused to keep since the last question, with its refusal. */
	#notAdded: { name: string; refusal: TPageRefusal }[] = [];

	/** Keeps each file the reader chose as a record of actuality's, which the question then names. The files are taken from the input at once, so
	 *  the reader can choose others while these are kept. */
	private readonly onFilesChosen = (e: Event): void => {
		const input = e.target as HTMLInputElement;
		const chosen = [...(input.files ?? [])];
		input.value = "";
		void this.#addFiles(chosen);
	};

	/** Keeps `files` after those the reader added before them. */
	#addFiles(files: readonly File[]): Promise<void> {
		this.#keeping = this.#keeping.then(() => this.keepFiles(files));
		return this.#keeping;
	}

	/** Keeps each of `chosen`, and adds each record to the files the next question names. Shows each file that actuality refused, by its name. */
	private async keepFiles(chosen: readonly File[]): Promise<void> {
		for (const file of chosen) {
			try {
				const keep = chosenConversation()?.steps.file;
				if (keep === undefined) throw new Error(`the file can't be added to the question because actuality declares no step that returns ${CONVERSATION_DOMAIN.FILE}`);
				const { persistedAs, id } = await keepFileBy(keep.method, file);
				const shown = isImageFormat(file.type) ? URL.createObjectURL(file) : undefined;
				carry({ files: [...askCarries.get().files, { name: file.name, record: anIndividual(persistedAs, id), shown }] });
			} catch (err) {
				this.#notAdded = [...this.#notAdded, { name: file.name, refusal: refusalOf(err) }];
				this.requestUpdate();
			}
		}
	}

	private removeFile(file: TAddedFile): void {
		releaseImages([file]);
		carry({ files: askCarries.get().files.filter((kept) => kept !== file) });
	}

	/** Moves the focus to the question draft once the pane renders it, as the input line of the ask mode takes it. */
	override focus(options?: FocusOptions): void {
		void this.updateComplete.then(() => this.inputElement?.focus(options));
	}

	/** The question draft, once the pane renders it. */
	get inputElement(): HTMLTextAreaElement | null {
		return this.renderRoot.querySelector<HTMLTextAreaElement>(".chat-input");
	}

	/** Sends `text`, as the reader typing it and pressing Send does. */
	async enter(text: string): Promise<void> {
		await this.updateComplete;
		const input = this.inputElement;
		if (!input) throw new Error("the ask pane's question input isn't rendered, so the text can't be entered");
		input.value = text;
		askDraft.set(text);
		await this.submitChat();
	}

	/** Sends the question of the turn `question` of `session` again to the model `target` of `targetType`, the model its turn named, as a
	 *  reply to the turn it replied to, with the records it carried, and with the words `prompt` where a reader changed its own. The conversation opens on the session where it isn't open, and the next question goes to
	 *  the settled model again. */
	async askAgain({ session, question, targetType, target, prompt }: TQuestionAgain): Promise<void> {
		const again = async (): Promise<void> => {
			chooseConversation({ persistedAs: targetType, id: target });
			if (this.#conversation.state.session !== session) await openConversation(session, "update");
			const turn = this.#conversation.state.turns.find(({ askId }) => askId === question);
			if (turn === undefined) {
				// The session as the page read it doesn't hold the question, so the refusal opens the record that names the session.
				const refused: TRefusalCause = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: NOTE_LABEL, id: question } };
				throw new PageRefused(
					pageRefusal({ refused, remedy: individualRemedy({ persistedAs: namesItsConversations(chosenConversation()) ? CONVERSATION_LABEL : NOTE_LABEL, id: session }) }),
				);
			}
			await this.askWith(prompt === undefined ? turn.prompt : prompt, turn.bundle, turn.inReplyTo, target);
		};
		await this.whileSending(() => this.showingRefusal(again));
		this.#settleModel();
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
		this.#branch(discussion);
		await this.updateComplete;
		this.focus();
	}

	/** Starts the next question's branch from `branch`, in place of the one the draft holds, or has the question continue the conversation. */
	#branch(branch: TQuestionCarries["branch"]): void {
		this.#assumeRefused = null;
		carry({ branch });
	}

	private onCancelBranch = (): void => this.#branch(null);

	private onStop = (): void => {
		dispatchConversationEvent({ type: "stop", reason: STOPPED_BY_THE_READER });
	};
}

defineElement(SHU_TAG.ASK, ShuAsk);
