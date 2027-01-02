// @vitest-environment jsdom
/**
 * The history holds a reader's place once they scroll away from the newest turn, and states what arrived after it on a
 * control that returns them to the newest. What it shows as it follows is the browser's layout, which
 * `shu-activity-history.integration.test.ts` tests.
 */
import { describe, it, expect, beforeEach, afterEach, onTestFinished } from "vitest";
import { answer, question, readBack } from "../ask/components/chat-pane.test-fake.js";
import { movedPageClock, nextTask, setupShuTest, arriveAt, type TManualClock } from "../../test/setup.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { CLOSED_CONVERSATION, conversationState, dispatchConversationEvent } from "../ask/controllers/conversation-controller.js";
import type { ShuChatMessage } from "../ask/components/shu-chat-message.js";
import { ShuActivityHistory } from "./shu-activity-history.js";
import { arrivedStatement } from "../domains/scroll-follow.js";
import { timeCursor } from "../controllers/page-cell-controller.js";
import { HISTORY, navigate } from "../controllers/route-controller.js";
import { currentSubjectState, dispatchSubjectEvent } from "../controllers/subject-controller.js";
import { SCOPE } from "../domains/current-subject.js";
import { INITIAL_SUBJECT } from "../machines/current-subject.js";
import { CHAT_VIEW_PARAM, SHU_TAG } from "../../domains/elements.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const SESSION = question("0.1.1");
const arrivedIn = (history: ShuActivityHistory) => history.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["chat-arrived"]));

/** The session is read back with its first `turns` turns. */
function readTurns(turns: number): void {
	dispatchConversationEvent({ type: "read", session: SESSION, turns: Array.from({ length: turns }, (_, at) => readBack(`0.1.${at + 1}`, at === 0 ? undefined : `0.1.${at}`)) });
}

/** A history mounted on a session of `turns` turns, as it begins to draw them. */
function mountedOn(turns: number): ShuActivityHistory {
	conversationState.set(CLOSED_CONVERSATION);
	dispatchConversationEvent({ type: "open", session: SESSION });
	readTurns(turns);
	const history = new ShuActivityHistory();
	document.body.replaceChildren(history);
	return history;
}

/** A history that has drawn a session of `turns` turns. */
async function aHistory(turns: number): Promise<ShuActivityHistory> {
	const history = mountedOn(turns);
	await history.updateComplete;
	return history;
}

/** A reader scrolls `history` up from its end, by any input: the scroller moves and raises its scroll event. */
function scrolledUp(history: ShuActivityHistory): void {
	history.scrollTop = -50;
	history.dispatchEvent(new Event("scroll"));
}

/** The turns actuality holds, as a session read states them. */
function alsoAsked(at: number): void {
	const turns = [...conversationState.get().turns.map((turn) => ({ ...turn, askId: turn.askId ?? "" })), readBack(`0.1.${at}`, `0.1.${at - 1}`)];
	dispatchConversationEvent({ type: "read", session: SESSION, turns });
}

/** The reader chooses the branch that ends at `turn`, to which their next question replies. */
const showsBranchOf = (turn: string) =>
	dispatchSubjectEvent({
		type: "activate",
		scope: SCOPE.actionsBar,
		entry: { record: { label: NOTE_LABEL, id: answer(turn) }, turn: question(turn), bundle: { patterns: [], accessLevel: Access.confidential } },
	});

/** The record of each question `history` shows, in order. */
const shownQuestions = (history: ShuActivityHistory) =>
	[...history.querySelectorAll<ShuChatMessage>(SHU_TAG.CHAT_MESSAGE)].flatMap(({ hidden, message }) => (hidden || message?.role !== "user" ? [] : [message.recordId]));

describe("the actions bar's history", () => {
	let teardown: () => void;
	beforeEach(() => {
		arriveAt("");
		teardown = setupShuTest().teardown;
		declareSpec({ types: [NOTE_LABEL] });
		timeCursor.set(null);
		currentSubjectState.set(INITIAL_SUBJECT);
	});

	it("doesn't state a place to return to while it follows the newest turn", async () => {
		const history = await aHistory(2);
		expect(arrivedIn(history)?.hidden, "a reader at the newest turn doesn't have a place to return to").toBe(true);
	});

	it("states the turns asked after a reader's place, and doesn't state one once they return to the newest", async () => {
		const history = await aHistory(2);
		scrolledUp(history);
		alsoAsked(3);
		await history.updateComplete;
		const control = arrivedIn(history);
		expect(control?.hidden, "a reader reading where they are is told a turn arrived").toBe(false);
		expect(control?.textContent, "one turn, counted as turns rather than messages").toBe(arrivedStatement(1));
		control?.click();
		await history.updateComplete;
		expect(arrivedIn(history)?.hidden, "and pressing it returns them to the newest").toBe(true);
		expect(history.scrollTop).toBe(0);
	});

	it("states the turns asked after the place the address opens it at, and shows the turns up to it", async () => {
		navigate({ [CHAT_VIEW_PARAM]: Date.parse(readBack("0.1.2").generatedAtTime) }, { history: HISTORY.replace });
		const history = await aHistory(3);
		expect(shownQuestions(history)).toEqual([question("0.1.1"), question("0.1.2")]);
		expect(arrivedIn(history)?.textContent, "a reader who opens a place, as a reload does, is told what was asked after it").toBe(arrivedStatement(1));
		arrivedIn(history)?.click();
		await history.updateComplete;
		expect(shownQuestions(history), "and pressing it shows it").toEqual([question("0.1.1"), question("0.1.2"), question("0.1.3")]);
		expect(arrivedIn(history)?.hidden).toBe(true);
	});

	it("holds the place of a reader who scrolls up while their question is in flight at that question, once its record states when it was sent", async () => {
		const history = await aHistory(1);
		dispatchConversationEvent({ type: "ask", prompt: "Explain the graph", patterns: [], session: SESSION, inReplyTo: SESSION, target: "openai:a-model" });
		dispatchConversationEvent({ type: "started" });
		dispatchConversationEvent({ type: "recorded", record: { label: NOTE_LABEL, id: question("0.1.2") } });
		await history.updateComplete;
		scrolledUp(history);
		dispatchConversationEvent({ type: "ended" });
		readTurns(2);
		await history.updateComplete;
		expect(arrivedIn(history)?.hidden, "the question the reader sent didn't arrive after their place").toBe(true);
		expect(
			[...history.querySelectorAll<HTMLElement>(SHU_TAG.CHAT_MESSAGE)].filter(({ hidden }) => hidden),
			"and stays shown",
		).toEqual([]);
		readTurns(3);
		await history.updateComplete;
		expect(arrivedIn(history)?.textContent, "a turn asked after it is stated").toBe(arrivedStatement(1));
	});

	it("holds the place at a question in flight where the reader shows another branch and scrolls up in it, before the question's record is read", async () => {
		const history = await aHistory(2);
		dispatchConversationEvent({ type: "ask", prompt: "Explain the first", patterns: [], session: SESSION, inReplyTo: SESSION, target: "openai:a-model" });
		dispatchConversationEvent({ type: "started" });
		dispatchConversationEvent({ type: "recorded", record: { label: NOTE_LABEL, id: question("0.1.3") } });
		showsBranchOf("0.1.2");
		scrolledUp(history);
		dispatchConversationEvent({ type: "ended" });
		dispatchConversationEvent({ type: "read", session: SESSION, turns: [readBack("0.1.1"), readBack("0.1.2", "0.1.1"), readBack("0.1.3", "0.1.1")] });
		await history.updateComplete;
		expect(arrivedIn(history)?.hidden, "the question the reader sent didn't arrive after their place").toBe(true);
		showsBranchOf("0.1.3");
		await history.updateComplete;
		expect(shownQuestions(history), "and its branch shows it").toEqual([question("0.1.1"), question("0.1.3")]);
	});

	it("states an entry appended after the place a reader holds, and none while it follows the newest", async () => {
		const history = await aHistory(1);
		history.append(document.createElement("div"));
		await history.updateComplete;
		expect(arrivedIn(history)?.hidden, "a reader at the newest entry is shown it").toBe(true);
		scrolledUp(history);
		const later = document.createElement("div");
		later.dataset.entryAt = String(Date.now() + 5000);
		history.append(later);
		await history.updateComplete;
		expect(arrivedIn(history)?.textContent, "and one who scrolled up is told").toBe(arrivedStatement(1));
	});

	it("returns to the newest and follows from there when the reader asks, after holding their place", async () => {
		const history = await aHistory(1);
		scrolledUp(history);
		history.followNewest();
		alsoAsked(2);
		await history.updateComplete;
		expect(history.scrollTop, "the newest turn is shown").toBe(0);
		expect(arrivedIn(history)?.hidden, "and the control stays hidden").toBe(true);
	});

	it("copies the questions and responses it shows, each with its record, and nothing where it shows none", async () => {
		navigate({ [CHAT_VIEW_PARAM]: Date.parse(readBack("0.1.1").generatedAtTime) }, { history: HISTORY.replace });
		const history = await aHistory(2);
		const copied = JSON.parse((await history.copied())?.text ?? "");
		expect(
			copied.items.map((item: Record<string, unknown>) => [item["@id"], item["@type"], item.role]),
			"the turn asked after the reader's place isn't shown, so it isn't copied",
		).toEqual([
			[question("0.1.1"), NOTE_LABEL, "user"],
			[answer("0.1.1"), NOTE_LABEL, "llm"],
		]);
		conversationState.set(CLOSED_CONVERSATION);
		expect(await new ShuActivityHistory().copied()).toBeNull();
	});

	afterEach(() => teardown());
});

describe("the actions bar's history of a long conversation", () => {
	const TURNS = 12;
	const ORDER = Array.from({ length: TURNS }, (_, at) => question(`0.1.${at + 1}`));
	let time: TManualClock;
	beforeEach(() => {
		arriveAt("");
		time = movedPageClock();
		// Each entry takes longer to draw than the history draws before the browser shows the page.
		let at = 0;
		time.clock.elapsed = () => (at += 20);
		onTestFinished(setupShuTest().teardown);
		declareSpec({ types: [NOTE_LABEL] });
		timeCursor.set(null);
		currentSubjectState.set(INITIAL_SUBJECT);
	});
	const waits = (history: ShuActivityHistory) => history.querySelector(SHU_TAG.WAITING)?.textContent ?? null;

	it.each(["as it is read", "as the bar opens on it again"])("shows its newest entry at once and states how many it shows, and then each older one above it, %s", async (when) => {
		const history = mountedOn(TURNS);
		await nextTask();
		if (when !== "as it is read") {
			history.remove();
			document.body.append(history);
			await nextTask();
		}
		expect(history.querySelectorAll(SHU_TAG.CHAT_MESSAGE), "one entry is drawn before the browser shows the page").toHaveLength(1);
		expect(history.querySelector<ShuChatMessage>(SHU_TAG.CHAT_MESSAGE)?.message?.recordId).toBe(answer(`0.1.${TURNS}`));
		expect(waits(history)).toContain(`1 of ${TURNS * 2}`);
		alsoAsked(TURNS + 1);
		await nextTask();
		expect(shownQuestions(history), "a turn asked meanwhile stands at the end").toEqual([question(`0.1.${TURNS + 1}`)]);
		for (let part = 1; part < TURNS * 2; part++) await time.turn();
		expect(shownQuestions(history)).toEqual([...ORDER, question(`0.1.${TURNS + 1}`)]);
		expect(waits(history), "nothing is left to draw").toBeNull();
	});
});
