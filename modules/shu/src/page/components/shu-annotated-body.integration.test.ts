/**
 * An annotated body in a real browser: in a body wide enough, the notes' rail stands beside the text; in a narrow body the rail
 * follows the text, so the text keeps the body's width rather than wrapping beside a rail wider than it. Each needs a layout,
 * which only a browser computes.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { ANNOTATED_BODY_PAGE } from "../../test/annotated-body-routes.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "annotated-body-page-entry.ts");
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${ANNOTATED_BODY_PAGE.entry}"></script></head><body style="margin:0"></body></html>`;
const SHOWS_MS = 10_000;

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === ANNOTATED_BODY_PAGE.entry) res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 1000, height: 600 }, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	await opened.page.locator(targetSelector(SHU_TARGETS["annotation-card"])).waitFor({ timeout: SHOWS_MS });
}, 60_000);

afterAll(() => opened?.close());

/** The text's and the rail's boxes, in a body `px` wide. */
const boxesAt = async (px: number) => {
	await opened.page.locator(SHU_TAG.ANNOTATED_BODY).evaluate((body, width) => body.parentElement?.style.setProperty("width", `${width}px`), px);
	const [text, rail] = await Promise.all([
		opened.page.locator(targetSelector(SHU_TARGETS["annotated-content"])).boundingBox(),
		opened.page.locator(targetSelector(SHU_TARGETS["annotation-rail"])).boundingBox(),
	]);
	if (text === null || rail === null) throw new Error(`the body doesn't show its text and its rail: ${opened.failures()}`);
	return { text, rail };
};

test("stands the notes' rail beside the text in a wide body", async () => {
	const { text, rail } = await boxesAt(900);
	expect(rail.x, "the rail stands after the text").toBeGreaterThanOrEqual(text.x + text.width);
	expect(text.width).toBeGreaterThan(rail.width);
});

test("follows the text with the notes' rail in a narrow body, so the text keeps the body's width", async () => {
	const { text, rail } = await boxesAt(360);
	expect(rail.y, "the rail follows the text").toBeGreaterThanOrEqual(text.y + text.height);
	expect(text.width, "the text has the body's width").toBeGreaterThan(300);
});

test("keeps each note's card in the body's width with its passage marked, and scrolls the body in one region without a second vertical bar", async () => {
	const { text } = await boxesAt(360);
	const card = await opened.page.locator(targetSelector(SHU_TARGETS["annotation-card"])).first().boundingBox();
	if (card === null) throw new Error(`the body doesn't show its note: ${opened.failures()}`);
	expect(card.x, "the card starts inside the body").toBeGreaterThanOrEqual(text.x);
	expect(card.x + card.width, "the card ends inside the body").toBeLessThanOrEqual(text.x + text.width + 1);
	expect(await opened.page.locator(".r6o-annotation").count(), "the note's passage is marked in the text").toBeGreaterThan(0);
	const scrollers = await opened.page
		.locator(SHU_TAG.ANNOTATED_BODY)
		.evaluate((body) =>
			[body, ...body.querySelectorAll("*")]
				.filter((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowY))
				.map((el) => ({ barWidth: (el as HTMLElement).offsetWidth - el.clientWidth })),
		);
	expect(scrollers.length, "one region scrolls the body").toBeLessThanOrEqual(1);
	expect(
		scrollers.every((scroller) => scroller.barWidth === 0),
		"its own vertical bar is hidden, so the rail is the one control",
	).toBe(true);
});
