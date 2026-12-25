import { beforeAll, beforeEach, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { INDEX_LABEL, INDEX_PANE_KEY, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import type { ShuColumnStrip } from "./shu-column-strip.js";
import { SHU_TOKENS } from "./styles.js";
import { LONG_VIEW } from "../../test/column-strip-routes.js";

/** A window taller than it is wide, where the index stands above the other columns while it is open. */
const PORTRAIT = { width: 1000, height: 1400 };
/** A window whose columns stand in one row, and one narrow enough that they wrap. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };
/** A window whose columns wrap, and which is wide enough that two stand side by side. */
const SQUARE = { width: 900, height: 900 };
/** The key of the column that holds a view longer than it. */
const LONG_KEY = "long";
/** How far a reader scrolled it. */
const READ_TO = 1000;

/** The strip as a page holds it, with the index and one record's column. */
const PAGE = `<style>${SHU_TOKENS} body { margin: 0; display: flex; height: 100vh; }</style><script type="module" src="/page.js"></script>
<shu-column-strip><shu-column-pane label="${INDEX_LABEL}" column-type="${INDEX_PANE_KEY}" data-column-key="${INDEX_PANE_KEY}"><p>records</p></shu-column-pane><shu-column-pane label="Email" column-type="entity" data-column-key="entity"><p>a record</p></shu-column-pane></shu-column-strip>`;

let mounted: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("../../test/column-strip-page-entry.ts", import.meta.url)));
	mounted = await openTestPage(
		(url, response) => {
			const [type, body] = url === "/page.js" ? [MEDIA_TYPE.javascript, entry] : ["text/html", PAGE];
			response.writeHead(200, { "content-type": type }).end(body);
			return true;
		},
		{ viewport: PORTRAIT, deviceScaleFactor: 1 },
	);
	return () => mounted.close();
}, 30_000);

beforeEach(async () => {
	await mounted.page.setViewportSize(PORTRAIT);
	await mounted.page.goto(mounted.url);
	await mounted.page.waitForFunction((tags) => tags.every((tag) => customElements.get(tag) !== undefined), [SHU_TAG.COLUMN_STRIP, SHU_TAG.COLUMN_PANE]);
});

/** Opens a column that holds a view longer than it, after the record's, and scrolls the view to where a reader reads it. */
const readsLongView = async (): Promise<void> => {
	await mounted.page.setViewportSize(WIDE);
	await mounted.page.evaluate(
		async ({ strip, pane, view, key, to }) => {
			const column = document.createElement(pane) as ShuColumnPane;
			column.dataset.columnKey = key;
			const long = column.appendChild(document.createElement(view));
			document.querySelector<ShuColumnStrip>(strip)?.addPane(column);
			await column.updateComplete;
			await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
			long.scrollTop = to;
		},
		{ strip: SHU_TAG.COLUMN_STRIP, pane: SHU_TAG.COLUMN_PANE, view: LONG_VIEW.tag, key: LONG_KEY, to: READ_TO },
	);
	await expect.poll(standsAt).toBe(READ_TO);
};
/** How far the long view is scrolled. */
const standsAt = (): Promise<number | undefined> => mounted.page.evaluate((view) => document.querySelector(view)?.scrollTop, LONG_VIEW.tag);

test("keeps a reader's place in a column as the window narrows until the columns wrap, and as it widens", async () => {
	await readsLongView();
	for (const window of [NARROW, PORTRAIT, WIDE]) {
		await mounted.page.setViewportSize(window);
		await mounted.page.waitForFunction((width) => document.querySelector("shu-column-strip")?.clientWidth === width, window.width);
		expect(await standsAt(), `at ${window.width} px`).toBe(READ_TO);
	}
});

test.each([
	{ through: "from a row", windows: [NARROW] },
	{ through: "from side by side", windows: [SQUARE, NARROW] },
])("shows the whole of the active column as the window narrows until the columns stand under one another, $through", async ({ windows }) => {
	await readsLongView();
	await mounted.page.evaluate((strip) => {
		const held = document.querySelector<ShuColumnStrip>(strip);
		held?.activatePane(held.panes.length - 1);
	}, SHU_TAG.COLUMN_STRIP);
	for (const window of windows) {
		await mounted.page.setViewportSize(window);
		await mounted.page.waitForFunction((width) => document.querySelector("shu-column-strip")?.clientWidth === width, window.width);
	}
	await expect
		.poll(() =>
			mounted.page.evaluate(
				({ strip, key }) => {
					const [shown, column] = [document.querySelector(strip), document.querySelector(`[data-column-key="${key}"]`)].map((held) => held?.getBoundingClientRect());
					return shown !== undefined && column !== undefined && column.top > shown.top - 1 && column.bottom < shown.bottom + 1;
				},
				{ strip: SHU_TAG.COLUMN_STRIP, key: LONG_KEY },
			),
		)
		.toBe(true);
});

test("gives a wrapped column that stands alone the height of the strip", async () => {
	await mounted.page.setViewportSize(NARROW);
	const below = () =>
		mounted.page.evaluate(
			async ({ strip, pane }) => {
				const [index, column] = [...document.querySelectorAll<ShuColumnPane>(pane)];
				index?.setMinimized(true);
				await index?.updateComplete;
				const [shown, box] = [document.querySelector(strip), column].map((held) => held?.getBoundingClientRect());
				return Math.round((shown?.bottom ?? 0) - (box?.bottom ?? 0));
			},
			{ strip: SHU_TAG.COLUMN_STRIP, pane: SHU_TAG.COLUMN_PANE },
		);
	await expect.poll(below).toBe(0);
});

test("holds a wrapped column where it stands as the column before it takes in what it shows, so the column a reader opened stays in the window", async () => {
	await readsLongView();
	await mounted.page.setViewportSize(NARROW);
	const placed = () =>
		mounted.page.evaluate((key) => {
			const box = document.querySelector(`[data-column-key="${key}"]`)?.getBoundingClientRect();
			const strip = document.querySelector("shu-column-strip");
			return { top: (box?.top ?? 0) + (strip?.scrollTop ?? 0), height: box?.height };
		}, LONG_KEY);
	const before = await placed();
	await mounted.page.evaluate((px) => document.querySelector<HTMLElement>('[data-column-key="entity"] p')?.style.setProperty("height", `${px}px`), LONG_VIEW.heightPx);
	expect(await placed()).toEqual(before);
	expect(before.height).toBeLessThan(NARROW.height);
});

test("stands the index above the columns in a tall window while it is open, and beside them at their height once it collapses", async () => {
	const placed = (minimized: boolean) =>
		mounted.page.evaluate(
			async ({ tag, collapsed, minimized }) => {
				const [index, column] = [...document.querySelectorAll<ShuColumnPane>(tag)];
				if (index === undefined || column === undefined) throw new Error("the strip doesn't hold its two columns");
				index.setMinimized(minimized);
				await index.updateComplete;
				await Promise.all(index.getAnimations().map((animation) => animation.finished));
				const [first, second] = [index.getBoundingClientRect(), column.getBoundingClientRect()];
				return {
					collapsed: index.hasAttribute(collapsed),
					above: first.bottom <= second.top,
					beside: first.right <= second.left,
					sameHeight: Math.abs(first.height - second.height) < 1,
				};
			},
			{ tag: SHU_TAG.COLUMN_PANE, collapsed: SHU_ATTR.COLLAPSED, minimized },
		);
	expect(await placed(false)).toEqual({ collapsed: false, above: true, beside: false, sameHeight: false });
	expect(await placed(true)).toEqual({ collapsed: true, above: false, beside: true, sameHeight: true });
});
