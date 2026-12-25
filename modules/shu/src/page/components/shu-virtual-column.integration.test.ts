/**
 * A following column in a real browser, over rows a test appends: the rail states the column's end as rows arrive, also
 * where rows that don't take room follow its last row; a row a reader presses stays under the pointer while rows arrive,
 * so the press's click reaches it; a record a reader reads stays where it is as records arrive before it; and the column leaves the document while its virtualizer lays out rows without an
 * error. Each needs a layout, which only a browser computes.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RAIL_POSITION_MAX } from "../derivations/rail.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { VIRTUAL_COLUMN_PAGE, type TReturned } from "../../test/virtual-column-routes.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "virtual-column-page-entry.ts");
/** The page: the column fills a box of a fixed size, as a column fills its pane. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${VIRTUAL_COLUMN_PAGE.entry}"></script></head>
<body style="margin:0;display:flex;flex-direction:column;width:600px;height:400px"></body></html>`;
/** How long the page has to start, and the column to show the rows a step appends. */
const SHOWS_MS = 10_000;
/** How long a test of a few appends has, each within SHOWS_MS. */
const TEST_MS = 4 * SHOWS_MS;

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === VIRTUAL_COLUMN_PAGE.entry) res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	await opened.page.waitForFunction((call) => call in globalThis, VIRTUAL_COLUMN_PAGE.appendRows, { timeout: SHOWS_MS });
	return () => opened.close();
}, 60_000);

/** Appends rows to the column, each true where it shows content. */
const append = (shows: boolean[]) =>
	opened.page.evaluate(({ call, more }) => (globalThis as unknown as Record<string, (rows: boolean[]) => void>)[call]?.(more), {
		call: VIRTUAL_COLUMN_PAGE.appendRows,
		more: shows,
	});
/** Waits until the rail states the position `at`, which it states to assistive technology. */
const railAt = (at: number) =>
	opened.page.waitForFunction(
		(position) => document.querySelector("shu-scrollbar")?.shadowRoot?.querySelector('[role="scrollbar"]')?.getAttribute("aria-valuenow") === String(position),
		at,
		{ timeout: SHOWS_MS },
	);
/** Appends rows to the column and waits until it has taken them in: the virtualizer reports the items it took as a changed range,
 *  then lays them out, then the column's update and the frames after them draw what the column did with them. The virtualizer
 *  creates its layout's promise when it is read and resolves it only by a layout under way, so it is read as the range is
 *  reported, as the column reads it; read after that layout ends, the promise doesn't settle. */
const appendTakenIn = (shows: boolean[]) =>
	opened.page.evaluate(
		async ({ call, more }) => {
			const virtualizer = document.querySelector("lit-virtualizer") as (Element & { layoutComplete: Promise<void> }) | null;
			const column = document.querySelector("shu-virtual-column") as (Element & { updateComplete: Promise<boolean> }) | null;
			if (virtualizer === null || column === null) throw new Error("the page doesn't hold a column with its virtualizer");
			const laidOut = new Promise<void>((done) => virtualizer.addEventListener("rangeChanged", () => done(virtualizer.layoutComplete), { once: true }));
			(globalThis as unknown as Record<string, (rows: boolean[]) => void>)[call]?.(more);
			await laidOut;
			await column.updateComplete;
			await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
		},
		{ call: VIRTUAL_COLUMN_PAGE.appendRows, more: shows },
	);

test("states its end on the rail as rows that show content arrive, and as rows that don't take room arrive after them", { timeout: TEST_MS }, async () => {
	await append(Array.from({ length: 100 }, () => true));
	await railAt(RAIL_POSITION_MAX);
	await append([true]);
	await railAt(RAIL_POSITION_MAX);
	await append([false, false, false]);
	await railAt(RAIL_POSITION_MAX);
	expect(opened.pageErrors).toEqual([]);
});

test("keeps a pressed row under the pointer while rows arrive, so the press's click reaches the row", { timeout: TEST_MS }, async () => {
	await append(Array.from({ length: 20 }, () => true));
	await railAt(RAIL_POSITION_MAX);
	const pressed = await opened.page.evaluate(() => {
		const rows = [...document.querySelectorAll("lit-virtualizer > div")].filter((row) => row.textContent !== "");
		const row = rows[rows.length - 2];
		const box = row?.getBoundingClientRect();
		return row === undefined || box === undefined ? undefined : { text: String(row.textContent), x: box.left + box.width / 2, y: box.top + box.height / 2 };
	});
	if (pressed === undefined) throw new Error(`the column doesn't render a row to press. ${opened.failures()}`);
	await opened.page.mouse.move(pressed.x, pressed.y);
	await opened.page.mouse.down();
	await appendTakenIn(Array.from({ length: 5 }, () => true));
	await opened.page.mouse.up();
	expect(await opened.page.evaluate((key) => (globalThis as unknown as Record<string, string[]>)[key], VIRTUAL_COLUMN_PAGE.clicked)).toEqual([pressed.text]);
});

test("leaves the document while its virtualizer lays out rows it took, without an error on the page", { timeout: TEST_MS }, async () => {
	const returned = opened.page.evaluate(async () => {
		const column = document.querySelector("shu-virtual-column");
		if (column === null) throw new Error("the page doesn't hold a column");
		// The column's own listener reads the virtualizer's pending layout first, and this one takes the column out before it settles.
		await new Promise((left) => column.querySelector("lit-virtualizer")?.addEventListener("rangeChanged", () => left(column.remove()), { once: true }));
		await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
		document.body.append(column);
	});
	await append([true]);
	await returned;
	expect(opened.pageErrors).toEqual([]);
});

/** The height of the box the column fills, as PAGE states it. */
const BOX_PX = 400;
/** The first row a column of `rows` rows of the height `px` shows at its end. */
const firstAtEnd = (rows: number, px: number): number => rows - BOX_PX / px;
/** Mounts a column whose pane returns the reader to a row of it. */
const returnTo = (to: TReturned) =>
	opened.page.evaluate(({ call, stated }) => (globalThis as unknown as Record<string, (to: TReturned) => void>)[call]?.(stated), {
		call: VIRTUAL_COLUMN_PAGE.returnTo,
		stated: to,
	});
/** Lets each read of the column end. */
const endReads = () => opened.page.evaluate((call) => (globalThis as unknown as Record<string, () => void>)[call]?.(), VIRTUAL_COLUMN_PAGE.endReads);
/** Waits until the first row the column shows is one from `from` to `to`, at the height of a row read or not. */
const firstRowShown = (px: number, from: number, to = from) =>
	opened.page.waitForFunction(
		({ least, most, height }) => {
			const scroller = document.querySelector("lit-virtualizer");
			const top = scroller?.getBoundingClientRect().top ?? 0;
			const shown = [...(scroller?.children ?? [])].map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => box.bottom > top + 1);
			const [first] = shown.sort((a, b) => a.box.top - b.box.top);
			const row = Number(first?.el.textContent);
			return row >= least && row <= most && first?.box.height === height;
		},
		{ least: from, most: to, height: px },
		{ timeout: SHOWS_MS },
	);

test.each([
	{ rows: 53, row: firstAtEnd(53, VIRTUAL_COLUMN_PAGE.rowPx) },
	{ rows: 400, row: 200 },
])("returns the reader to row $row of $rows, though a row is higher once it is read", { timeout: TEST_MS }, async (returned) => {
	await returnTo(returned);
	await firstRowShown(VIRTUAL_COLUMN_PAGE.unreadPx, Math.min(returned.row, firstAtEnd(returned.rows, VIRTUAL_COLUMN_PAGE.unreadPx)));
	await endReads();
	await firstRowShown(VIRTUAL_COLUMN_PAGE.rowPx, returned.row);
	expect(opened.pageErrors).toEqual([]);
});

test("takes a reader who presses Home to the first row and End to the last, and holds them there as rows are read", { timeout: TEST_MS }, async () => {
	const returned: TReturned = { rows: 400, row: 200 };
	const { rowPx, unreadPx } = VIRTUAL_COLUMN_PAGE;
	for (const [key, first] of [
		["Home", () => 0],
		["End", (px: number) => firstAtEnd(returned.rows, px)],
	] as const) {
		await returnTo(returned);
		const scroller = opened.page.locator("lit-virtualizer");
		await scroller.evaluate((el) => el.setAttribute("tabindex", "0"));
		await firstRowShown(unreadPx, returned.row);
		await scroller.press(key);
		await firstRowShown(unreadPx, first(unreadPx));
		await endReads();
		await firstRowShown(rowPx, first(rowPx));
	}
	expect(opened.pageErrors).toEqual([]);
});

test("doesn't take a reader who moves by the keyboard back to the row they were returned to, as rows are read", { timeout: TEST_MS }, async () => {
	const returned: TReturned = { rows: 400, row: 200 };
	await returnTo(returned);
	const scroller = opened.page.locator("lit-virtualizer");
	await scroller.evaluate((el) => el.setAttribute("tabindex", "0"));
	await firstRowShown(VIRTUAL_COLUMN_PAGE.unreadPx, returned.row);
	await scroller.press("Home");
	await firstRowShown(VIRTUAL_COLUMN_PAGE.unreadPx, 0, returned.row / 2);
	await endReads();
	await firstRowShown(VIRTUAL_COLUMN_PAGE.rowPx, 0, returned.row / 2);
	expect(opened.pageErrors).toEqual([]);
});

/** Calls the page's `name` with `stated`. */
const onPage = (name: string, stated: unknown) =>
	opened.page.evaluate(({ call, given }) => (globalThis as unknown as Record<string, (given: unknown) => void>)[call]?.(given), { call: name, given: stated });
/** Waits until the column lists `rows` rows and the record `record` is the first it shows, its top `from` pixels from the column's. */
const recordShown = (record: number, rows: number, from: number) =>
	opened.page.waitForFunction(
		({ read, listed, above }) => {
			const scroller = document.querySelector("lit-virtualizer");
			const top = scroller?.getBoundingClientRect().top ?? 0;
			const first = [...(scroller?.children ?? [])]
				.map((el) => ({ el, box: el.getBoundingClientRect() }))
				.filter(({ box }) => box.bottom > top + 1)
				.sort((a, b) => a.box.top - b.box.top)[0];
			const held = (scroller as unknown as { items: unknown[] } | null)?.items.length;
			return held === listed && first?.el.textContent === String(read) && Math.abs(first.box.top - top - above) < 1;
		},
		{ read: record, listed: rows, above: from },
		{ timeout: SHOWS_MS },
	);

/** How many pixels of the first row shown a reader scrolled past. */
const PAST_PX = 10;

test.each([
	{ reader: "returned to it", scrolls: 0, paged: false },
	{ reader: "who scrolled to it", scrolls: 10, paged: false },
	{ reader: "returned to it in a list read a page at a time", scrolls: 0, paged: true },
	{ reader: "who scrolled to it in a list read a page at a time", scrolls: 10, paged: true },
])("keeps a reader $reader at the record they read as records arrive before it", { timeout: TEST_MS }, async ({ scrolls, paged }) => {
	const { rowPx } = VIRTUAL_COLUMN_PAGE;
	const returned: TReturned = { rows: 400, row: 200 };
	await onPage(VIRTUAL_COLUMN_PAGE.mountNamed, { ...returned, paged });
	await recordShown(returned.row, returned.rows, 0);
	const past = scrolls > 0 ? PAST_PX : 0;
	if (scrolls > 0) {
		await opened.page.mouse.move(100, 100);
		await opened.page.mouse.wheel(0, scrolls * rowPx + past);
	}
	const read = returned.row + scrolls;
	await recordShown(read, returned.rows, -past);
	let { rows } = returned;
	for (const arrive of [3, 40]) {
		await onPage(VIRTUAL_COLUMN_PAGE.prependRows, arrive);
		rows += arrive;
		await recordShown(read, rows, -past);
	}
	expect(opened.pageErrors).toEqual([]);
});

test("shows a reader at the first row the records that arrive before it, and leaves one whose record the list no longer holds at its row", { timeout: TEST_MS }, async () => {
	await onPage(VIRTUAL_COLUMN_PAGE.mountNamed, { rows: 400, row: 0, paged: true });
	await recordShown(0, 400, 0);
	await onPage(VIRTUAL_COLUMN_PAGE.prependRows, 3);
	await recordShown(-3, 403, 0);
	await onPage(VIRTUAL_COLUMN_PAGE.mountNamed, { rows: 400, row: 200, paged: true });
	await recordShown(200, 400, 0);
	await onPage(VIRTUAL_COLUMN_PAGE.removeRecord, 200);
	await recordShown(201, 399, 0);
	expect(opened.pageErrors).toEqual([]);
});
