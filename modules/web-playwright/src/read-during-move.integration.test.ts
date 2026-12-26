/** A read of an attached browser's page during which its owner moves the page to a file of the host: neither the file's text nor its address is returned. */
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { freePort, getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { browserPages } from "./pipelines/browser-pages.js";
import { BrowserSession } from "./pipelines/browser-session.js";
import { PAGE_USE } from "./pipelines/page-hold.js";
import { UNSERVED_PAGE } from "./pipelines/page-opening.js";
import { browserPorts, closeBrowsers } from "./root.js";

const [TITLE, FILE_TEXT] = ["a site", "made for a test"];
let owners: BrowserContext;
let page: Page;
let site: Server;
let siteUrl: string;
let fileUrl: string;
let session: BrowserSession;
const world = getDefaultWorld();
const asLine = <T>(act: () => Promise<T>): Promise<T> => runAuthorizedWith(RUN_AUTHORITY, act);

beforeEach(async () => {
	site = createServer((_request, response) => response.setHeader("content-type", "text/html").end(`<title>${TITLE}</title>`));
	await new Promise<void>((resolve) => site.listen(0, LOOPBACK_INTERFACE, resolve));
	siteUrl = `http://${LOOPBACK_INTERFACE}:${(site.address() as AddressInfo).port}/`;
	const file = join(testTempDir("read-during-move-"), "held.html");
	writeFileSync(file, `<title>${FILE_TEXT}</title><p id="held">${FILE_TEXT}</p>`);
	fileUrl = pathToFileURL(file).href;
	const port = await freePort();
	owners = await chromium.launchPersistentContext(testTempDir("read-during-move-profile-"), { headless: true, args: [`--remote-debugging-port=${port}`] });
	page = itemAt(owners.pages(), 0);
	await page.goto(siteUrl);
	const options = {
		options: {},
		browserType: "chromium" as const,
		launchOptions: { headless: true, devtools: false, args: [] },
		origins: [],
		cdp: `http://${LOOPBACK_INTERFACE}:${port}`,
	};
	const unobserved = { request: () => undefined, response: () => undefined, navigated: () => undefined, document: () => undefined, unobserved: () => undefined };
	const { openPages } = browserPorts(
		world,
		() => options,
		() => unobserved,
		() => undefined,
	);
	session = new BrowserSession({ world, openPages, captureVideo: false, relayed: () => false, twin: () => undefined });
});
afterEach(async () => {
	await session.close();
	await owners.close();
	await new Promise((resolve) => site.close(resolve));
});
afterAll(closeBrowsers);

it.each([PAGE_USE.read, PAGE_USE.input])("refuses what a call of the use %s that waits for an element finds in the file", { timeout: 30_000 }, async (use) => {
	const reading = Promise.withResolvers<void>();
	const found = asLine(() =>
		session.withPage((shown) => {
			reading.resolve();
			return shown.locator("#held").innerText();
		}, use),
	);
	const refused = expect(found).rejects.toThrow(UNSERVED_PAGE);
	await reading.promise;
	await page.goto(fileUrl);
	await refused;
});

it("states the title of a document that a web address served, and never the address the page is moving to", { timeout: 30_000 }, async () => {
	await asLine(() => session.withPage((shown) => shown, PAGE_USE.read));
	const pages = browserPages(session, world);
	const stated = new Set<string | undefined>();
	let moving = true;
	const reads = (async () => {
		while (moving) {
			stated.add(await asLine(() => pages.title(session.tab)).catch((error: Error) => error.message));
			await setImmediate();
		}
	})();
	for (let moves = 0; moves < 6; moves++) {
		await page.goto(fileUrl);
		await page.goto(siteUrl);
	}
	moving = false;
	await reads;
	expect([...stated].filter((title) => title !== TITLE && title !== UNSERVED_PAGE)).toEqual([]);
});
