/**
 * A column's actions menu, read in a real browser: a press on the column's ☰ opens the menu just past ☰ at the point pressed, inside the viewport wherever the
 * column stands, with the column's window actions in one row and each group of steps (acts, reads) a list under them.
 */
import { beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { PAGE_STRIP_FOOTPRINT } from "../../domains/elements.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "column-actions-page-entry.ts");
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="/page.js"></script></head><body style="margin:0;height:100vh;display:flex;flex-direction:column;justify-content:flex-end"></body></html>`;
const VIEWPORT = { width: 900, height: 600 };
/** Where the column stands, by the edges it is placed from. At the bottom its top is placed, since its content can grow it, and it ends at the
 *  page strip, as a docked pane does. */
const HEIGHT = 220;
const ABOVE_STRIP = `top:calc(100vh - var(${PAGE_STRIP_FOOTPRINT}, 0px) - ${HEIGHT}px)`;
const CORNERS = { "top left": "top:0;left:0", "top right": "top:0;right:0", "bottom left": `${ABOVE_STRIP};left:0`, "bottom right": `${ABOVE_STRIP};right:0` };
const CONTROL = `shu-column-pane ${targetSelector(SHU_TARGETS["pane-actions"])}`;
const MENU = "shu-page-strip .corner-popover:popover-open";

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === "/page.js") res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: VIEWPORT, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	await opened.page.locator(CONTROL).waitFor();
	return () => opened.close();
}, 60_000);

test.each(Object.entries(CORNERS))(
	"a column at the %s opens its menu clear of ☰, its window actions a row and its steps lists, and ☰ or a press elsewhere closes it",
	async (_, edges) => {
		const { page } = opened;
		await page.locator("shu-column-pane").evaluate((pane, style) => pane.setAttribute("style", style), `position:fixed;width:320px;height:${HEIGHT}px;${edges}`);
		const control = await page.locator(CONTROL).boundingBox();
		if (control === null) throw new Error("the column doesn't show its actions control");
		const pressed = { x: Math.round(control.x + control.width / 2), y: Math.round(control.y + control.height / 2) };
		const menu = page.locator(MENU);
		const open = async () => {
			await page.mouse.click(pressed.x, pressed.y);
			await menu.waitFor();
		};
		await open();
		const laid = await menu.evaluate((popover) => {
			const box = (el: Element) => el.getBoundingClientRect();
			const { left, right, top, bottom } = box(popover);
			const strip = document.querySelector("shu-page-strip");
			if (strip === null) throw new Error("the page doesn't show its strip");
			return {
				menu: { left, right, top, bottom },
				stripTop: box(strip).top,
				icons: Array.from(popover.querySelectorAll(".tap-actions-toolbar > button"), (b) => box(b).top),
				groups: Array.from(popover.querySelectorAll("fieldset"), (f) => Array.from(f.querySelectorAll("button"), (b) => ({ left: box(b).left, top: box(b).top }))),
			};
		});
		const { menu: at } = laid;
		expect(at.left >= 0 && at.top >= 0 && at.right <= VIEWPORT.width && at.bottom <= VIEWPORT.height, `the menu stays inside the viewport: ${JSON.stringify(at)}`).toBe(true);
		expect(at.top >= control.y + control.height || at.bottom <= control.y, `the menu leaves ☰ clear: ${JSON.stringify(at)}`).toBe(true);
		expect(Math.abs(at.left - pressed.x) <= 1 || Math.abs(at.right - pressed.x) <= 1, `a vertical edge at the press ${pressed.x}: ${JSON.stringify(at)}`).toBe(true);
		expect(laid.icons.length).toBeGreaterThan(1);
		expect(new Set(laid.icons).size, "the window actions stand in one row").toBe(1);
		expect(
			laid.groups.map((g) => g.length),
			"the acts, then the reads, which end with the path to the record",
		).toEqual([2, 3]);
		for (const group of laid.groups) {
			expect(new Set(group.map((b) => b.left)).size, "a group's steps share their left edge").toBe(1);
			const tops = group.map((b) => b.top);
			expect(tops, "each step stands below the one before").toEqual([...tops].sort((x, y) => x - y));
			expect(new Set(tops).size, "each step stands on a line of its own").toBe(tops.length);
		}
		await page.mouse.click(pressed.x, pressed.y);
		await menu.waitFor({ state: "detached" });
		await open();
		const inset = 5;
		const away = [
			{ x: inset, y: inset },
			{ x: VIEWPORT.width - inset, y: inset },
			{ x: inset, y: laid.stripTop - inset },
			{ x: VIEWPORT.width - inset, y: laid.stripTop - inset },
		].find(({ x, y }) => x < at.left || x > at.right || y < at.top || y > at.bottom);
		if (away === undefined) throw new Error(`the menu covers every corner above the strip: ${JSON.stringify(at)}`);
		await page.mouse.click(away.x, away.y);
		await menu.waitFor({ state: "detached" });
	},
);
