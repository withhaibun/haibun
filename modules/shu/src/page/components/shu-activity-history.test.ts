// @vitest-environment jsdom
/**
 * The history follows the newest turn, holds a reader's place once they scroll away, and states what arrived after it
 * on a control that returns them to the newest.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { question, readBack } from "../ask/components/chat-pane.test-fake.js";
import { setupShuTest } from "../../test/setup.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { CLOSED_CONVERSATION, conversationState, dispatchConversationEvent } from "../ask/controllers/conversation-controller.js";
import { ShuActivityHistory } from "./shu-activity-history.js";
import { timeCursor } from "../controllers/page-cell-controller.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const SESSION = question("0.1.1");
const arrivedIn = (history: ShuActivityHistory) => history.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["chat-arrived"]));

/** The session is read back with its first `turns` turns. */
function readTurns(turns: number): void {
	dispatchConversationEvent({ type: "read", session: SESSION, turns: Array.from({ length: turns }, (_, at) => readBack(`0.1.${at + 1}`, at === 0 ? undefined : `0.1.${at}`)) });
}

/** A history mounted on a session of `turns` turns, with its own scroller standing in for a browser's. */
async function aHistory(turns: number): Promise<ShuActivityHistory> {
	conversationState.set(CLOSED_CONVERSATION);
	dispatchConversationEvent({ type: "open", session: SESSION });
	readTurns(turns);
	const history = new ShuActivityHistory();
	document.body.replaceChildren(history);
	await history.updateComplete;
	return history;
}

/** A reader scrolls `history` to `top`, by any input: the scroller moves and raises its scroll event. */
function scrolledTo(history: ShuActivityHistory, top: number): void {
	history.scrollTop = top;
	history.dispatchEvent(new Event("scroll"));
}

/** Gives `history` a scroller `clientHeight` tall that holds what `height` reads, standing in for a browser's layout. */
function withLayout(history: ShuActivityHistory, height: () => number, clientHeight = 100): void {
	Object.defineProperty(history, "scrollHeight", { get: height, configurable: true });
	Object.defineProperty(history, "clientHeight", { get: () => clientHeight, configurable: true });
}

/** The turns actuality holds, as a session read states them. */
function alsoAsked(at: number): void {
	const turns = [...conversationState.get().turns.map((turn) => ({ ...turn, askId: turn.askId ?? "" })), readBack(`0.1.${at}`, `0.1.${at - 1}`)];
	dispatchConversationEvent({ type: "read", session: SESSION, turns });
}

describe("the actions bar's history", () => {
	let teardown: () => void;
	beforeEach(() => {
		location.hash = "";
		teardown = setupShuTest().teardown;
		declareSpec({ types: [NOTE_LABEL] });
		timeCursor.set(null);
	});

	it("doesn't state a place to return to while it follows the newest turn", async () => {
		const history = await aHistory(2);
		expect(arrivedIn(history)?.hidden, "a reader at the newest turn doesn't have a place to return to").toBe(true);
	});

	it("states the turns asked after a reader's place, and doesn't state one once they return to the newest", async () => {
		const history = await aHistory(2);
		withLayout(history, () => 1000);
		scrolledTo(history, 50);
		alsoAsked(3);
		await history.updateComplete;
		const control = arrivedIn(history);
		expect(control?.hidden, "a reader reading where they are is told a turn arrived").toBe(false);
		expect(control?.textContent, "one turn, counted as turns rather than messages").toContain("1 turn");
		control?.click();
		await history.updateComplete;
		expect(arrivedIn(history)?.hidden, "and pressing it returns them to the newest").toBe(true);
	});

	it("tracks the latest position as a running turn streams text while following, and holds the reader's place once they scroll up", async () => {
		const history = await aHistory(1);
		let height = 200;
		withLayout(history, () => height);
		history.scrollTop = 100;

		dispatchConversationEvent({ type: "ask", prompt: "Explain the graph", patterns: [], session: SESSION, inReplyTo: SESSION, delegated: [] });
		dispatchConversationEvent({ type: "started" });
		height = 320;
		dispatchConversationEvent({ type: "text", piece: "First paragraph of the response.\n\n" });
		await history.updateComplete;
		expect(history.scrollTop, "streaming text while following pins scrollTop to scrollHeight").toBe(320);

		height = 460;
		dispatchConversationEvent({ type: "text", piece: "Second paragraph of the response." });
		await history.updateComplete;
		expect(history.scrollTop, "subsequent chunks keep scrollTop at the growing scrollHeight").toBe(460);

		scrolledTo(history, 120);
		height = 600;
		dispatchConversationEvent({ type: "text", piece: "\n\nThird paragraph after the reader scrolled up." });
		await history.updateComplete;
		expect(history.scrollTop, "streaming chunks leave scrollTop where the reader scrolled").toBe(120);
	});

	it("holds the place of a reader who scrolls up while their question is in flight at that question, once its record states when it was sent", async () => {
		const history = await aHistory(1);
		withLayout(history, () => 1000);
		dispatchConversationEvent({ type: "ask", prompt: "Explain the graph", patterns: [], session: SESSION, inReplyTo: SESSION, delegated: [] });
		dispatchConversationEvent({ type: "started" });
		dispatchConversationEvent({ type: "recorded", record: { label: NOTE_LABEL, id: question("0.1.2") } });
		await history.updateComplete;
		scrolledTo(history, 50);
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
		expect(arrivedIn(history)?.textContent, "a turn asked after it is stated").toContain("1 turn");
	});

	it("tracks appended step results while following and reports arrived entries when paused", async () => {
		const history = await aHistory(1);
		let height = 250;
		withLayout(history, () => height);
		history.scrollTop = 150;

		const stepEntry = document.createElement("div");
		height = 400;
		history.append(stepEntry);
		await history.updateComplete;
		expect(history.scrollTop, "appending a step caller while following scrolls to the new bottom").toBe(400);

		scrolledTo(history, 80);
		const laterStepEntry = document.createElement("div");
		laterStepEntry.dataset.entryAt = String(Date.now() + 5000);
		height = 550;
		history.append(laterStepEntry);
		await history.updateComplete;
		expect(history.scrollTop, "appending while paused preserves the reader's scroll position").toBe(80);
		expect(arrivedIn(history)?.hidden, "arrived control appears for the new entry").toBe(false);
	});

	it("keeps following after a wheel that leaves the view where it was, at the end or over a transcript too short to scroll", async () => {
		const history = await aHistory(1);
		let height = 80;
		withLayout(history, () => height);
		history.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
		history.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
		height = 400;
		alsoAsked(2);
		await history.updateComplete;
		expect(history.scrollTop, "the newest turn is shown").toBe(400);
		expect(arrivedIn(history)?.hidden, "and the control stays hidden").toBe(true);
	});

	it("keeps following where its own jump's scroll event arrives after the content grew under it", async () => {
		const history = await aHistory(1);
		let height = 300;
		withLayout(history, () => height);
		history.append(document.createElement("div"));
		height = 500;
		history.dispatchEvent(new Event("scroll"));
		alsoAsked(2);
		await history.updateComplete;
		expect(history.scrollTop, "the view still follows to the newest").toBe(500);
	});

	it("holds the reader's place after a scroll up by key or scrollbar, which doesn't raise a wheel event", async () => {
		const history = await aHistory(1);
		let height = 1000;
		withLayout(history, () => height);
		scrolledTo(history, 60);
		height = 1200;
		alsoAsked(2);
		await history.updateComplete;
		expect(history.scrollTop, "the reader's place is held").toBe(60);
		expect(arrivedIn(history)?.hidden, "and the turn that arrived is stated").toBe(false);
	});

	it("returns to the newest and follows from there when the reader asks, after holding their place", async () => {
		const history = await aHistory(1);
		let height = 1000;
		withLayout(history, () => height);
		scrolledTo(history, 60);
		history.followNewest();
		height = 1200;
		alsoAsked(2);
		await history.updateComplete;
		expect(history.scrollTop, "the newest turn is shown").toBe(1200);
		expect(arrivedIn(history)?.hidden, "and the control stays hidden").toBe(true);
	});

	afterEach(() => teardown());
});
