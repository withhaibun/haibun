/**
 * A column whose first row is a markdown body longer than the viewport and whose rows after it are cards: each card starts
 * below the body's end, not over it, though the body's markdown loads after the column first measures its rows. Each needs a
 * layout, which only a browser computes.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { OVERLAP_PAGE } from "../../test/overlap-routes.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "overlap-page-entry.ts");
/** The page: the column fills a box of a fixed size, as a column fills its pane. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${OVERLAP_PAGE.entry}"></script></head>
<body style="margin:0;display:flex;flex-direction:column;width:600px;height:400px"></body></html>`;
/** How long the page has to start and the body's markdown to render. */
const SHOWS_MS = 10_000;

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === OVERLAP_PAGE.entry) res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	// Scroll to the bottom before the body's markdown arrives, so the cards render at the positions the empty body gave them.
	await opened.page.evaluate(() => {
		const virt = document.querySelector("shu-virtual-column")?.querySelector("lit-virtualizer");
		if (virt !== null && virt !== undefined) virt.scrollTop = virt.scrollHeight;
	});
	await opened.page.waitForFunction((call) => call in globalThis, OVERLAP_PAGE.rects, { timeout: SHOWS_MS });
	await opened.page.waitForFunction(() => (document.querySelector("shu-markdown")?.shadowRoot?.textContent ?? "").includes("Paragraph 59"), undefined, { timeout: SHOWS_MS });
}, 60_000);

afterAll(() => opened?.close());

test(
	"each card starts below the body's end, though the body grew after the column measured it",
	async () => {
		const seen = await opened.page.evaluate(async (call) => {
			const virt = document.querySelector("shu-virtual-column")?.querySelector("lit-virtualizer");
			if (virt == null) throw new Error("the column holds no virtualizer");
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			const read = (globalThis as unknown as Record<string, (() => { top: number; bottom: number; height: number }[]) | undefined>)[call];
			if (read == null) throw new Error("the page holds no reader of the rows");
			const atTop = read();
			virt.scrollTop = Math.max(0, virt.scrollHeight - 300);
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			return { scrollHeight: virt.scrollHeight, atTop, rects: read() };
		}, OVERLAP_PAGE.rects);
		// Before any scroll: a card the column renders at the top stays at the height the empty body gave it, above the body's
		// end, unless the row that grew was measured again.
		const bodyAtTop = seen.atTop.find((r) => r.height > 400);
		expect(bodyAtTop, "the body renders longer than the viewport").toBeDefined();
		for (const card of seen.atTop.filter((r) => r !== bodyAtTop)) expect(card.top, "a card starts below the body's end").toBeGreaterThanOrEqual((bodyAtTop?.bottom ?? 0) - 1);
		const body = seen.rects.find((r) => r.height > 400);
		expect(body, `the body renders longer than the viewport (scrollHeight ${seen.scrollHeight}, rows ${seen.rects.length})`).toBeDefined();
		const cards = seen.rects.filter((r) => r !== body);
		expect(cards.length, "the cards render below the body").toBeGreaterThan(0);
		const end = body?.bottom ?? 0;
		for (const card of cards) expect(card.top, "a card starts below the body's end").toBeGreaterThanOrEqual(end - 1);
	},
	SHOWS_MS,
);
