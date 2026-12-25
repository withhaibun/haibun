/** The browser factory's holdings: a page it opens is its own, and a feature's end closes only what it opened. */
import { describe, expect, it } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { browserPorts, closeBrowsers } from "../root.js";

const unobserved = { request: () => undefined, response: () => undefined, navigated: () => undefined, document: () => undefined, unobserved: () => undefined };
const launched = { options: {}, browserType: "chromium" as const, launchOptions: { headless: true, devtools: false, args: [] }, origins: [] };

describe("the browser factory", () => {
	it("holds the page it opens for a tab, as its own, until the feature's context closes", { timeout: 30_000 }, async () => {
		const pages = browserPorts(
			getDefaultWorld(),
			() => launched,
			() => unobserved,
			() => undefined,
		).openPages();
		const page = await pages.page(0, 0);
		expect(await pages.page(0, 0), "the tab's page is held").toBe(page);
		expect(pages.hasPage(0, 0)).toBe(true);
		expect(pages.isAdopted(page), "a page actuality opened is its own").toBe(false);
		await pages.closeContext(0);
		expect(page.isClosed(), "the feature's end closes the page it opened").toBe(true);
		expect(pages.hasPage(0, 0)).toBe(false);
		await closeBrowsers();
	});

	it("keeps a browser it launched as a feature ends, so the next feature opens a context of its own in it", { timeout: 30_000 }, async () => {
		const opened = () =>
			browserPorts(
				getDefaultWorld(),
				() => launched,
				() => unobserved,
				() => undefined,
			).openPages();
		const first = opened();
		const browser = (await first.page(0, 0)).context().browser();
		await first.closeContext(0);
		await first.release();
		expect(browser?.isConnected(), "the launched browser, after the first feature").toBe(true);
		const next = (await opened().page(1, 0)).context();
		expect(next.browser(), "the next feature's browser").toBe(browser);
		const otherLaunch = { ...launched, launchOptions: { ...launched.launchOptions, args: ["--lang=fr"] } };
		const other = (
			await browserPorts(
				getDefaultWorld(),
				() => otherLaunch,
				() => unobserved,
				() => undefined,
			)
				.openPages()
				.page(2, 0)
		).context();
		expect(other.browser(), "a feature whose browser launches with other options").not.toBe(browser);
		await closeBrowsers();
	});
});
