/**
 * Navigating the page and waiting for it: a navigation waits for the document, never its `load` event, which a page that
 * keeps loading resources doesn't fire in time, and then gives the page a moment to render.
 */
import type { Frame, Page, Response } from "playwright";
import { actionNotOK, jsonArtifact } from "@haibun/core/lib/domains/util.js";
import { OK, type TActionResult } from "@haibun/core/lib/domains/protocol.js";
import type { BrowserSession } from "./browser-session.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { requireHeld } from "@haibun/core/lib/steps/pipelines/gate.js";
import { admitConnection } from "@haibun/core/lib/domains/capability-context.js";
import { isWebAddress } from "@haibun/core/lib/domains/web-address.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { attempted } from "./locate.js";

const DOM_READY_TIMEOUT_MS = 1900;
const RENDER_SETTLE_MS = 200;

/** Waits for the page's document to be parsed, then gives it `RENDER_SETTLE_MS` to render: the grace of a check that a view
 *  stays hidden. A page that isn't parsed in time fails the step. The browser reports the document's state whether or not
 *  it draws the page, so a page in a covered window or a background tab, which draws without frames, is awaited as one in
 *  view. */
export async function waitForLoaded(page: Page): Promise<void> {
	await page.waitForLoadState("domcontentloaded", { timeout: DOM_READY_TIMEOUT_MS });
	await page.waitForTimeout(RENDER_SETTLE_MS);
}

/** Navigates the page as `go` does with the options given, and waits for it as `waitForLoaded` does. */
async function navigate(page: Page, go: (options: { waitUntil: "domcontentloaded" }) => Promise<Response | null>): Promise<Response | null> {
	const response = await go({ waitUntil: "domcontentloaded" });
	await waitForLoaded(page);
	return response;
}

/** Whether going from `from` to `to` changes only the fragment, a move within the document that the browser makes locally, so
 *  its response is null. */
export const isFragmentNavigation = (from: string, to: URL): boolean => {
	const current = URL.parse(from);
	return to.hash !== "" && current !== null && current.origin === to.origin && current.pathname === to.pathname && current.search === to.search;
};

/** The schemes of an address a page opens without reading the host: a web address, and a document the address itself or the page holds. */
const OPENED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "about:", "data:", "blob:"]);

/** Throws where opening `address` reads a file of the host, or a page of the browser's own, in a call that may not read the host's files, or where a
 *  caveat of the call doesn't admit a connection to the web address it is. */
// C-DECISION: an address of any scheme but these requires the read of the host's files, so a scheme that wraps another, as `view-source:` does,
// doesn't open a file for a caller that may only act on the page.
export function requireOpenable(world: TWorld, address: URL): void {
	if (!OPENED_SCHEMES.has(address.protocol)) requireHeld(world, READ_FILES_ACTION);
	if (isWebAddress(address.href)) admitConnection("the page a step opens", address);
}

/** Goes to `name`, resolving a relative link against the page's address, as a page's own links are written. A response that
 *  isn't OK fails the step with its status and headers. A navigation that changes only the fragment stays in the document and
 *  holds, since its response is null, and the page's own script may rewrite the fragment it reads. */
export const goTo = (world: TWorld, session: BrowserSession, name: string): Promise<TActionResult> =>
	attempted(`go to ${name}`, async () => {
		const { response, inDocument } = await session.withPage(async (page) => {
			const address = URL.parse(name, page.url());
			if (!address) throw new Error(`"${name}" isn't an address, and can't be resolved relative to the page's address ${page.url()}`);
			requireOpenable(world, address);
			const inDocument = isFragmentNavigation(page.url(), address);
			const response = await navigate(page, (options) => page.goto(address.href, options));
			return { response, inDocument };
		});
		if (inDocument) return OK;
		if (response === null) return actionNotOK(`Did not go to ${name}: the navigation returned without a response`);
		if (response.ok()) return OK;
		const headers = await response.allHeaders().catch((): Record<string, string> => ({}));
		return actionNotOK(`Did not go to ${name}: the response was ${response.status()} ${response.statusText()}`, {
			artifact: jsonArtifact({ statusText: response.statusText(), headers }),
		});
	});

export const reload = (session: BrowserSession): Promise<TActionResult> =>
	attempted("reload the page", () => session.withPage(async (page) => void (await navigate(page, (options) => page.reload(options)))));

/** The failure of a move through the tab's history that holds no page that way, so the tab stays at its page. */
export const noPageSaid = (way: "back" | "forward"): string => `the tab's history holds no page to go ${way} to`;

/** Moves the tab one page through its history. The browser responds null both where the history holds no page that way and where the move stays within the
 *  document, so the move is read from the navigation the page's main frame reports. */
const goThroughHistory = (session: BrowserSession, way: "back" | "forward"): Promise<TActionResult> =>
	attempted(`go ${way}`, () =>
		session.withPage(async (page) => {
			const navigated: Frame[] = [];
			const note = (frame: Frame): void => void navigated.push(frame);
			page.on("framenavigated", note);
			try {
				await navigate(page, (options) => (way === "back" ? page.goBack(options) : page.goForward(options)));
			} finally {
				page.off("framenavigated", note);
			}
			if (!navigated.includes(page.mainFrame())) throw new Error(noPageSaid(way));
		}),
	);
export const goBack = (session: BrowserSession): Promise<TActionResult> => goThroughHistory(session, "back");
export const goForward = (session: BrowserSession): Promise<TActionResult> => goThroughHistory(session, "forward");

/** Waits for the page as a navigation does. */
export const settle = (session: BrowserSession): Promise<void> => session.withPage(waitForLoaded);
