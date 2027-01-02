/**
 * <shu-activity-history>: the actions bar's shared scrolling output. Every mode appends its activity records here as
 * child elements, <shu-search-summary> (a restorable search) and <shu-step-caller> (a re-runnable step), so switching
 * modes never swaps the output area. The history renders the conversation's transcript among them as <shu-chat-message>
 * children. It reads the conversation, the page's turn and the active record, so the transcript outlives the ask pane
 * the bar removes when it closes. Each message is placed where it first appeared and updated in place, which keeps the
 * records in time order. The actions bar holds ONE instance for its lifetime.
 *
 * A long conversation holds thousands of references, which take seconds to draw. The history draws its entries from the newest
 * back, for a part of a frame at a time, and states how many it has drawn, so the bar opens at once at the end its reader reads from.
 *
 * The history follows the live edge through the shared scroll controller. Its scroller is laid out from its end
 * (`actions-bar-styles.ts`), so the browser itself keeps the newest entry shown as entries arrive, as their text is drawn
 * and as the bar changes size, and a scroll away from the end is the reader's. The history holds their place once they
 * scroll up or open a part that doesn't fit, and states what arrived since on a control that returns them to the end.
 *
 * Light DOM: entries are real children (a page target locator and text capture read them), styled by the host scope.
 * Carries the `shu:chat-output` page target: the one output surface that every mode's assertions read.
 */
import { CONCERN_ATTRIBUTE } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { type TemplateResult, html } from "lit";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { viewCollection } from "@haibun/core/lib/domains/hypermedia.js";
import type { TCopied } from "../ports.js";
import { ariaFlag, copiedData, ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { ShuChatMessage } from "../ask/components/shu-chat-message.js";
import { CHAT_VIEW_PARAM, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { waitingInLineTpl } from "./empty-state.js";
import { FrameParts } from "../controllers/frame-parts.js";
import { ScrollFollowController } from "../controllers/scroll-follow-controller.js";
import { arrivedStatement, AT_END_PX } from "../domains/scroll-follow.js";
import { SignalController } from "../controllers/signal-controller.js";
import { SubjectController } from "../controllers/subject-controller.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { nextQuestion, conversationState, transcript } from "../ask/controllers/conversation-controller.js";
import { currentSubject } from "../derivations/current-subject.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";

export class ShuActivityHistory extends ShuElement<typeof EmptyStateSchema> {
	/** The actions-bar output region, not a column pane: the harvest reads only column panes, so this is never the
	 *  active pane, and its entries (searches, steps, chat turns) are represented by their own views. It doesn't contribute to a conversation's context. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static domainSelector = SHU_TAG.ACTIVITY_HISTORY;

	/** Each message of the transcript by its key, with the message it was last given. */
	#messages = new Map<string, { el: ShuChatMessage; given: string }>();
	/** The chat's place on actuality's timeline, written to the address beside the session so a reload opens where the
	 *  reader was reading. */
	#view = new TimelineViewController(this, { name: CHAT_VIEW_PARAM, onMove: () => this.syncTranscript() });
	#follow = new ScrollFollowController(this, () => this.#showEnd(), {
		view: this.#view,
		arrivedAfter: () => this.#turnsAfterThePlace,
		// The reader's place is the newest turn they have been shown, so a turn asked after they stopped following is one
		// they haven't read. A question the reader sent leaves the place open until its record states its time, whichever branch is shown.
		placeNow: () => (this.#awaitsTime ? null : this.#newestShown),
	});
	/** When the newest turn this view shows was sent, and whether a turn of the conversation awaits its time. */
	#newestShown: number | null = null;
	#awaitsTime = false;
	/** The turns sent after the place this reader holds, which the history offers as a place to scroll. */
	#turnsAfterThePlace = 0;
	/** What the control last stated, so a render that doesn't change the arrived count leaves its text as it is. */
	#stated = -1;
	/** The press a reader who scrolled away takes back to the end, which states what arrived meanwhile. */
	#arrived = this.#arrivedControl();
	/** Where the entries that aren't drawn yet stand among the others. */
	#place = document.createComment("");
	/** The entries in the order they arrived, and the control after them. The scroller lays its children out from its end, so it holds this one alone. */
	#entries = this.#entriesHeld();
	/** The entries that aren't drawn yet, the oldest first, each of which is older than every drawn entry after `#place`. */
	#undrawn: HTMLElement[] = [];
	/** Ends the drawing under way, where there is one, as the history leaves the page. */
	#drawing: AbortController | undefined;
	/** Settles once every entry is drawn. */
	#drawn: Promise<void> = Promise.resolve();
	#conversation = new SignalController(this, conversationState, () => this.syncTranscript());
	/** The current message is the active record, and the branch shown ends at the turn to which the next question replies. */
	#subject = new SubjectController(
		this,
		() => this.syncTranscript(),
		(state) => [currentSubject(state)?.id, nextQuestion(state).repliesTo?.turn],
	);

	constructor() {
		super(EmptyStateSchema);
	}

	createRenderRoot(): HTMLElement {
		return this;
	}

	/** The history is up to date once its entries are drawn. */
	protected override async getUpdateComplete(): Promise<boolean> {
		await this.#drawn;
		return super.getUpdateComplete();
	}

	protected onConnected(): void {
		if (this.#entries.parentNode !== this) this.appendChild(this.#entries);
		this.#draw();
		// The end is at zero, and each place above it is less than zero.
		this.autoListen(this, "scroll", () => this.#follow.setAtBottom(-this.scrollTop <= AT_END_PX), { passive: true });
		this.autoListen(this, "click", (e) => {
			const part = e.composedPath().find((at): at is Element => at instanceof Element && at.matches("summary"))?.parentElement;
			if (part && this.#follow.isFollowing) requestAnimationFrame(() => this.#showStartOf(part));
		});
		for (const settled of [SHU_EVENT.STEP_SUCCESS, SHU_EVENT.STEP_ERROR]) {
			this.autoListen(this, settled, (e: Event) => {
				const caller = (e.target as HTMLElement | null)?.closest("[data-entry-at]") as HTMLElement | null;
				if (caller !== null) caller.dataset.entryAt = String(Date.now());
				this.syncTranscript();
			});
		}
	}

	/** The history leaves the page as the bar closes, and draws its entries again as it returns. */
	protected override onDisconnected(): void {
		this.#drawing?.abort();
		this.#drawing = undefined;
		this.#undrawn = this.#held();
		this.#entries.replaceChildren(this.#place, this.#arrived);
	}

	/** Show `part`, which the reader opened at the end, from its start where it doesn't fit above the end. Short of the end the reader reads the part there. */
	#showStartOf(part: Element): void {
		this.scrollTop += Math.min(0, part.getBoundingClientRect().top - this.getBoundingClientRect().top);
	}

	/** Every entry in order, those that aren't drawn yet included. */
	#held(): HTMLElement[] {
		return [...this.#entries.childNodes].flatMap((node) => (node === this.#place ? this.#undrawn : node instanceof HTMLElement && node !== this.#arrived ? [node] : []));
	}

	/** Draws the entries that aren't drawn yet, the newest first, until they all are or the history leaves the page. The browser shows what is drawn after each part. */
	#draw(): void {
		if (this.#drawing === undefined && this.isConnected) this.#drawn = this.#drawEach((this.#drawing = new AbortController()));
	}

	async #drawEach(drawing: AbortController): Promise<void> {
		const parts = new FrameParts();
		for (let entry = this.#undrawn.pop(); entry !== undefined; entry = this.#undrawn.pop()) {
			this.#place.after(entry);
			if (entry instanceof ShuElement) await entry.updateComplete;
			if (drawing.signal.aborted) return;
			this.requestUpdate();
			if (this.#undrawn.length > 0 && parts.spent) await parts.next();
			if (drawing.signal.aborted) return;
		}
		this.#drawing = undefined;
	}

	/** Append an activity record, which arrived after the place of a reader who scrolled away. */
	append(entry: HTMLElement): void {
		if (!entry.dataset.entryAt) entry.dataset.entryAt = String(Date.now());
		this.#add([entry]);
		this.syncTranscript();
	}

	/** Adds `entries` after the others and before the control the reader returns by. */
	#add(entries: readonly HTMLElement[]): void {
		// What arrives while earlier entries are still to be drawn is newer than each of them, and stands after those that are drawn.
		if (this.isConnected && this.#undrawn.length > 0) return this.#arrived.before(...entries);
		if (this.isConnected) this.#arrived.before(this.#place);
		this.#undrawn.push(...entries);
		this.#draw();
	}

	/** Return to the newest entry and follow from there, as the reader's own question does. */
	followNewest(): void {
		this.#follow.resume();
	}

	/** Scroll to the end. A plain container holds every row it renders, so the scroll always reaches its end. */
	#showEnd(): boolean {
		this.scrollTop = 0;
		return true;
	}

	/** The element that holds the entries, with the control as its last child. */
	#entriesHeld(): HTMLElement {
		const entries = document.createElement("div");
		entries.className = "entries";
		entries.append(this.#place, this.#arrived);
		return entries;
	}

	/** This control returns a paused reader to the end. It exists for the view's life and stays hidden while the view follows. */
	#arrivedControl(): HTMLButtonElement {
		const control = document.createElement("button");
		control.type = "button";
		control.className = "arrived";
		control.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["chat-arrived"]);
		control.hidden = true;
		control.addEventListener("click", () => this.#follow.resume());
		return control;
	}

	/** State what arrived after the reader's place, and hide the statement while the view follows the end. */
	private statePlace(): void {
		const arrived = this.#follow.arrived;
		if (arrived === this.#stated) return;
		this.#stated = arrived;
		this.#arrived.hidden = arrived === 0;
		this.#arrived.textContent = arrived === 0 ? "" : arrivedStatement(arrived);
	}

	#recomputePlace(entries: ReturnType<typeof transcript>): void {
		const appended = this.#held()
			.filter((el) => el.dataset.entryAt !== undefined)
			.map((el) => Number(el.dataset.entryAt))
			.filter((at) => Number.isFinite(at));
		const afterTurns = entries.filter((entry) => entry.message.role === "user" && !this.#view.shows(entry.askedAt)).length;
		const afterAppended = appended.filter((at) => !this.#view.shows(at)).length;
		this.#turnsAfterThePlace = afterTurns + afterAppended;
		const turnTimes = entries.flatMap((entry) => (entry.askedAt !== undefined ? [entry.askedAt] : []));
		this.#newestShown = [...turnTimes, ...appended].reduce<number | null>((at, entryAt) => (this.#view.shows(entryAt) ? Math.max(at ?? 0, entryAt) : at), null);
		this.#awaitsTime = entries.some(({ awaitsTime }) => awaitsTime);
		if (!this.#view.tracking && this.#view.cursor === null && !this.#awaitsTime) this.#view.hold(this.#newestShown);
	}

	/** The conversation as far as the history shows it: each question and response, with the record it is stored as. */
	override copied(): Promise<TCopied | null> {
		const items = [...this.#messages.values()].flatMap(({ el }) => {
			if (el.hidden || el.message === undefined) return [];
			const { role, text, recordId } = el.message;
			return [{ ...(recordId === undefined ? {} : { "@id": recordId, "@type": NOTE_LABEL }), role, content: text }];
		});
		return Promise.resolve(items.length === 0 ? null : copiedData(viewCollection({ id: "view:conversation", name: "the conversation shown in this pane", items })));
	}

	/** Place the transcript's messages: remove the ones it no longer holds, update the ones that changed, and append new
	 *  ones. What arrived after the reader's place is read again. */
	private syncTranscript(): void {
		const entries = transcript(this.#conversation.state, nextQuestion(this.#subject.state).repliesTo?.turn, appAccessLevel());
		const keys = new Set(entries.map(({ message }) => message.id));
		for (const [key, held] of this.#messages) {
			if (keys.has(key)) continue;
			held.el.remove();
			this.#undrawn = this.#undrawn.filter((entry) => entry !== held.el);
			this.#messages.delete(key);
		}
		const added: ShuChatMessage[] = [];
		const current = this.#subject.record?.id;
		this.#recomputePlace(entries);
		for (const { message, shown, askedAt } of entries) {
			const visible = shown && this.#view.shows(askedAt);
			let held = this.#messages.get(message.id);
			if (!held) {
				held = { el: new ShuChatMessage(), given: "" };
				this.#messages.set(message.id, held);
				added.push(held.el);
			}
			const given = JSON.stringify(message);
			if (held.given !== given) {
				held.el.message = message;
				held.given = given;
			}
			// A view holding a place on the timeline shows the turns asked at or before it and hides the rest.
			held.el.hidden = !visible;
			ariaFlag(held.el, SHU_ATTR.ARIA_CURRENT, current !== undefined && message.recordId === current);
		}
		if (added.length > 0) this.#add(added);
		this.requestUpdate();
	}

	// U-DECISION: the wait stands above the entries, where those still to be drawn will, so none that is drawn moves.
	render(): TemplateResult {
		this.statePlace();
		if (this.#undrawn.length === 0) return html``;
		const count = this.#held().length;
		return html`<div class="earlier">${waitingInLineTpl(html`Showing ${count - this.#undrawn.length} of ${count} entries`)}</div>`;
	}
}

defineElement(SHU_TAG.ACTIVITY_HISTORY, ShuActivityHistory);
