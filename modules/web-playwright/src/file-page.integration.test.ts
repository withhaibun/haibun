/** A file of the host in a browser this instance launches: no step opens one, and no page a step opens reaches one. */
import { existsSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { getTestWorldWithOptions, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import type { TBrowserTypes } from "./domains/web-playwright.js";
import { BrowserSession } from "./pipelines/browser-session.js";
import { goTo } from "./pipelines/navigation.js";
import { PAGE_USE } from "./pipelines/page-hold.js";
import { documentReads, pageObserver } from "./pipelines/page-observer.js";
import { unopenedSchemeRefusal } from "./pipelines/page-opening.js";
import { browserPorts, closeBrowsers } from "./root.js";

/** The path at which the site redirects to the file. */
const AWAY = "/away";
/** The ways a page asks for the file at `file` as its control `#go` is clicked, or as it loads. */
const WAYS: Record<string, (file: string, site: string) => string> = {
	"a redirect": (_file, site) => `<a id="go" href="${site}${AWAY}">go</a>`,
	"a link": (file) => `<a id="go" href="${file}">go</a>`,
	"a window": (file) => `<button id="go" onclick="window.open('${file}')">go</button>`,
	"a frame": (file) => `<iframe src="${file}"></iframe><button id="go">go</button>`,
	"a frame of a window it writes": (file) =>
		`<button id="go" onclick="const w = window.open('about:blank'); w.document.write('<iframe src=&quot;${file}&quot;></iframe>'); w.document.close()">go</button>`,
};

describe.for([chromium, firefox, webkit])("a file of the host", { timeout: 60_000 }, (browser) => {
	const installed = existsSync(browser.executablePath());
	let session: BrowserSession;
	let server: Server;
	let [file, site, page] = ["", "", ""];

	beforeEach(async ({ skip }) => {
		skip(!installed, `${browser.name()} isn't installed`);
		const dir = testTempDir("file-page-");
		writeFileSync(join(dir, "held.html"), "a file of the host");
		file = pathToFileURL(join(dir, "held.html")).href;
		const world = getTestWorldWithOptions({ options: reachingFiles({ read: [dir] }), moduleOptions: {} });
		const browserType = browser.name() as TBrowserTypes;
		const options = { options: {}, browserType, launchOptions: { headless: true, devtools: false, args: [] }, origins: [], defaultTimeout: 5000 };
		const { openPages } = browserPorts(
			world,
			() => options,
			(pageKey) => pageObserver(world, pageKey, documentReads()),
			() => undefined,
		);
		session = new BrowserSession({ world, openPages, captureVideo: false, relayed: () => false, twin: () => undefined });
		server = createServer((request, response) =>
			request.url === AWAY ? response.writeHead(302, { location: file }).end() : response.writeHead(200, { "content-type": MEDIA_TYPE.html }).end(page),
		);
		await new Promise<void>((resolve) => server.listen(0, LOOPBACK_INTERFACE, resolve));
		site = `http://${LOOPBACK_INTERFACE}:${(server.address() as AddressInfo).port}`;
	});
	afterEach(async () => {
		if (!installed) return;
		await session.close();
		server.close();
	});
	afterAll(closeBrowsers);

	/** Opens `address` as a line that acts with all of the instance's authority does. */
	const opens = (address: string) => runAuthorizedWith(RUN_AUTHORITY, () => goTo(session, address));

	it("isn't opened by a step, though a step may read it", async () => {
		expect(JSON.stringify(await opens(file))).toContain(unopenedSchemeRefusal("file:"));
	});

	it.for(Object.keys(WAYS).flatMap((way) => ["a page of a site", "a document its address holds"].map((from) => [way, from] as const)))(
		"isn't reached through %s of %s",
		async ([way, from]) => {
			page = String(WAYS[way]?.(file, site));
			await opens(from === "a page of a site" ? site : `data:${MEDIA_TYPE.html},${encodeURIComponent(page)}`);
			await runAuthorizedWith(RUN_AUTHORITY, () => session.withPage((shown) => shown.click("#go", { noWaitAfter: true })));
			const context = await session.withPage((shown) => shown.context(), PAGE_USE.read);
			// A page of the same browser that is opened after the attempt has loaded after it was refused.
			const later = await context.newPage();
			await later.goto(site);
			expect(context.pages().flatMap((shown) => shown.frames().map((frame) => frame.url()))).not.toContain(file);
		},
	);
});
