/** What a page of the browser may open in a call: an address the call's actions and the bounds of its connections admit, and each address a redirect leads to. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Page } from "playwright";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { requireHeld } from "@haibun/core/lib/steps/pipelines/gate.js";
import { admitConnection, isConnectionBounded, turnBound } from "@haibun/core/lib/domains/capability-context.js";
import { outsideReceiver, refuseTurnAbove } from "@haibun/core/lib/conversation/domains/egress-ceiling.js";
import { isWebAddress } from "@haibun/core/lib/domains/web-address.js";
import type { TWorld } from "@haibun/core/lib/world.js";

/** The schemes of an address a page opens without reading the host: a web address, and a document the address itself or the page holds. */
const OPENED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "about:", "data:", "blob:"]);

/** The schemes of an address that doesn't state a document of its own: a page the browser or the page already holds, and a file of the host. */
const HELD_SCHEMES: ReadonlySet<string> = new Set(["about:", "blob:", "file:"]);

/** What receives the requests of a page whose address, of the scheme `scheme`, states its document or wraps another address. */
export const ownDocumentReceiver = (scheme: string): string => `a host from which a page at a ${scheme} address loads`;

/** The refusal to open a page in a call whose connections are bounded, in a browser that follows a redirect before this instance can admit it. */
export const REDIRECTS_NOT_HELD =
	"the call's connections are bounded, and this instance can't check where a redirect leads before this browser follows it. Open the page in a Chromium browser that this instance launches";

/** Returns whether what bounds the call's connections decides where a page at `address` may be redirected. */
const boundsRedirectsOf = (address: URL): boolean => isWebAddress(address.href) && isConnectionBounded();

/** The opening of a page in a call of `world`. */
export class PageOpening {
	constructor(private readonly world: TWorld) {}

	/** Throws where opening `address` reads a file of the host, or a page of the browser's own, in a call that may not read the host's files, or where
	 *  what bounds the call's connections doesn't admit one to the web address it is. */
	// C-DECISION: an address of any scheme but these requires the read of the host's files, so a scheme that wraps another, as `view-source:` does,
	// doesn't open a file for a caller that may only act on the page.
	// C-DECISION: a `data:` address holds a document the model wrote, whose images and scripts load from any host the document names, so a model's turn that
	// reads above public is refused one as it is refused another host's address.
	require(address: URL): void {
		if (!OPENED_SCHEMES.has(address.protocol)) requireHeld(this.world, READ_FILES_ACTION);
		if (isWebAddress(address.href)) admitConnection("the page a step opens", address);
		else if (!HELD_SCHEMES.has(address.protocol)) refuseTurnAbove(outsideReceiver(ownDocumentReceiver(address.protocol)), turnBound());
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
