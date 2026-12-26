/** A page of a file of the host, which only the instance's own lines open and read: what it shows of other files, what a window it opens shows, and what a delegated call does in the browser session that shows one. */
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit, type Page } from "playwright";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callerAt, inStep, RUN_AUTHORITY, runAuthorizedWith, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getTestWorldWithOptions, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";
import type { TBrowserTypes } from "./domains/web-playwright.js";
import { browserPages } from "./pipelines/browser-pages.js";
import { BrowserSession } from "./pipelines/browser-session.js";
import { goBack, goTo } from "./pipelines/navigation.js";
import { PAGE_USE } from "./pipelines/page-hold.js";
import { documentReads, pageObserver } from "./pipelines/page-observer.js";
import { unopenedSchemeRefusal } from "./pipelines/page-opening.js";
import { browserPorts, closeBrowsers } from "./root.js";

/** A picture of one pixel. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const OUTSIDE_TEXT = "made for a test";
let world: TWorld;
let session: BrowserSession;
/** The directory whose files a step may read, and one beside it. */
let [stated, outside] = ["", ""];

/** The address of a file of `dir` that holds `content`. */
function written(dir: string, name: string, content: string | Buffer): string {
	writeFileSync(join(dir, name), content);
	return pathToFileURL(join(dir, name)).href;
}

/** Runs `act` as a line of a feature does, and as a delegated call that holds every action on a page. */
const asLine = <T>(act: () => Promise<T>): Promise<T> => runAuthorizedWith(RUN_AUTHORITY, act);
const asDelegate = <T>(act: () => Promise<T>): Promise<T> =>
	runInCall(inStep(callerAt({ principal: undefined, held: Object.values(WEB_PLAYWRIGHT_ACTIONS) }), { seqPath: "0.1", reportsAt: undefined, servedAt: [] }), act);
const textShown = (page: Page) => page.locator("body").innerText();
/** The text of each frame of the page, whose document is complete once each frame has loaded or was refused. */
const framesShown = async (page: Page) => {
	await page.waitForFunction(() => document.readyState === "complete");
	return (await Promise.all(page.frames().map((frame) => frame.locator("body").innerText()))).join(" | ");
};
const follow = (page: Page) => page.click("#go");
const reads = (act: (page: Page) => Promise<string>) => session.withPage(act, PAGE_USE.read);

/** Opens a report that holds `html`, as a line of a feature does. */
const openReport = async (html: string): Promise<void> => {
	const report = written(stated, "report.html", html);
	expect(await asLine(() => goTo(session, report))).toEqual(OK);
};
/** Follows the report's `#go`, which opens a window, and waits until the window is the session's tab. */
async function openWindow(): Promise<void> {
	const was = session.tab;
	await asLine(() => session.withPage(follow));
	await vi.waitFor(() => expect(session.tab).not.toBe(was));
}

describe.for([chromium, firefox, webkit])("a page of a file of the host", { timeout: 60_000 }, (browser) => {
	const installed = existsSync(browser.executablePath());

	beforeEach(({ skip }) => {
		skip(!installed, `${browser.name()} isn't installed`);
		[stated, outside] = [testTempDir("file-page-"), testTempDir("file-page-outside-")];
		world = getTestWorldWithOptions({ options: reachingFiles({ read: [stated] }), moduleOptions: {} });
		const browserType = browser.name() as TBrowserTypes;
		const options = { options: {}, browserType, launchOptions: { headless: true, devtools: false, args: [] }, origins: [], defaultTimeout: 5000 };
		const { openPages } = browserPorts(
			world,
			() => options,
			(pageKey) => pageObserver(world, pageKey, documentReads()),
			() => undefined,
		);
		session = new BrowserSession({ world, openPages, captureVideo: false, relayed: () => false, twin: () => undefined });
	});
	afterEach(async () => {
		if (installed) await session.close();
	});
	afterAll(closeBrowsers);

	it("is acted on and read only by the instance's own line, its title and address too", async () => {
		await openReport(`<title>a report</title><a id="go" href="#there">go</a>`);
		const pages = browserPages(session, world);
		const acts: Record<string, () => Promise<unknown>> = {
			input: () => session.withPage(follow),
			read: () => reads(textShown),
			title: () => pages.title(session.tab),
			address: () => pages.uri(session.tab),
			query: () => pages.query(session.tab, "q"),
		};
		for (const [what, act] of Object.entries(acts)) await expect(asDelegate(act), what).rejects.toThrow(unopenedSchemeRefusal("file:"));
		expect(await asLine(() => reads(textShown))).toBe("go");
		expect(await asDelegate(() => session.readAfterLine(textShown)), "what a line's end reads for its caller").toBeUndefined();
		expect(await asLine(() => session.readAfterLine(textShown))).toBe("go");
		expect(await asLine(() => pages.title(session.tab))).toBe("a report");
	});

	it("states its title and address while another caller's action holds it, such as a wait for what the read's own caller shows", async () => {
		await openReport("<title>a report</title>");
		const pages = browserPages(session, world);
		const [held, ended] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const holding = asLine(() =>
			session.withPage(() => {
				held.resolve();
				return ended.promise;
			}),
		);
		await held.promise;
		expect(await asLine(() => Promise.all([pages.title(session.tab), pages.uri(session.tab)]))).toEqual(["a report", expect.stringMatching(/^file:/)]);
		ended.resolve();
		await holding;
	});

	it("shows a file of a stated directory and none outside it, as a frame, an image, a style, a script or the page a link leads to", async () => {
		const other = written(outside, "other.html", OUTSIDE_TEXT);
		const image = (dir: string) => `<img src="${written(dir, "pixel.png", PIXEL)}">`;
		const style = written(outside, "other.css", "body { color: rgb(1, 2, 3) }");
		const script = written(outside, "other.js", `document.title = "${OUTSIDE_TEXT}"`);
		await openReport(
			`<link rel="stylesheet" href="${style}"><script src="${script}"></script>${image(stated)}${image(outside)}<iframe src="${written(stated, "held.html", "held")}"></iframe><iframe src="${other}"></iframe><a id="go" href="${other}">go</a>`,
		);
		const shown = await asLine(() => reads(framesShown));
		expect(shown).toContain("held");
		expect(shown).not.toContain(OUTSIDE_TEXT);
		const drawn = (page: Page) =>
			page.evaluate(() => JSON.stringify([[...document.images].map(({ naturalWidth }) => naturalWidth), getComputedStyle(document.body).color, document.title]));
		expect(await asLine(() => reads(drawn))).toBe(JSON.stringify([[1, 0], "rgb(0, 0, 0)", ""]));
		await asLine(() => session.withPage((page) => Promise.all([page.waitForEvent("requestfailed"), follow(page)])));
		expect(await asLine(() => reads(framesShown))).not.toContain(OUTSIDE_TEXT);
	});

	it("refuses a part whose address names no file of this host, and shows the rest", async () => {
		const loose = vi.fn();
		process.prependOnceListener("unhandledRejection", loose);
		await openReport(["a%2Fb.png", "a%zz.png", "/share/a.png"].map((path) => `<img src="file://${path.startsWith("/") ? "other" : "/"}${path}">`).join("words"));
		expect(await asLine(() => reads(framesShown))).toContain("words");
		process.off("unhandledRejection", loose);
		expect(loose, "a request whose refusal ends the process").not.toHaveBeenCalled();
	});

	it("opens a window that shows no file outside the stated directories, and is read as the page that wrote it is, also once that page has closed", async () => {
		const frame = `<iframe src=&quot;${written(outside, "other.html", OUTSIDE_TEXT)}&quot;></iframe>`;
		await openReport(
			`words of the report<button id="go" onclick="const w = window.open('about:blank'); w.document.write(document.body.innerText + '${frame}'); w.document.close()">go</button>`,
		);
		const report = await asLine(() => session.withPage((page) => page, PAGE_USE.read));
		await openWindow();
		const shown = await asLine(() => reads(framesShown));
		expect(shown).toContain("words of the report");
		expect(shown).not.toContain(OUTSIDE_TEXT);
		await expect(
			asDelegate(() => reads(framesShown)),
			"while its opener is open",
		).rejects.toThrow(unopenedSchemeRefusal("file:"));
		await report.close();
		await expect(
			asDelegate(() => reads(framesShown)),
			"once its opener has closed",
		).rejects.toThrow(unopenedSchemeRefusal("file:"));
	});

	it("is left by a call that opens a web address, which can't go back to it and read it", async () => {
		const server = createServer((_request, response) => response.setHeader("content-type", "text/html").end("a page of a site"));
		await new Promise<void>((resolve) => server.listen(0, LOOPBACK_INTERFACE, resolve));
		try {
			await openReport("a report");
			expect(await asDelegate(() => goTo(session, `http://${LOOPBACK_INTERFACE}:${(server.address() as AddressInfo).port}/`))).toEqual(OK);
			expect(await asDelegate(() => reads(textShown))).toBe("a page of a site");
			await asDelegate(() => goBack(session));
			await expect(asDelegate(() => reads(textShown))).rejects.toThrow(unopenedSchemeRefusal("file:"));
		} finally {
			server.close();
		}
	});
});
