/** A page of a file of the host, which only the instance's own lines open, and what a delegated call does in the browser session that shows one: a link of such a page leads to any file. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "playwright";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { callerAt, inStep, RUN_AUTHORITY, runAuthorizedWith, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { unreachedPathRefusal } from "@haibun/core/lib/steps/domains/host-files.js";
import { getTestWorldWithOptions, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";
import { BrowserSession } from "./pipelines/browser-session.js";
import { goBack, goTo } from "./pipelines/navigation.js";
import { PAGE_USE } from "./pipelines/page-hold.js";
import { documentReads, pageObserver } from "./pipelines/page-observer.js";
import { unopenedSchemeRefusal } from "./pipelines/page-opening.js";
import { browserPorts, closeBrowsers } from "./root.js";

const options = { options: {}, browserType: "chromium" as const, launchOptions: { headless: true, devtools: false, args: [] }, origins: [], defaultTimeout: 5000 };
let world: TWorld;
let session: BrowserSession;
/** A report in a stated directory, and the file outside it that the report links. */
let [report, other] = ["", ""];

beforeEach(async () => {
	const stated = testTempDir("file-page-");
	[report, other] = [join(stated, "report.html"), join(testTempDir("file-page-outside-"), "other.html")];
	writeFileSync(report, `<a id="go" href="${pathToFileURL(other).href}">go</a>`);
	writeFileSync(other, "made for a test");
	world = getTestWorldWithOptions({ options: reachingFiles({ read: [stated] }), moduleOptions: {} });
	const { openPages } = browserPorts(
		world,
		() => options,
		(pageKey) => pageObserver(world, pageKey, documentReads()),
		() => undefined,
	);
	session = new BrowserSession({ world, openPages, captureVideo: false, relayed: () => false, twin: () => undefined });
	expect(await asLine(() => goTo(world, session, pathToFileURL(report).href))).toEqual(OK);
});
afterEach(() => session.close());
afterAll(closeBrowsers);

/** Runs `act` as a line of a feature does, and as a delegated call that holds every action on a page. */
const asLine = <T>(act: () => Promise<T>): Promise<T> => runAuthorizedWith(RUN_AUTHORITY, act);
const asDelegate = <T>(act: () => Promise<T>): Promise<T> =>
	runInCall(inStep(callerAt({ principal: undefined, held: Object.values(WEB_PLAYWRIGHT_ACTIONS) }), { seqPath: "0.1", reportsAt: undefined, servedAt: [] }), act);
const textShown = (page: Page) => page.locator("body").innerText();
const follow = (page: Page) => page.click("#go");

describe("a page of a file of the host", () => {
	it("is acted on and read only by a call that may open its file, whatever opened it", async () => {
		for (const [use, act] of [
			[PAGE_USE.input, follow],
			[PAGE_USE.read, textShown],
		] as const)
			await expect(
				asDelegate(() => session.withPage<unknown>(act, use)),
				use,
			).rejects.toThrow(unopenedSchemeRefusal("file:"));
		expect(await asLine(() => session.withPage(textShown, PAGE_USE.read))).toBe("go");
	});

	it("isn't read by a line where a link led to a file outside the stated directories", async () => {
		await asLine(() => session.withPage(follow));
		await expect(asLine(() => session.withPage(textShown, PAGE_USE.read))).rejects.toThrow(unreachedPathRefusal("read", other));
	});

	it("is left by a call that opens another address, which can't go back to it and read it", async () => {
		await asDelegate(() => goTo(world, session, "about:blank"));
		expect(await asDelegate(() => session.withPage((page) => page.url(), PAGE_USE.read))).toBe("about:blank");
		await asDelegate(() => goBack(session));
		await expect(asDelegate(() => session.withPage(textShown, PAGE_USE.read))).rejects.toThrow(unopenedSchemeRefusal("file:"));
	});
});
