/**
 * What the graph's libraries request, in a real browser. The scene is drawn by A-Frame, three.js and troika, each of which has parts that read a
 * font, a decoder or an editor from a content network. The invariant is that a page that draws a graph, with a label in a script the label font
 * lacks, and that takes every key and message a page can receive for those parts, requests only what its own site serves.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";

/** A name in a script the label font holds, and one troika looks a font up for. */
const NAMES = ["bread", "パン"];

/** The message by which a page asks A-Frame for its editor. */
const EDITOR_MESSAGE = "INJECT_AFRAME_INSPECTOR";

describe("a page that draws a graph", () => {
	let mounted: TMountedPage;
	const requested: string[] = [];
	beforeAll(async () => {
		mounted = await mountPolymorphicPage();
		mounted.page.on("request", (request) => requested.push(request.url()));
		await mounted.feed(quadsNamed(NAMES));
	}, 90_000);
	afterAll(() => mounted.close());

	it("requests only what its own site serves, whatever its libraries offer to load", async () => {
		const { page } = mounted;
		await page.keyboard.press("Control+Alt+i");
		await page.evaluate((message) => window.postMessage(message, "*"), EDITOR_MESSAGE);
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		const site = new URL(page.url()).origin;
		expect(requested.filter((address) => /^(https?|wss?):/.test(address) && !address.startsWith(site))).toEqual([]);
		expect(await page.evaluate(() => [...document.querySelectorAll("script[src]")].map((script) => script.getAttribute("src")).filter((src) => !src?.startsWith("/")))).toEqual([]);
		expect(await page.locator(".a-inspector-loader").count(), "the library's editor isn't offered").toBe(0);
	});
});
