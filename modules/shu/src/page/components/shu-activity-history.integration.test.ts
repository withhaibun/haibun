/**
 * The actions bar's history in a real browser, whose layout decides what a reader sees: the history shows its newest entry while entries arrive, are
 * drawn late and are replaced, and while its box changes, as docking the bar changes it. A reader who scrolls up keeps their place while an
 * entry above it grows, and is told what arrived.
 */
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { beforeEach, expect, test, vi } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { CHAT_VIEW_PARAM, SHU_TAG } from "../../domains/elements.js";
import { ACTIVITY_HISTORY_PAGE } from "../../test/activity-history-routes.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { arrivedStatement } from "../domains/scroll-follow.js";
import type { ShuActivityHistory } from "./shu-activity-history.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "activity-history-page-entry.ts");
/** The page's body is the history's box: wide and short, as the bar docks along the bottom of a page. */
const DOCKED = { width: 1200, height: 320 };
/** The box of the bar placed as a column among the page's others. */
const COLUMN = { width: 220, height: 840 };
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${ACTIVITY_HISTORY_PAGE.entry}"></script></head>
<body style="margin:0;display:flex;flex-direction:column;width:${DOCKED.width}px;height:${DOCKED.height}px"></body></html>`;
const STARTS_MS = 10_000;
const TEST_MS = 60_000;
/** A text long enough that a narrow box wraps it over many more lines than a wide one. */
const LONG = "A reply that carries what the question was sent, over several lines of a wide box and many more of a narrow one. ".repeat(12);

let opened: TTestPage;

beforeEach(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === ACTIVITY_HISTORY_PAGE.entry) res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
	);
	await opens();
	return () => opened.close();
}, TEST_MS);

/** Opens the page at `address` with twelve entries in its history. */
async function opens(address = ""): Promise<void> {
	await opened.page.goto("about:blank");
	await opened.page.goto(`${opened.url}${address}`);
	await opened.page.waitForFunction((call) => call in globalThis, ACTIVITY_HISTORY_PAGE.appendEntry, { timeout: STARTS_MS });
	for (let entries = 0; entries < 12; entries++) await append(LONG);
}

/** Waits for the frames in which the browser lays out a change, reports it to the history, and raises the scroll events it causes. */
const drawn = () => opened.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
/** Appends an entry of `text`, or of a part a reader opens to read the text, and waits until it is drawn. */
async function append(text: string, { opensAs }: { opensAs?: string } = {}): Promise<void> {
	const markup = opensAs === undefined ? `<p>${text}</p>` : `<details><summary>${opensAs}</summary><p>${text}</p></details>`;
	await opened.page.evaluate(({ call, entry }) => (globalThis as unknown as Record<string, (markup: string) => void>)[call]?.(entry), {
		call: ACTIVITY_HISTORY_PAGE.appendEntry,
		entry: markup,
	});
	await drawn();
}
/** Gives the history's box another size. */
async function boxed({ width, height }: { width: number; height: number }): Promise<void> {
	await opened.page.evaluate((box) => Object.assign(document.body.style, { width: `${box.width}px`, height: `${box.height}px` }), { width, height });
	await drawn();
}
/** Draws a longer text in the entry at `at`, as a view that draws its content late does. */
async function grows(at: number): Promise<void> {
	await opened.page.evaluate(({ nth, text }) => document.querySelectorAll("p")[nth]?.replaceChildren(text), { nth: at, text: LONG.repeat(6) });
	await drawn();
}
/** Draws less in the entry at `at` and then more again before the next frame, with the page laid out between them, as a view that reads a size while
 *  another draws again does. The browser keeps the scroll within the shorter content, and reports that scroll in the next frame. */
async function redraws(at: number): Promise<void> {
	await opened.page.evaluate(
		({ nth, text, history }) => {
			const entry = document.querySelectorAll("p")[nth];
			entry?.replaceChildren();
			document.querySelector(history)?.getBoundingClientRect();
			entry?.replaceChildren(text);
		},
		{ nth: at, text: LONG.repeat(6), history: SHU_TAG.ACTIVITY_HISTORY },
	);
	await drawn();
}
/** Replaces the newest entry by one of `text` before the next frame, with the page laid out between them, as a question in flight is replaced by its record
 *  while another view reads a size. */
async function replacesNewest(text: string): Promise<void> {
	await opened.page.evaluate(
		({ call, history, entry }) => {
			[...document.querySelectorAll("section")].at(-1)?.remove();
			document.querySelector(history)?.getBoundingClientRect();
			(globalThis as unknown as Record<string, (markup: string) => void>)[call]?.(entry);
		},
		{ call: ACTIVITY_HISTORY_PAGE.appendEntry, history: SHU_TAG.ACTIVITY_HISTORY, entry: `<p>${text}</p>` },
	);
	await drawn();
}
/** Sends the reader's question before the next frame: the history returns to its newest entry, the bar gives it a taller box, and the question is appended. */
async function asks(text: string): Promise<void> {
	await opened.page.evaluate(
		({ call, history, entry, height }) => {
			const view = document.querySelector<ShuActivityHistory>(history);
			view?.followNewest();
			document.body.style.height = `${height}px`;
			view?.getBoundingClientRect();
			(globalThis as unknown as Record<string, (markup: string) => void>)[call]?.(entry);
		},
		{ call: ACTIVITY_HISTORY_PAGE.appendEntry, history: SHU_TAG.ACTIVITY_HISTORY, entry: `<p>${text}</p>`, height: DOCKED.height + 32 },
	);
	await drawn();
}
/** Shows or hides the page's body, as closing the bar hides its history. */
async function shows(shown: boolean): Promise<void> {
	await opened.page.evaluate((display) => Object.assign(document.body.style, { display }), shown ? "flex" : "none");
	await drawn();
}
/** Turns the reader's wheel over the history by `by` pixels, up where it is less than zero, and waits until the scroll it causes is drawn. */
async function wheels(by: number): Promise<void> {
	const before = (await stands()).below;
	await opened.page.mouse.move(DOCKED.width / 2, DOCKED.height / 2);
	await opened.page.mouse.wheel(0, by);
	await vi.waitFor(async () => expect((await stands()).below, "the reader's wheel scrolls the history").not.toBe(before), { timeout: STARTS_MS });
	await drawn();
}
/** How far down the page the entry at `at` starts. */
const placeOf = (at: number) => opened.page.evaluate((nth) => Math.round(document.querySelectorAll("section")[nth]?.getBoundingClientRect().top ?? Number.NaN), at);
/** How many pixels of the newest entry are below what the history shows, and what its control states, which is empty while it follows. */
const stands = () =>
	opened.page.evaluate(
		({ history, control }) => {
			const newest = [...document.querySelectorAll("section")].at(-1);
			const view = document.querySelector(history);
			if (newest === undefined || view === null) throw new Error("the page doesn't hold the history and an entry");
			return { below: Math.max(0, Math.round(newest.getBoundingClientRect().bottom - view.getBoundingClientRect().bottom)), arrived: document.querySelector(control)?.textContent };
		},
		{ history: SHU_TAG.ACTIVITY_HISTORY, control: targetSelector(SHU_TARGETS["chat-arrived"]) },
	);
/** The history shows its newest entry to its end, and states nothing. */
const FOLLOWS = { below: 0, arrived: "" };

test("follows its newest entry as its box becomes a column and docks again", { timeout: TEST_MS }, async () => {
	for (const box of [COLUMN, DOCKED]) {
		await boxed(box);
		expect(await stands(), "the end is still shown in the changed box").toEqual(FOLLOWS);
		await append(LONG);
		expect(await stands(), "and the next entry is shown rather than stated as arrived").toEqual(FOLLOWS);
	}
});

test("follows its newest entry as an entry above it and the newest itself are drawn late", { timeout: TEST_MS }, async () => {
	for (const at of [9, 11]) {
		await grows(at);
		expect(await stands(), "the end is still shown").toEqual(FOLLOWS);
	}
	await append(LONG);
	expect(await stands(), "and the next entry is shown rather than stated as arrived").toEqual(FOLLOWS);
});

test("follows its newest entry as an entry draws less and then more than it held", { timeout: TEST_MS }, async () => {
	for (const at of [9, 11]) {
		await redraws(at);
		expect(await stands(), "the scroll the browser moved isn't the reader's").toEqual(FOLLOWS);
	}
	await append(LONG);
	expect(await stands(), "and the next entry is shown rather than stated as arrived").toEqual(FOLLOWS);
});

test("follows its newest entry as a question in flight is replaced by its record", { timeout: TEST_MS }, async () => {
	await replacesNewest(`${LONG} The record states when it was sent, and offers what its reader can do with it.`.repeat(2));
	expect(await stands(), "the scroll the browser moved isn't the reader's").toEqual(FOLLOWS);
	await append(LONG);
	expect(await stands(), "and the next entry is shown rather than stated as arrived").toEqual(FOLLOWS);
});

test("follows the question its reader sends as the bar gives it a taller box", { timeout: TEST_MS }, async () => {
	await asks(LONG);
	expect(await stands(), "the question is shown").toEqual(FOLLOWS);
	await append(LONG);
	expect(await stands(), "and its reply is shown rather than stated as arrived").toEqual(FOLLOWS);
});

test("follows its newest entry where entries arrive and are drawn while it is hidden", { timeout: TEST_MS }, async () => {
	await shows(false);
	await append(LONG);
	await grows(9);
	await shows(true);
	expect(await stands(), "the end is shown once it is").toEqual(FOLLOWS);
	await append(LONG);
	expect(await stands(), "and the next entry is shown rather than stated as arrived").toEqual(FOLLOWS);
});

test("shows the end of what it holds where the address opens it at a place, and states what arrived after it", { timeout: TEST_MS }, async () => {
	await opens(`#${CHAT_VIEW_PARAM}=1`);
	const { below, arrived } = await stands();
	expect(below, "the end is shown").toBe(0);
	expect(arrived, "with the entries made after the place").toBe(arrivedStatement(12));
});

test("holds the place of a reader who scrolls up while an entry above it grows, states what arrives, and follows again from the end", { timeout: TEST_MS }, async () => {
	await wheels(-DOCKED.height * 2);
	const reading = await placeOf(8);
	await grows(1);
	expect(await placeOf(8), "the entry the reader reads stays where it was").toBe(reading);
	await append(LONG);
	expect((await stands()).arrived, "and the entry that arrived is stated").toBe(arrivedStatement(1));
	expect(await placeOf(8)).toBe(reading);
	const { below } = await stands();
	await wheels(below + DOCKED.height);
	expect(await stands(), "a wheel down to the end returns to it").toEqual(FOLLOWS);
	await append(LONG);
	expect(await stands()).toEqual(FOLLOWS);
});

test("follows again where a reader scrolls up and back to the end it followed", { timeout: TEST_MS }, async () => {
	await wheels(-DOCKED.height);
	await wheels(DOCKED.height * 2);
	await append(LONG);
	expect(await stands()).toEqual(FOLLOWS);
});

test("lets a reader scroll up while the newest entry's text streams", { timeout: TEST_MS }, async () => {
	const streamed = opened.page.evaluate(async () => {
		const newest = [...document.querySelectorAll("p")].at(-1);
		for (let piece = 0; piece < 90; piece++) {
			newest?.append("another line of the reply as it streams, long enough to wrap onto a line of its own in a wide box as well as in a narrow one. ");
			await new Promise(requestAnimationFrame);
		}
	});
	const reading = await placeOf(10);
	await wheels(-60);
	const held = await placeOf(10);
	expect(held, "the entries move down as the reader scrolls up").toBeGreaterThan(reading - DOCKED.height);
	await streamed;
	await drawn();
	expect(await placeOf(10), "and stay where the reader left them").toBeGreaterThanOrEqual(held);
	expect((await stands()).below, "while the reply streams on beneath").toBeGreaterThan(60);
});

test("shows a reader what they open in the newest entry from its start, and states what arrives", { timeout: TEST_MS }, async () => {
	await append(LONG.repeat(6), { opensAs: "Context" });
	await opened.page.click("summary");
	await drawn();
	expect(await placeOf(12), "what the reader pressed is shown, with what it opens beneath").toBe(0);
	await append(LONG);
	expect((await stands()).arrived, "and the entry that arrived is stated").toBe(arrivedStatement(1));
	await opened.page.click(targetSelector(SHU_TARGETS["chat-arrived"]));
	await drawn();
	expect(await stands(), "whose press returns to the end").toEqual(FOLLOWS);
});

test("follows on where what a reader opens fits above the end", { timeout: TEST_MS }, async () => {
	await append("A short part.", { opensAs: "Context" });
	await opened.page.click("summary");
	await drawn();
	expect(await stands(), "what the reader opened is shown to its end").toEqual(FOLLOWS);
	await append(LONG);
	expect(await stands()).toEqual(FOLLOWS);
});
