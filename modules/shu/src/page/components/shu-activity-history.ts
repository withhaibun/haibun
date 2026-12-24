/**
 * <shu-activity-history>: the actions bar's shared scrolling output. Every mode appends its activity records here as
 * child elements, <shu-search-summary> (a restorable search) and <shu-step-caller> (a re-runnable step), so switching
 * modes never swaps the output area. The history renders the conversation's transcript among them as <shu-chat-message>
 * children. It reads the conversation, the page's turn and the active record, so the transcript outlives the ask pane
 * the bar removes when it closes. Each message is placed where it first appeared and updated in place, which keeps the
 * records in time order. The actions bar holds ONE instance for its lifetime.
 *
 * The history follows the live edge through the shared scroll controller: it scrolls to the newest entry while the
 * reader is at the end, holds their place once they scroll away, and states what arrived since on a control that
 * returns them to the end.
 *
 * Light DOM: entries are real children (a page target locator and text capture read them), styled by the host scope.
 * Carries the `shu:chat-output` page target: the one output surface that every mode's assertions read.
 */
import { CONCERN_ATTRIBUTE } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { type TemplateResult, html } from "lit";
import { ariaFlag, ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { ShuChatMessage } from "../ask/components/shu-chat-message.js";
import { CHAT_VIEW_PARAM, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ScrollFollowController } from "../controllers/scroll-follow-controller.js";
import { FOLLOW_EDGE_SLACK_PX } from "../domains/scroll-follow.js";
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

	static schema = EmptyStateSchema;
	static domainSelector = SHU_TAG.ACTIVITY_HISTORY;

	/** Each message of the transcript by its key, with the message it was last given. */
	#messages = new Map<string, { el: ShuChatMessage; given: string }>();
	/** The chat's place on actuality's timeline, written to the address beside the session so a reload opens where the
	 *  reader was reading. */
	#view = new TimelineViewController(this, { name: CHAT_VIEW_PARAM, onMove: () => this.syncTranscript() });
	#follow = new ScrollFollowController(this, () => this.#jumpToEnd(), {
		view: this.#view,
		arrivedAfter: () => this.#turnsAfterThePlace,
		// The reader's place is the newest turn they have been shown, so a turn asked after they stopped following is one
		// they haven't read. A turn shown before its record is read leaves the place open until the record states its time.
		placeNow: () => (this.#awaitsTime ? null : this.#newestShown),
	});
	/** Where this view's last jump to the end set its scroll, which a scroll event at that place reports. */
	#jumpedTo: number | undefined;
	/** When the newest turn this view shows was sent, and whether it shows a turn that awaits its time. */
	#newestShown: number | null = null;
	#awaitsTime = false;
	/** The turns sent after the place this reader holds, which the history offers as a place to scroll. */
	#turnsAfterThePlace = 0;
	/** What the control last stated, so a render that doesn't change the arrived count leaves its text as it is. */
	#stated = -1;
	/** The press a reader who scrolled away takes back to the end, which states what arrived meanwhile. */
	#arrived = this.#arrivedControl();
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

	protected onConnected(): void {
		this.#arrived.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["chat-arrived"]);
		this.appendChild(this.#arrived);
		// The place a reader scrolls sets the follow: short of the end pauses it, and the end resumes it, whether by wheel, key,
		// touch or scrollbar. A wheel that doesn't move the view, at the end or over a transcript too short to scroll, leaves it
		// following. A scroll event at the place this view's own jump set is that jump, read after the content grew under it.
		this.autoListen(
			this,
			"scroll",
			() => this.scrollTop !== this.#jumpedTo && this.#follow.setAtBottom(this.scrollHeight - (this.scrollTop + this.clientHeight) <= FOLLOW_EDGE_SLACK_PX),
			{ passive: true },
		);
		for (const settled of [SHU_EVENT.STEP_SUCCESS, SHU_EVENT.STEP_ERROR]) {
			this.autoListen(this, settled, (e: Event) => {
				const caller = (e.target as HTMLElement | null)?.closest("[data-entry-at]") as HTMLElement | null;
				if (caller !== null) caller.dataset.entryAt = String(Date.now());
				this.keepNewestInView();
			});
		}
	}

	/** Append an activity record and keep the newest entry in view where the reader is at the end. */
	append(entry: HTMLElement): void {
		if (!entry.dataset.entryAt) entry.dataset.entryAt = String(Date.now());
		this.insertBefore(entry, this.#arrived.parentNode === this ? this.#arrived : null);
		this.keepNewestInView();
	}

	/** Return to the newest entry and follow from there, as the reader's own question does. */
	followNewest(): void {
		this.#follow.resume();
	}

	/** Pin the scroll to the newest entry, also called by a producer whose entry grows in place (a step's result). */
	keepNewestInView(): void {
		this.#recomputePlace(transcript(this.#conversation.state, nextQuestion(this.#subject.state).repliesTo?.turn, appAccessLevel()));
		this.#follow.stick();
	}

	/** Scroll to the end immediately and on the next frame while following. A plain container holds every row it renders, so the jump always reaches its end. */
	#jumpToEnd(): boolean {
		this.#scrollToEnd();
		requestAnimationFrame(() => {
			if (this.#follow.isFollowing && this.#view.atLiveEdge) this.#scrollToEnd();
		});
		return true;
	}

	/** Scroll to the end, noting the place the scroller settled, which the scroll event this jump raises reports. */
	#scrollToEnd(): void {
		this.scrollTop = this.scrollHeight;
		this.#jumpedTo = this.scrollTop;
	}

	/** This control returns a paused reader to the end. It exists for the view's life and stays hidden while the view follows. */
	#arrivedControl(): HTMLButtonElement {
		const control = document.createElement("button");
		control.type = "button";
		control.className = "arrived";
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
		this.#arrived.textContent = arrived === 0 ? "" : `${arrived} ${arrived === 1 ? "turn" : "turns"} arrived, return to the newest`;
	}

	#recomputePlace(entries: ReturnType<typeof transcript>): void {
		const appended = Array.from(this.querySelectorAll<HTMLElement>("[data-entry-at]"))
			.map((el) => Number(el.dataset.entryAt))
			.filter((at) => Number.isFinite(at));
		const afterTurns = entries.filter((entry) => entry.message.role === "user" && !this.#view.shows(entry.askedAt)).length;
		const afterAppended = appended.filter((at) => !this.#view.shows(at)).length;
		this.#turnsAfterThePlace = afterTurns + afterAppended;
		const turnTimes = entries.flatMap((entry) => (entry.askedAt !== undefined ? [entry.askedAt] : []));
		this.#newestShown = [...turnTimes, ...appended].reduce<number | null>((at, entryAt) => (this.#view.shows(entryAt) ? Math.max(at ?? 0, entryAt) : at), null);
		this.#awaitsTime = entries.some(({ shown, awaitsTime }) => shown && awaitsTime);
		if (!this.#view.tracking && this.#view.cursor === null && !this.#awaitsTime) this.#view.hold(this.#newestShown);
	}

	/** Place the transcript's messages: remove the ones it no longer holds, update the ones that changed, and append new
	 *  ones. The newest entry is kept in view when a message is added or updated while following. */
	private syncTranscript(): void {
		const entries = transcript(this.#conversation.state, nextQuestion(this.#subject.state).repliesTo?.turn, appAccessLevel());
		const keys = new Set(entries.map(({ message }) => message.id));
		for (const [key, held] of this.#messages) {
			if (keys.has(key)) continue;
			held.el.remove();
			this.#messages.delete(key);
		}
		const current = this.#subject.record?.id;
		this.#recomputePlace(entries);
		let pin = false;
		for (const { message, shown, askedAt } of entries) {
			const visible = shown && this.#view.shows(askedAt);
			let held = this.#messages.get(message.id);
			if (!held) {
				held = { el: new ShuChatMessage(), given: "" };
				this.#messages.set(message.id, held);
				// The control the reader returns by stays last, and is placed only once this element holds it.
				this.insertBefore(held.el, this.#arrived.parentNode === this ? this.#arrived : null);
				if (visible) pin = true;
			}
			const given = JSON.stringify(message);
			if (held.given !== given) {
				if (visible) pin = true;
				held.el.message = message;
				held.given = given;
				if (visible) {
					void held.el.updateComplete.then(() => this.#follow.stick());
				}
			}
			// A view holding a place on the timeline shows the turns asked at or before it and hides the rest.
			held.el.hidden = !visible;
			ariaFlag(held.el, SHU_ATTR.ARIA_CURRENT, current !== undefined && message.recordId === current);
		}
		if (pin) this.#follow.stick();
	}

	render(): TemplateResult {
		this.statePlace();
		return html``;
	}
}

defineElement(SHU_TAG.ACTIVITY_HISTORY, ShuActivityHistory);
