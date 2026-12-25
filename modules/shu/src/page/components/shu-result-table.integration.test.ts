/**
 * A result table in a real browser: the rows scroll on the column's one rail, never on a second scroller beside it, and
 * where its columns don't fit, header and rows scroll sideways together with each header cell over its rows' cells. Each
 * needs a layout, which only a browser computes.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { RESULT_TABLE_PAGE } from "../../test/result-table-routes.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "result-table-page-entry.ts");
/** The page: the table fills a box of a fixed size, as a table fills its column. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${RESULT_TABLE_PAGE.entry}"></script></head>
<body style="margin:0;display:flex;flex-direction:column;width:600px;height:400px"></body></html>`;
/** How long the page has to start, and the table to show its rows. */
const SHOWS_MS = 10_000;

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === RESULT_TABLE_PAGE.entry) res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	await opened.page.waitForFunction((call) => call in globalThis, RESULT_TABLE_PAGE.showFields, { timeout: SHOWS_MS });
	return () => opened.close();
}, 60_000);

/** Shows rows of `fields` fields, and reads the table's layout once its rows are drawn and laid out. The rows are in the document before the virtualizer has laid
 *  them out, and a read then sees a transient scroll height, so the read waits until the area's extent and its count of rows are the same for three frames. The
 *  virtualizer's `layoutComplete` doesn't state this: it resolves at the next layout, so read after the layout ended it never resolves. */
const layoutWith = async (fields: number) => {
	await opened.page.evaluate(
		({ call, fields }) => {
			const show: unknown = Reflect.get(globalThis, call);
			if (typeof show !== "function") throw new Error(`the page doesn't state ${call}`);
			return show(fields);
		},
		{ call: RESULT_TABLE_PAGE.showFields, fields },
	);
	await opened.page.waitForFunction((n) => document.querySelector("shu-result-table")?.shadowRoot?.querySelector(".clickable-row")?.children.length === n, fields, {
		timeout: SHOWS_MS,
	});
	return opened.page.evaluate(async () => {
		const root = document.querySelector("shu-result-table")?.shadowRoot;
		const area = root?.querySelector(".results-area");
		if (!root || !area) throw new Error("the page doesn't hold a result table with its area");
		const extent = () => `${area.scrollWidth}x${area.scrollHeight} ${root.querySelectorAll(".clickable-row").length}`;
		for (let [held, frames] = [extent(), 0]; frames < 3; ) {
			await new Promise((frame) => requestAnimationFrame(frame));
			[held, frames] = extent() === held ? [held, frames + 1] : [extent(), 0];
		}
		const lefts = (cells: Iterable<Element>) => [...cells].map((cell) => Math.round(cell.getBoundingClientRect().left));
		const scrollers = [...root.querySelectorAll("*")].filter((el) => el.localName !== "lit-virtualizer" && /auto|scroll/.test(getComputedStyle(el).overflowY));
		return {
			scrollsSideways: area.scrollWidth > area.clientWidth,
			scrollsDown: area.scrollHeight > area.clientHeight,
			verticalScrollers: scrollers.map((el) => el.className || el.localName),
			headerLefts: lefts(root.querySelectorAll(".grid-header > .th")),
			rowLefts: lefts(root.querySelector(".clickable-row")?.children ?? []),
		};
	});
};

test("where its columns fit, the table doesn't scroll sideways and its rows scroll only on the rail", { timeout: 2 * SHOWS_MS }, async () => {
	const layout = await layoutWith(3);
	expect(layout).toMatchObject({ scrollsSideways: false, scrollsDown: false, verticalScrollers: [] });
	expect(layout.rowLefts).toEqual(layout.headerLefts);
	expect(opened.pageErrors).toEqual([]);
});

test("where its columns don't fit, header and rows scroll sideways together, and only the rail scrolls down", { timeout: 2 * SHOWS_MS }, async () => {
	const layout = await layoutWith(13);
	expect(layout).toMatchObject({ scrollsSideways: true, scrollsDown: false, verticalScrollers: [] });
	expect(layout.rowLefts).toEqual(layout.headerLefts);
	expect(opened.pageErrors).toEqual([]);
});

test("a press on the total reaches its link, which opens what the rows count", { timeout: 2 * SHOWS_MS }, async () => {
	await layoutWith(3);
	const reached = await opened.page.evaluate(() => {
		const root = document.querySelector("shu-result-table")?.shadowRoot;
		const link = root?.querySelector(".result-total [href]");
		if (!root || !link) throw new Error("the table doesn't show its total as a link");
		const box = link.getBoundingClientRect();
		const hit = root.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		return hit !== null && (hit === link || link.contains(hit));
	});
	expect(reached).toBe(true);
	expect(opened.pageErrors).toEqual([]);
});

test("the total lies beside the rows and their rail, over none of them", { timeout: 2 * SHOWS_MS }, async () => {
	await layoutWith(3);
	const [total, rows] = await opened.page.evaluate(() => {
		const root = document.querySelector("shu-result-table")?.shadowRoot;
		return [".result-total", "shu-virtual-column"].map((shown) => {
			const box = root?.querySelector(shown)?.getBoundingClientRect();
			if (box === undefined) throw new Error(`the table doesn't show ${shown}`);
			return { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) };
		});
	});
	expect(total?.height).toBeGreaterThan(0);
	expect(total?.top, "the total starts where the rows end").toBeGreaterThanOrEqual(rows?.bottom ?? Number.POSITIVE_INFINITY);
	expect(opened.pageErrors).toEqual([]);
});
