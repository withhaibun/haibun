/** What a step reads of the page through the browser session: its accessibility snapshot, a canvas, and an element's
 *  screenshot. What a page shows, holds and waits for is read through the locator domains' and the `browser-page`
 *  domain's properties, over the port in `browser-pages.ts`. */
import { HYPERMEDIA, OK, type TActionResult, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, actionRefuted, errorDetail } from "@haibun/core/lib/domains/util.js";
import type { BrowserSession } from "./browser-session.js";
import { locateByDomain, locateWith } from "./locate.js";
import { titleOf } from "./page-faults.js";
import { PAGE_USE } from "./page-hold.js";
import { pickLocator } from "../derivations/locators.js";
import { DOMAIN_PAGE_LOCATOR } from "../domains/web-playwright.js";
import { timedOut } from "./browser-pages.js";

/** How long a canvas has to attach before a step stops waiting to read it. */
const CANVAS_ATTACH_MS = 1000;
/** The row of `PAGE_LOCATORS` a canvas's locator is found by. */
const CANVAS_LOCATOR = pickLocator([DOMAIN_PAGE_LOCATOR]);

/** The page as a snapshot reads it: its address, its title, and its aria snapshot in Playwright's AI mode, which names each
 *  element with the reference `click … by "reference"` takes, with `links` to the steps that act on it. Within `in {container}`,
 *  the snapshot reads the container alone. */
export async function readThePage(session: BrowserSession, links: Record<string, { method: string }>) {
	const read = await session.withScope(async (scope) => {
		const page = "page" in scope ? scope.page() : scope;
		return { url: page.url(), title: await titleOf(page), snapshot: await scope.ariaSnapshot({ mode: "ai" }) };
	}, PAGE_USE.read);
	return { ...read, [HYPERMEDIA.LINKS]: links };
}

/** Checks that a canvas is blank. One that doesn't attach in time, or that has no 2D context to read, leaves it unknown. */
export async function canvasIsEmpty(session: BrowserSession, what: string): Promise<TActionResult> {
	return await session.withPage(async (page) => {
		const locator = locateWith(page, CANVAS_LOCATOR, what, CANVAS_LOCATOR.exact, session);
		try {
			await locator.waitFor({ state: "attached", timeout: CANVAS_ATTACH_MS });
		} catch (error) {
			if (timedOut(error)) return actionNotOK(`canvas ${what} didn't attach to the page within ${CANVAS_ATTACH_MS} ms`);
			throw error;
		}
		const drawn = await locator.evaluate((canvas: HTMLCanvasElement) => {
			const context = canvas.getContext("2d");
			return context === null ? undefined : new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer).some((color) => color !== 0);
		});
		if (drawn === undefined) return actionNotOK(`canvas ${what} has no 2D context to read`);
		return drawn ? actionRefuted(`canvas ${what} is not empty`) : OK;
	}, PAGE_USE.read);
}

/** Saves a screenshot of the one element `what` locates to `where`. */
export async function screenshotOf(session: BrowserSession, what: TStepValue, where: string): Promise<TActionResult> {
	try {
		await session.withScope(async (scope) => {
			const locator = locateByDomain(scope, what, session);
			const count = await locator.count();
			if (count !== 1) throw new Error(`${String(locator)} matches ${count} elements for ${String(what.value)}, and a screenshot needs exactly one`);
			await locator.screenshot({ path: where });
		}, PAGE_USE.read);
		return OK;
	} catch (e) {
		return actionNotOK(`the screenshot of ${String(what.value)} wasn't saved to ${where}: ${errorDetail(e)}`);
	}
}
