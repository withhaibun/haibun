/**
 * The page's layout, read in a real browser: what a refusal above the columns takes from the window, the columns give, so a reader reads the
 * refusal and presses the page strip's controls without a scroll.
 */
import { beforeAll, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { PAGE_BUNDLE_JS_RELATIVE } from "../../domains/serving.js";
import { buildSpaHtml } from "../../derivations/page-html.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { SERVED_SETTINGS } from "../../test/setup.js";
import { CAPTURE_VIEWPORTS } from "@haibun/web-playwright/domains/web-playwright.js";

/** The refusal of the page's address, which states an access level that doesn't exist. */
const REFUSAL = targetSelector(SHU_TARGETS["address-refused"]);

let opened: TTestPage;
beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("../../test/refused-address-page-entry.ts", import.meta.url)));
	const html = buildSpaHtml({ actualityId: "a-1", settings: SERVED_SETTINGS }, "nonce");
	opened = await openTestPage(
		(url, response) => {
			const [type, body] = url === `/${PAGE_BUNDLE_JS_RELATIVE}` ? [MEDIA_TYPE.javascript, entry] : ["text/html", html];
			response.writeHead(200, { "content-type": type }).end(body);
			return true;
		},
		{ viewport: CAPTURE_VIEWPORTS.wide, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	return () => opened.close();
}, 60_000);

test.each(Object.entries(CAPTURE_VIEWPORTS))("shows the refusal of an address and the page strip whole in a %s window, one above the other", async (_, viewport) => {
	const { page } = opened;
	await page.setViewportSize(viewport);
	const boxOf = async (selector: string) => {
		const box = await page.locator(selector).boundingBox();
		if (box === null) throw new Error(`the page doesn't show ${selector}. ${opened.failures()}`);
		return { top: box.y, bottom: box.y + box.height };
	};
	const [refusal, strip] = [await boxOf(REFUSAL), await boxOf(SHU_TAG.PAGE_STRIP)];
	expect(refusal.top).toBeGreaterThanOrEqual(0);
	expect(refusal.bottom).toBeLessThanOrEqual(strip.top);
	expect(strip.bottom).toBeLessThanOrEqual(viewport.height);
});
