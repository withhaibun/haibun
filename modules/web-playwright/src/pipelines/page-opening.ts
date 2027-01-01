/** What a page of the browser may open in a call: an address the call's actions and the bounds of its connections admit, and each address a redirect leads to. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Page } from "playwright";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { requireHeld } from "@haibun/core/lib/steps/pipelines/gate.js";
import { admitConnection, isConnectionBounded, refuseTurnOutside } from "@haibun/core/lib/domains/capability-context.js";
import { isLocalFileAddress, isWebAddress } from "@haibun/core/lib/domains/web-address.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { EXTENSION_SCHEME } from "./browser-options.js";

/** The schemes of an address a step opens in a page: a web address, a document the address itself or the page holds, and a page of an extension. */
// C-DECISION: a file of the host isn't among them. A page of a file reads files beside it and shows them to whoever reads the page, which states no level a caller could be held to. The
// browser keeps a page of any scheme here from a file, whether by a redirect, a link, a frame or a window. An extension's own code can open one, and `refusalOf` refuses that page.
const OPENED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "about:", "data:", "blob:", EXTENSION_SCHEME]);

/** The schemes of an address that doesn't state a document of its own: a page the browser or the page already holds. */
const HELD_SCHEMES: ReadonlySet<string> = new Set(["about:", "blob:"]);

/** What a reader of a refused file does instead. */
const SERVED_INSTEAD =
	"To show a file, serve its directory with `serve files at` and open its web address, which shows the file's text, markup, styles and images. A script in it doesn't run where the same server takes /rpc calls";

/** The refusal of an address whose scheme `scheme` a page doesn't open for a step, as a file of the host or one that wraps its address. */
export const unopenedSchemeRefusal = (scheme: string): string =>
	`a step doesn't open a ${scheme} address, since such an address can open any file of the host or a page of the browser's own. ${SERVED_INSTEAD}`;

/** The refusal of a page of an attached browser that no web address served. */
export const UNSERVED_PAGE = `no web address served this page of the browser that a person attached, so the page could show any file of the host. ${SERVED_INSTEAD}`;

/** The refusal to read the page at `address` of an attached browser, or to state what it is. */
// C-DECISION: a person opens a file in a browser of their own, and its page can write the file's text in a document of any address but a web address, as a `blob:` or an `about:` one,
// so there a page is read only where a web address served it.
export const unservedPageRefusal = (address: string | undefined): string | undefined => (address !== undefined && isWebAddress(address) ? undefined : UNSERVED_PAGE);

/** What receives the requests of a page whose address, of the scheme `scheme`, states its document or wraps another address. */
export const ownDocumentReceiver = (scheme: string): string => `a host from which a page at a ${scheme} address loads`;

/** The refusal to open a page in a call whose connections are bounded, in a browser that follows a redirect before this instance can admit it. */
export const REDIRECTS_NOT_HELD =
	"the call's connections are bounded, and this instance can't check where a redirect leads before this browser follows it. Open the page in a Chromium browser that this instance launches";

/** Returns whether what bounds the call's connections decides where a page at `address` may be redirected. */
const boundsRedirectsOf = (address: URL): boolean => isWebAddress(address.href) && isConnectionBounded();

/** What the pages of a session in `world` open and show. `connected` states whether its browser is one this instance attached to. */
export class PageOpening {
	constructor(
		private readonly world: TWorld,
		private readonly connected: () => boolean,
	) {}

	/** Throws where `address` is of a scheme a step doesn't open, as a file of the host is, where it is an extension's page in a call that may not read the host's files, or where
	 *  what bounds the call's connections doesn't admit one to the web address it is. */
	// C-DECISION: an address of any scheme but these is refused for every caller, a feature among them, so a scheme that wraps another, as `view-source:`
	// does, opens no file.
	// C-DECISION: a `data:` address holds a document the model wrote, whose images and scripts load from any host the document names, so a model's turn that
	// reads above unrestricted is refused one as it is refused another host's address.
	require(address: URL): void {
		if (!OPENED_SCHEMES.has(address.protocol)) throw new Error(unopenedSchemeRefusal(address.protocol));
		if (address.protocol === EXTENSION_SCHEME) requireHeld(this.world, READ_FILES_ACTION);
		if (isWebAddress(address.href)) admitConnection("the page a step opens", address);
		else if (!HELD_SCHEMES.has(address.protocol)) refuseTurnOutside(ownDocumentReceiver(address.protocol));
	}

	/** Throws where `refusalOf` returns a refusal of `page`. */
	requireShown(page: Page): void {
		const refusal = this.refusalOf(page);
		if (refusal !== undefined) throw new Error(refusal);
	}

	/** Returns what `read` reads of `page`. Throws, in place of what it returned or threw, where `refusalOf` refuses a document that the page showed from the read's start to its end, since a page
	 *  moves to another document while a read waits for an element. A read that `leads` elsewhere, as an input does, and states nothing isn't refused for the document it led to. */
	async readShown<T>(page: Page, read: () => T | Promise<T>, leads = false): Promise<T> {
		this.requireShown(page);
		let refusal: string | undefined;
		const judge = (): void => void (refusal ??= this.refusalOf(page));
		page.on("framenavigated", judge);
		const [stated] = await Promise.allSettled([Promise.resolve().then(read)]);
		page.off("framenavigated", judge);
		judge();
		const statesNothing = stated.status === "fulfilled" && stated.value === undefined;
		if (refusal !== undefined && !(leads && statesNothing)) throw new Error(refusal);
		if (stated.status === "rejected") throw stated.reason;
		return stated.value;
	}

	/** The refusal to act on `page` or read it: in a browser this instance attached to, where no web address served it, and in one it launched, where it is a file of the host, which an
	 *  extension's own code can open in it. */
	refusalOf(page: Page): string | undefined {
		if (this.connected()) return unservedPageRefusal(page.url());
		return isLocalFileAddress(page.url()) ? unopenedSchemeRefusal(new URL(page.url()).protocol) : undefined;
	}

	/** Throws where `require` does, and where a tab the attached browser opens would follow a redirect that a bound of the call doesn't admit. */
	// C-DECISION: the person's browser opens the tab, so its redirects can't be held, and a bounded call is refused instead of opened unchecked.
	requireInTab(address: URL): void {
		this.require(address);
		if (boundsRedirectsOf(address)) throw new Error(REDIRECTS_NOT_HELD);
	}

	/** Runs `go`, the navigation of `page` to `address`. In a call whose connections are bounded, the browser asks whether each address the page's own
	 *  document is requested from may be opened, the address of each redirect among them. The request of an address that `require` throws for isn't sent,
	 *  and its refusal is thrown. */
	async through<T>(page: Page, address: URL, go: () => Promise<T>): Promise<T> {
		if (!boundsRedirectsOf(address)) return go();
		const cdp = await page
			.context()
			.newCDPSession(page)
			.catch((err: unknown) => {
				throw new Error(`${REDIRECTS_NOT_HELD}: ${errorDetail(err)}`);
			});
		let stopped: { by: unknown } | undefined;
		const stop = (by: unknown): void => void (stopped ??= { by });
		// The browser reports a request outside the call that navigates, and what bounds the call is read from the call.
		const admits = AsyncLocalStorage.bind((requested: string): boolean => {
			try {
				this.require(new URL(requested));
				return true;
			} catch (err) {
				stop(err);
				return false;
			}
		});
		try {
			const { frameTree } = await cdp.send("Page.getFrameTree");
			cdp.on("Fetch.requestPaused", ({ requestId, request, frameId }) => {
				const sent = frameId !== frameTree.frame.id || admits(request.url);
				void (sent ? cdp.send("Fetch.continueRequest", { requestId }) : cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" })).catch(stop);
			});
			await cdp.send("Fetch.enable", { patterns: [{ resourceType: "Document" }] });
			const gone = await go().catch((err: unknown) => {
				throw stopped === undefined ? err : stopped.by;
			});
			if (stopped !== undefined) throw stopped.by;
			return gone;
		} finally {
			await cdp.detach();
		}
	}
}
