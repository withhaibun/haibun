import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { freePort } from "@haibun/core/lib/test/lib.js";
import { listenHttpOn } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { wakeListeners } from "./adapters/spaces.js";
import { spaceStartingTitle } from "./domains/starting-page.js";

const SERVED = "the space serves";
let browser: Browser;

beforeAll(async () => {
	browser = await chromium.launch({ headless: true });
});
afterAll(() => browser.close());

describe("the page of a space that is starting", () => {
	it("states that the space is starting, keeps asking while nothing listens at the port, and opens the space once it serves", async () => {
		const port = await freePort();
		const woken = Promise.withResolvers<void>();
		const listener = await wakeListeners.hold({ name: "dessert-review", port }, 0, () => woken.resolve());
		const page = await browser.newPage();
		const faults: string[] = [];
		page.on("pageerror", (error) => faults.push(error.message));
		await page.goto(`http://127.0.0.1:${port}/shu`);
		expect(await page.title()).toBe(spaceStartingTitle("dessert-review"));
		expect(await page.getByRole("status").textContent()).toBeTruthy();
		await woken.promise;
		const refused = page.waitForEvent("requestfailed");
		await listener.close();
		await refused;
		const space = await listenHttpOn("the space's instance", port, LOOPBACK_INTERFACE, (_request, response) =>
			response.writeHead(200, { "Content-Type": MEDIA_TYPE.html, Connection: "close" }).end(`<title>${SERVED}</title>`),
		);
		await page.waitForFunction((title) => document.title === title, SERVED);
		await space.close();
		expect(faults, "the policy admits the page's script").toEqual([]);
	});
});
