/**
 * <shu-actions-bar>: the view of the page's actions pane, docked along the bottom of the page above the page strip unless
 * the address places it in the strip. Search, Ask and Step modes share one output region, the activity history, and
 * change only the input line beneath it. The bar composes its subsystems, each a controller in its own file: step mode
 * (steps) and search mode (query). The bar itself holds the mode, the history, the conversation its address names, the
 * UI extensions consumers declare for its slots, and the sync notice. The page strip holds the page's status, breadcrumb
 * and corner controls.
 */
import { labelledAs } from "./accessible-attributes.js";
import { fieldLabel } from "../../domains/aria.js";
import { html, nothing, type TemplateResult } from "lit-html";
import { classMap } from "lit-html/directives/class-map.js";
import { customElementsHtml, safeHTML } from "../derivations/safe-html.js";
import type { CSSResultGroup } from "lit";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { ActionsBarSteps } from "./actions-bar-steps.js";
import { ActionsBarQuery } from "./actions-bar-query.js";
import { ACTIONS_BAR_STYLES } from "./actions-bar-styles.js";
import { SHU_EVENT, ACTION_BAR_ASK_SLOT, ACTION_BAR_CHAT_SLOT, SHU_TAG, CONVERSATION_PARAM } from "../../domains/elements.js";
import { defineElement, loadedOnFirstUse } from "../controllers/element-controller.js";
import { dispatchSubjectEvent } from "../controllers/subject-controller.js";
import { SCOPE } from "../domains/current-subject.js";
import {
	ActionsBarSchema,
	BAR_MODES,
	DiscussionSchema,
	PassageQuoteSchema,
	QuestionAgainSchema,
	QuestionForkSchema,
	StepChoiceSchema,
	type TDiscussion,
	type TPassageQuote,
	type TQuestionAgain,
	type TQuestionFork,
} from "../../domains/schemas.js";
import { barModeLabel, commandList, readSlashCommand, type TBarMode, type TInputLine, type TSlashCommand } from "../derivations/step-input.js";
import type { ShuAsk } from "../ask/components/shu-ask.js";
// Constructed with `new` (not createElement + type-cast): the value use keeps the registering module in the
// bundle: esbuild strips a TS import whose bindings only appear in type positions, silently dropping the
// customElements.define side effect and leaving un-upgraded elements at runtime.
import { ShuActivityHistory } from "./shu-activity-history.js";
import { SignalController } from "../controllers/signal-controller.js";
import { subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import { pageContext, pageStatus, pageTrail } from "../controllers/page-cell-controller.js";
import { loadSlotExtensions } from "./slot-extensions.js";
import { isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { closeConversation, conversationState, dispatchConversationEvent, openConversation, STOPPED_BY_THE_READER } from "../ask/controllers/conversation-controller.js";
import { hashParam, onHashChanged } from "../controllers/hash-controller.js";
import { eventsAffectLabel } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { isOffline } from "../controllers/hydration-controller.js";
import { getActionBarChatExtensionTags } from "../controllers/catalog-controller.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { isEntered } from "../domains/keys.js";

/** The ask pane and its chat, loaded where the bar first shows its ask mode. The element upgrades once it loads; a call
 *  into the pane waits for the load. */
const askPane = loadedOnFirstUse(() => import("../ask/components/shu-ask.js").then(() => undefined));

export class ShuActionsBar extends ShuElement<typeof ActionsBarSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static schema = ActionsBarSchema;
	static domainSelector = SHU_TAG.ACTIONS_BAR;

	/** The shared output region: one node for the bar's lifetime, so accumulated activity survives mode switches
	 *  and collapse/expand. */
	private _history = new ShuActivityHistory();
	/** Search mode: the text search and the searches recorded in the history. The Index settings hold the type and its filters. */
	#query = new ActionsBarQuery(this, { history: this._history, onTrailChange: () => pageTrail.set(this.#query.trailLabel) });
	/** Step mode: the steps actuality offers, the step input line, and the callers opened in the history. */
	#steps = new ActionsBarSteps(this, { selectedLabel: () => this.#query.selectedLabel, history: this._history });
	/** The page's context, which the search describes, read wherever the bar is placed. */
	#context = new SignalController(this, pageContext, (context) => {
		if (context) this.#query.setContext(context.patterns, context.readLevel, context);
	});

	/** The reader acts on another view through the bar, so acting in the bar leaves that view the active pane. */
	static override activates = false;

	/** Whether the bar's scope of the active record was last raised open. */
	#scopeOpen = false;

	static get styles(): CSSResultGroup {
		return ACTIONS_BAR_STYLES;
	}

	/** The mode is kept across reloads. A settings drawer starts closed. */
	static persistFields = ["mode"] as const;

	constructor() {
		super(ActionsBarSchema, { mode: "search", showControls: false });
	}

	/** Whether the bar is open: its pane isn't collapsed. */
	private get isOpen(): boolean {
		return !this.columnCollapsed;
	}

	/** Open the bar's pane, wherever the pane is placed. */
	private openPane(): void {
		this.pane?.open();
	}

	/** The bar opening or closing, as its pane opens or collapses, opens or closes its scope of the active record. */
	#raiseScope(): void {
		const open = this.isConnected && this.isOpen;
		if (open === this.#scopeOpen) return;
		this.#scopeOpen = open;
		dispatchSubjectEvent({ type: open ? "open" : "close", scope: SCOPE.actionsBar });
	}

	/**
	 * Open the step input pre-selected to `method`, for a `STEP_CHOOSE` a view raises: the Unification view's cards route
	 * through the same step-caller flow as the actions-bar combo. When `args` are supplied, they are passed as fixed params
	 * (rendered inline, not editable); when `auto` is true, the step-caller dispatches immediately on mount without
	 * showing the input form.
	 */
	private async chooseStep(method: string, args?: Record<string, unknown>, auto?: boolean): Promise<void> {
		this.setState({ mode: "step" });
		this.openPane();
		await this.updateComplete;
		this.#steps.pick(method, { args, auto });
	}

	/** The ask pane, opened in the ask mode, for `why`. Fails where actuality doesn't offer an ask step. */
	private async openedAsk(why: string): Promise<ShuAsk> {
		await askPane();
		this.setState({ mode: "ask" });
		await this.openedPane();
		await this.updateComplete;
		const pane = this.renderRoot.querySelector<ShuAsk>(SHU_TAG.ASK);
		if (!pane) this.failFast(`${why} needs an ask step, and actuality doesn't offer one`);
		return pane;
	}

	/** Send a question from the history again, in the ask mode, through the ask pane. */
	private async forkAtQuestion(forking: TQuestionFork): Promise<void> {
		await (await this.openedAsk("sending a question again")).fork(forking);
	}

	/** Open the ask about the records a badge's Discuss control names, which the next question carries. */
	private async discuss(discussion: TDiscussion): Promise<void> {
		await (await this.openedAsk("discussing a badge")).discuss(discussion);
	}

	/** Open the ask with the passage a reader selected in a column quoted in its draft, so the question the reader writes is about it. */
	private async askAboutPassage(quote: TPassageQuote): Promise<void> {
		await (await this.openedAsk("a question about a selected passage")).quotePassage(quote);
	}

	/** Send a stale question cell's question again to the model its turn named. */
	private async askAgain(again: TQuestionAgain): Promise<void> {
		await (await this.openedAsk("sending a question cell again")).askAgain(again);
	}

	/** Report something on the page strip. */
	setStatus(message: string): void {
		pageStatus.set(message);
	}

	private failFast(message: string): never {
		this.setStatus(message);
		throw new Error(message);
	}

	/** Open the conversation the address names, with the bar expanded in Ask mode, or leave the conversation when the
	 *  address doesn't name one. An address the conversation already follows doesn't change the conversation. */
	private followConversationAddress = (): void => {
		const session = hashParam(CONVERSATION_PARAM);
		const followed = conversationState.get().session;
		if (session === undefined) return followed === null ? undefined : closeConversation();
		if (session === followed) return;
		this.setState({ mode: "ask" });
		this.openPane();
		void openConversation(session, "update");
	};

	protected override onConnected(): void {
		// The shared output region carries the one output page target that every mode's assertions read.
		this._history.dataset.concern = SHU_CONCERNS["chat-output"];
		this.followConversationAddress();
		this.autoTeardown(onHashChanged(this.followConversationAddress));
		// A view raises a step choice wherever it is placed, and the bar is not its ancestor, so the bar listens for it on the document.
		this.autoListen(document, SHU_EVENT.STEP_CHOOSE, (e: Event) => {
			const { method, args, auto } = StepChoiceSchema.parse((e as CustomEvent).detail);
			void this.chooseStep(method, args, auto);
		});
		// A slash command in any mode's input line is read before the line's own Enter reads it.
		this.autoListen(this.renderRoot, "keydown", this.onInputLineKeydown as EventListener, { capture: true });
		// A question in the history is sent again from the bar that holds the history, in any mode.
		this.autoListen(this, SHU_EVENT.QUESTION_FORK, (e: Event) => void this.forkAtQuestion(QuestionForkSchema.parse((e as CustomEvent).detail)));
		// A badge's Discuss control is wherever a view places the badge, and the bar is not its ancestor, so the bar listens for it on the document.
		this.autoListen(document, SHU_EVENT.DISCUSS, (e: Event) => void this.discuss(DiscussionSchema.parse((e as CustomEvent).detail)));
		// A cell's control is in a record's view, and the bar is not its ancestor, so the bar listens for it on the document.
		this.autoListen(document, SHU_EVENT.QUESTION_AGAIN, (e: Event) => void this.askAgain(QuestionAgainSchema.parse((e as CustomEvent).detail)));
		// A column's offers send a passage the reader selected there to the ask pane; the ask pane is the bar's, wherever the column stands.
		this.autoListen(document, SHU_EVENT.QUOTE_ASK, (e: Event) => void this.askAboutPassage(PassageQuoteSchema.parse((e as CustomEvent).detail)));
		// Optional action-bar slot extensions load once the steps are read: a missing or unserved one is reported by itself
		// and does not stop the bar.
		const steps = this.#steps.load().then(() => {
			void loadSlotExtensions(SHU_TAG.ACTIONS_BAR, [ACTION_BAR_CHAT_SLOT, ACTION_BAR_ASK_SLOT], () => this.requestUpdate()).catch((err) =>
				reportToRun("warn", SHU_TAG.ACTIONS_BAR, "optional UI extensions failed to load", { error: errorDetail(err) }),
			);
		});
		void steps.catch((err) => {
			// What this bar offers comes from the server; unreachable, it reports that and the page reads what it caches.
			if (isServerUnreachable(err)) return this.setStatus("The server didn't respond, so this bar offers only the steps the page had already read.");
			this.failFast(`The actions bar couldn't read the steps actuality offers: ${errorDetail(err)}`);
		});

		// A batch that announces a write to the selected type means the results shown are behind, which the page marks.
		if (!isOffline()) {
			this.autoTeardown(
				subscribeBatchedEvents({
					onBatch: (events) => {
						if (!eventsAffectLabel(events, this.#query.selectedLabel)) return;
						this.dispatchEvent(new CustomEvent(SHU_EVENT.SYNC_AVAILABLE, { bubbles: true, composed: true }));
					},
				}),
			);
		}
	}

	protected override onDisconnected(): void {
		this.#raiseScope();
	}

	/** The bar's column closing is the bar closing: the scope ends at once, not at a later render (a collapsed pane may
	 *  unassign the bar's slot, so the view's next render may come only late). */
	protected override onColumnCollapse(collapsed: boolean): void {
		this.#raiseScope();
		if (collapsed) return;
		this.#onOpened?.();
		this.#onOpened = undefined;
	}

	/** Settles the wait of `openedPane` once the bar's pane reads as open. */
	#onOpened: (() => void) | undefined = undefined;

	/** Opens the bar's pane, and settles once the pane reads as open. A pane opens through its strip, which sets its state after the
	 *  request, so the bar renders its open body only after that. */
	private async openedPane(): Promise<void> {
		if (this.isOpen) return;
		const opened = new Promise<void>((resolve) => (this.#onOpened = resolve));
		this.openPane();
		await opened;
	}

	/** The bar opens or closes with its pane, which renders the bar again. */
	protected updated(): void {
		this.#raiseScope();
	}

	render(): TemplateResult {
		// Single outer template so lit preserves the `.actions-bar` host across collapse/expand. The expanded-only children (filter bar, body) are returned conditionally so the `shu:mode-select` target leaves the page when collapsed, and a feature reads `page holds "shu:mode-select"` as the proof that the bar is expanded, a count of elements that doesn't depend on CSS visibility.
		const hasAsk = this.#steps.offersAsk;
		const expanded = this.isOpen;
		// Every mode shares ONE output region (this._history, the same node every render) with the mode's input line
		// beneath: switching modes changes only the input line. The ask mode renders only when an ask-capable step exists, so a
		// chosen ask mode renders search until the steps load, and on a deployment without an ask-capable step.
		const mode = this.state.mode === "ask" && !hasAsk ? "search" : this.state.mode;
		// The input line's own extensions (dictation among them) serve every mode, and the ask pane renders them where it
		// owns that line; the bar renders them for every other mode. What is about the ask itself rides the ask's slot,
		// which the pane alone renders: rendered in every mode, the context status stood under a search bar reporting a
		// conversation the reader was not having.
		// The question pane contains the transcript and input line. The Index settings hold the search's filters.
		const body = expanded
			? mode === "ask"
				? this.askModeTemplate(hasAsk)
				: html`${this._history}${this.uiExtensionsTemplate()}${mode === "step" ? this.#steps.template(this.modeToggleTemplate(hasAsk)) : this.#query.template(this.modeToggleTemplate(hasAsk))}`
			: nothing;
		return html`<div class=${classMap({ "actions-bar": true, collapsed: !expanded })}>${body}</div>`;
	}

	private modeToggleTemplate(hasAsk: boolean, slot?: string): TemplateResult {
		return html`<select
			class="mode-select"
			${labelledAs(fieldLabel(ActionsBarSchema.shape.mode))}
			slot=${slot ?? nothing}
			data-concern=${SHU_CONCERNS["mode-select"]}
			@change=${this.onModeChange}
		>
			${BAR_MODES.filter((mode) => mode !== "ask" || hasAsk).map((mode) => html`<option value=${mode} ?selected=${this.state.mode === mode}>${barModeLabel(mode)}</option>`)}
		</select>`;
	}

	/** The ask holds the transcript, so its settings stand above it and its input line below it. The pane's settings
	 *  control reaches the chat's settings through this view, which holds that control's state. */
	private askModeTemplate(hasAsk: boolean): TemplateResult {
		void askPane();
		return html`<shu-ask ?data-show-controls=${this.showControls} @state-change=${this.#onAskState}
			>${this.modeToggleTemplate(hasAsk, "mode-toggle")}${this._history}</shu-ask
		>`;
	}

	#onAskState = (event: CustomEvent<{ showControls: boolean }>): void => {
		if (event.composedPath()[0] !== event.currentTarget) return;
		const { showControls } = event.detail;
		if (showControls !== this.showControls) this.setState({ showControls });
	};

	private uiExtensionsTemplate(): TemplateResult {
		return html`${safeHTML(customElementsHtml(getActionBarChatExtensionTags()))}`;
	}

	// U-DECISION: choosing a mode moves the focus to that mode's input line (the search text, the question draft or the step
	// selector), through the same input-line interface a slash command enters text by, so a reader types at once after choosing.
	private onModeChange = (e: Event): void => {
		void this.#showMode((e.target as HTMLSelectElement).value as TBarMode).then((line) => line.focus());
	};

	/** Selects `mode`, loading the ask pane on its first use, and returns the mode's input line once the bar renders it. */
	async #showMode(mode: TBarMode): Promise<TInputLine> {
		if (mode === "ask") await askPane();
		this.setState({ mode });
		await this.updateComplete;
		return this.#inputLine(mode);
	}

	/** Enter in the input line of a mode whose text opens with a slash runs the command, and the line's own Enter doesn't read it. A
	 *  double slash leaves the line's text with one slash for its own Enter. */
	private onInputLineKeydown = (e: KeyboardEvent): void => {
		if (!isEntered(e) || e.shiftKey) return;
		const path = e.composedPath();
		const line = path[0];
		if (!(line instanceof HTMLInputElement || line instanceof HTMLTextAreaElement)) return;
		// A field of a step's form or of the search's filters takes a value that starts with a slash as it is.
		const lines: (TInputLine | null)[] = [this.#query, this.#steps, this.renderRoot.querySelector<ShuAsk>(SHU_TAG.ASK)];
		if (!lines.some((one) => one?.inputElement && path.includes(one.inputElement))) return;
		const command = readSlashCommand(line.value);
		if (!command) return;
		if (command.kind === "literal") {
			line.value = command.text;
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		line.value = "";
		void this.runSlashCommand(command);
	};

	/** Selects the mode a command names and enters the rest of the line in its input line, stops the running turn, or
	 *  refuses an unknown command with the list of commands. */
	private async runSlashCommand(command: Exclude<TSlashCommand, { kind: "literal" }>): Promise<void> {
		if (command.kind === "unknown") return this.setStatus(`/${command.name} isn't a command. The commands are ${commandList()}.`);
		if (command.kind === "stop") return void dispatchConversationEvent({ type: "stop", reason: STOPPED_BY_THE_READER });
		if (command.mode === "ask" && !this.#steps.offersAsk) return this.setStatus("actuality doesn't offer an ask step");
		const line = await this.#showMode(command.mode);
		if (command.rest) await line.enter(command.rest);
	}

	/** The input line of a mode. */
	#inputLine(mode: TBarMode): TInputLine {
		if (mode === "search") return this.#query;
		if (mode === "step") return this.#steps;
		const pane = this.renderRoot.querySelector<ShuAsk>(SHU_TAG.ASK);
		if (!pane) this.failFast("a question can't be sent: actuality doesn't offer an ask step");
		return pane;
	}
}

defineElement(SHU_TAG.ACTIONS_BAR, ShuActionsBar);
