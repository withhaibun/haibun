/**
 * What a response was made of, laid out by a real browser: its context, its calls and its authority stand side by side as tabs on one line,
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

const ENTRY = "/message.js";
const PARTS = (["chat-context", "chat-calls", "turn-held"] as const).map((part) => targetSelector(SHU_TARGETS[part]));
let opened: TTestPage;

/** A response with each of its three parts, whose latest context line is longer than its tab. */
const RESPONSE = {
	id: "m1",
	role: "llm",
	text: "a response",
	status: "completed",
	context: ["the first line", "a line of what the turn sent ".repeat(20)],
	calls: [{ name: "GraphStepper-getIndividual", ok: true, record: { persistedAs: NOTE_LABEL, id: "call-1" }, performer: { persistedAs: NOTE_LABEL, id: "agent" } }],
	delegated: ["Read:private"],
	refused: [],
	decisions: [],
	spinnerStatus: "",
	spinnerVisible: false,
	spinnerSpinning: false,
	bundle: { patterns: [], accessLevel: "private" },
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

test("stand side by side on one line where the message is wide, each cut to its tab", async () => {
	const lines = await linesAt(1000);
	expect(new Set(lines.map(({ top }) => top)).size, "one line").toBe(1);
	expect(new Set(lines.map(({ height }) => height)).size, "of one height, though the latest of one is longer than its tab").toBe(1);
	for (const [at, { left }] of lines.entries()) if (at > 0) expect(left, "beside the one before it").toBeGreaterThanOrEqual(lines[at - 1]?.right ?? 0);
});

test("hold what the open one shows across the whole width, below every tab, and open one at a time", async () => {
	const [context, , authority] = await linesAt(1000);
	await opened.page.click(`${PARTS[0]} > summary`);
	await opened.page.click(`${PARTS[1]} > summary`);
	const openParts = await opened.page.evaluate((parts) => parts.map((part) => document.querySelector<HTMLDetailsElement>(part)?.open), PARTS);
	const list = await opened.page.locator(`${PARTS[1]} ol`).boundingBox();
	const lines = await linesAt(1000);
	await opened.page.click(`${PARTS[1]} > summary`);
	if (list === null || context === undefined || authority === undefined) throw new Error("the open calls aren't drawn");
	expect(openParts).toEqual([false, true, false]);
	expect(lines[0]?.top, "the tabs hold their place").toBe(context.top);
	expect(list.y).toBeGreaterThanOrEqual(context.top + context.height);
	expect(list.width, "wider than its own tab").toBeGreaterThan((authority.right - context.left) * 0.9);
});

test("stay side by side on one line where the message is narrow", async () => {
	const lines = await linesAt(360);
	expect(new Set(lines.map(({ top }) => top)).size).toBe(1);
});
