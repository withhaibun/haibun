/**
 * A pane docked along the bottom of the page, read in a real browser: in each window, at each height it takes, its head stands between the top of the window and the page strip, so a reader reaches the controls
 * that return it.
 */
import { beforeAll, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { CAPTURE_VIEWPORTS } from "@haibun/web-playwright/domains/web-playwright.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { ShuColumnPane } from "./shu-column-pane.js";

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="/page.js"></script></head><body style="margin:0;height:100vh;display:flex;flex-direction:column;justify-content:flex-end"></body></html>`;
const CONTROL = `${SHU_TAG.COLUMN_PANE} ${targetSelector(SHU_TARGETS["pane-actions"])}`;
/** What stands the docked pane at each height. */
const HEIGHTS: Record<string, { open: boolean; maximized?: boolean; height?: number }> = {
	closed: { open: false },
	"as it opens": { open: true },
	"dragged past the top": { open: true, height: 1 },
	maximized: { open: true, maximized: true },
};

let opened: TTestPage;
beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("../../test/column-actions-page-entry.ts", import.meta.url)));
	opened = await openTestPage(
		(url, response) => {
			const [type, body] = url === "/page.js" ? [MEDIA_TYPE.javascript, entry] : ["text/html", PAGE];
			response.writeHead(200, { "content-type": type }).end(body);
			return true;
		},
		{ viewport: CAPTURE_VIEWPORTS.wide, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	await opened.page.locator(CONTROL).waitFor();
	return () => opened.close();
}, 60_000);

test.each(Object.entries(CAPTURE_VIEWPORTS).flatMap(([window, viewport]) => Object.entries(HEIGHTS).map(([stands, asked]) => [window, stands, viewport, asked] as const)))(
	"in a %s window, a docked pane %s keeps its controls in reach",
	async (_, _stands, viewport, asked) => {
		const { page } = opened;
		await page.setViewportSize(viewport);
		await page.locator(SHU_TAG.COLUMN_PANE).evaluate(async (element, { open, maximized, height }) => {
			const pane = element as ShuColumnPane;
			pane.setDocked(false);
			pane.setDocked(true, open);
			if (height !== undefined) pane.applySceneState({ height });
			pane.setMaximized(maximized === true);
			await pane.updateComplete;
		}, asked);
		const strip = await page.locator(SHU_TAG.PAGE_STRIP).boundingBox();
		const control = await page.locator(CONTROL).boundingBox();
		if (strip === null || control === null) throw new Error(`the page doesn't show its strip and the pane's controls. ${opened.failures()}`);
		expect(control.y).toBeGreaterThanOrEqual(0);
		expect(control.y + control.height).toBeLessThanOrEqual(strip.y);
		await page.locator(CONTROL).click({ trial: true, timeout: 2_000 });
	},
);
