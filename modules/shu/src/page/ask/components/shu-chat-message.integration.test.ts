/**
 * What a response was made of, laid out by a real browser: its context, its calls and its authority stand side by side as disclosures on one line,
 * at most one is open, and what it holds takes the whole width below them.
 */
import { fileURLToPath } from "node:url";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { beforeAll, expect, test } from "vitest";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { SHU_TAG } from "../../../domains/elements.js";
import { builtEntry, openTestPage, type TTestPage } from "../../../test/test-page.js";
import { SHU_BASE, SHU_TOKENS } from "../../components/styles.js";
import { chatMessageStyles } from "./shu-chat-message.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const ENTRY = "/message.js";
const PARTS = (["chat-context", "chat-calls", "turn-held"] as const).map((part) => targetSelector(SHU_TARGETS[part]));
let opened: TTestPage;

/** A response with each of its three parts, whose latest context line is longer than its column. */
const RESPONSE = {
	id: "m1",
	turn: "turn-1",
	role: "llm",
	text: "a response",
	status: "completed",
	context: ["the first line", "a line of what the turn sent ".repeat(20)],
	calls: [{ name: "GraphStepper-getIndividual", ok: true, record: { persistedAs: NOTE_LABEL, id: "call-1" }, performer: { persistedAs: NOTE_LABEL, id: "agent" } }],
	needed: [{ step: "GraphStepper-createTyped", actions: ["Graph:write"], calledBy: ["GraphStepper-createTyped"], decided: false }],
	bundle: { patterns: [], accessLevel: Access.confidential },
	recordType: NOTE_LABEL,
};

beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("./shu-chat-message.ts", import.meta.url)));
	opened = await openTestPage(
		(url, response) => {
			if (url === "/")
				response
					.writeHead(200, { "content-type": MEDIA_TYPE.html })
					.end(`<style>${SHU_TOKENS}${SHU_BASE}${chatMessageStyles.cssText}</style><script type="module" src="${ENTRY}"></script><main></main>`);
			else if (url === ENTRY) response.writeHead(200, { "content-type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 1100, height: 800 }, deviceScaleFactor: 1 },
	);
	// The places are measured once drawn, and not while an opened part comes in.
	await opened.page.emulateMedia({ reducedMotion: "reduce" });
	await opened.page.goto(opened.url);
	await opened.page.waitForFunction((tag) => customElements.get(tag) !== undefined, SHU_TAG.CHAT_MESSAGE);
	await opened.page.evaluate(({ tag, message }) => document.querySelector("main")?.append(Object.assign(document.createElement(tag), { message })), {
		tag: SHU_TAG.CHAT_MESSAGE,
		message: RESPONSE,
	});
	await opened.page.waitForSelector(PARTS[0] ?? "");
	return () => opened.close();
}, 60_000);

/** The boxes of the parts' lines, at a width of the message. */
const linesAt = (width: number) =>
	opened.page.evaluate(
		({ parts, width }) => {
			const main = document.querySelector("main");
			if (main === null) throw new Error("the page holds no message");
			main.style.width = `${width}px`;
			return parts.map((part) => {
				const { top, left, right, height } = document.querySelector(`${part} > summary`)?.getBoundingClientRect() ?? new DOMRect();
				return { top, left, right, height };
			});
		},
		{ parts: PARTS, width },
	);

test("stand side by side on one line where the message is wide, each cut to its column", async () => {
	const lines = await linesAt(1000);
	expect(new Set(lines.map(({ top }) => top)).size, "one line").toBe(1);
	expect(new Set(lines.map(({ height }) => height)).size, "of one height, though the latest of one is longer than its column").toBe(1);
	for (const [at, { left }] of lines.entries()) if (at > 0) expect(left, "beside the one before it").toBeGreaterThanOrEqual(lines[at - 1]?.right ?? 0);
});

test("hold what the open one shows across the whole width, below every line, and open one at a time", async () => {
	const [context, , authority] = await linesAt(1000);
	await opened.page.click(`${PARTS[0]} > summary`);
	await opened.page.click(`${PARTS[1]} > summary`);
	const openParts = await opened.page.evaluate((parts) => parts.map((part) => document.querySelector<HTMLDetailsElement>(part)?.open), PARTS);
	const list = await opened.page.locator(`${PARTS[1]} ol`).boundingBox();
	const lines = await linesAt(1000);
	await opened.page.click(`${PARTS[1]} > summary`);
	if (list === null || context === undefined || authority === undefined) throw new Error("the open calls aren't drawn");
	expect(openParts).toEqual([false, true, false]);
	expect(lines[0]?.top, "the lines hold their place").toBe(context.top);
	expect(list.y).toBeGreaterThanOrEqual(context.top + context.height);
	expect(list.width, "wider than its own column").toBeGreaterThan((authority.right - context.left) * 0.9);
});

test("stay side by side on one line where the message is narrow", async () => {
	const lines = await linesAt(360);
	expect(new Set(lines.map(({ top }) => top)).size).toBe(1);
});

/** Whether each part is open, in the parts' order; a part the message doesn't hold is null. */
const openParts = (within = "main") =>
	opened.page.evaluate(({ parts, within }) => parts.map((part) => document.querySelector<HTMLDetailsElement>(`${within} ${part}`)?.open ?? null), { parts: PARTS, within });

/** Shows `message` in a new element appended to `<main>`, marked `mark`, after removing the elements `<main>` held. */
const shows = async (message: Record<string, unknown>, mark: string) => {
	await opened.page.evaluate(
		({ tag, message, mark }) => {
			const el = Object.assign(document.createElement(tag), { message });
			el.setAttribute("data-mark", mark);
			document.querySelector("main")?.replaceChildren(el);
		},
		{ tag: SHU_TAG.CHAT_MESSAGE, message, mark },
	);
	await opened.page.waitForSelector(`[data-mark="${mark}"] ${PARTS[0]}`);
};

test("open one at a time and hold their places where the message is narrow", async () => {
	const closed = await linesAt(360);
	await opened.page.click(`${PARTS[2]} > summary`);
	await opened.page.click(`${PARTS[0]} > summary`);
	expect(await openParts()).toEqual([true, false, false]);
	expect(await linesAt(360), "the lines hold their places while one is open").toEqual(closed);
	await opened.page.click(`${PARTS[0]} > summary`);
	expect(await openParts(), "a press on the open one closes it").toEqual([false, false, false]);
});

test("are operated from the keyboard as the browser operates a disclosure: Tab moves between their lines, Enter and Space open and close", async () => {
	await opened.page.focus(`${PARTS[0]} > summary`);
	await opened.page.keyboard.press("Enter");
	expect(await openParts()).toEqual([true, false, false]);
	await opened.page.keyboard.press("Enter");
	await opened.page.keyboard.press("Tab");
	expect(await opened.page.evaluate((part) => document.activeElement === document.querySelector(`${part} > summary`), PARTS[1]), "Tab reaches the next part's line").toBe(true);
	await opened.page.keyboard.press("Space");
	expect(await openParts()).toEqual([false, true, false]);
	await opened.page.keyboard.press("Space");
	expect(await openParts()).toEqual([false, false, false]);
});

test("are one group of the browser's disclosures to assistive technology, each stating whether it is open", async () => {
	await opened.page.click(`${PARTS[1]} > summary`);
	const names = await opened.page.evaluate((parts) => parts.map((part) => document.querySelector<HTMLDetailsElement>(part)?.name), PARTS);
	const tree = await opened.page.locator(".turn-parts").ariaSnapshot();
	const roles = await opened.page.locator(".turn-parts [role]").count();
	await opened.page.click(`${PARTS[1]} > summary`);
	expect(new Set(names).size, "one name, which the browser reads as one open at a time").toBe(1);
	expect(tree.match(/^- group/gm), "each part is the group a browser states a disclosure as").toHaveLength(PARTS.length);
	expect(roles, "no role is stated over the browser's own").toBe(0);
});

/** Presses the line of `part` and waits for the browser to state the change to the message, which it does in a later task. */
const pressed = (part: string | undefined) =>
	opened.page.evaluate((part) => {
		const details = document.querySelector<HTMLDetailsElement>(part ?? "");
		if (details === null) throw new Error(`the message doesn't hold ${part}`);
		return new Promise<void>((stated) => {
			details.addEventListener("toggle", () => stated(), { once: true });
			details.querySelector("summary")?.click();
		});
	}, part);

test("keep the part a reader opened after the message is removed and shown again", async () => {
	await pressed(PARTS[1]);
	await shows(RESPONSE, "again");
	expect(await openParts()).toEqual([false, true, false]);
	await pressed(PARTS[1]);
});

test("hold each part's place, and the open part, as another part arrives while the reply streams", async () => {
	const streaming = { ...RESPONSE, id: "m2", turn: "turn-2", status: "running", text: "", calls: [], needed: [] };
	await shows(streaming, "streaming");
	expect(await openParts()).toEqual([false, null, null]);
	await opened.page.click(`${PARTS[0]} > summary`);
	const [alone] = await linesAt(1000);
	await opened.page.evaluate(({ tag, message }) => Object.assign(document.querySelector(tag) ?? {}, { message }), {
		tag: SHU_TAG.CHAT_MESSAGE,
		message: { ...streaming, calls: RESPONSE.calls },
	});
	await opened.page.waitForSelector(PARTS[1] ?? "");
	const [context, calls] = await linesAt(1000);
	expect(await openParts(), "the open part stays open").toEqual([true, false, null]);
	expect(context, "the context's line holds its place").toEqual(alone);
	expect(calls?.left, "the calls' line is beside it").toBeGreaterThanOrEqual(context?.right ?? 0);
	await opened.page.evaluate(({ tag, message }) => Object.assign(document.querySelector(tag) ?? {}, { message }), {
		tag: SHU_TAG.CHAT_MESSAGE,
		message: { ...streaming, calls: RESPONSE.calls, needed: RESPONSE.needed },
	});
	await opened.page.waitForSelector(PARTS[2] ?? "");
	expect((await linesAt(1000)).slice(0, 2), "and both hold as the authority arrives").toEqual([context, calls]);
});
