/** What a page of the browser may open in a call: an address the call's actions and the bounds of its connections admit, and each address a redirect leads to. */
import { AsyncLocalStorage } from "node:async_hooks";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { hostFilesOf, unreachedPathRefusal } from "@haibun/core/lib/steps/domains/host-files.js";
import { requireHeld } from "@haibun/core/lib/steps/pipelines/gate.js";
import { admitConnection, inCall, isOwnWork, isConnectionBounded, refuseTurnOutside } from "@haibun/core/lib/domains/capability-context.js";
import { isLocalFileAddress, isWebAddress } from "@haibun/core/lib/domains/web-address.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { EXTENSION_SCHEME } from "./browser-options.js";

/** The scheme of the address of a file of the host. */
const FILE_SCHEME = "file:";

/** The schemes of an address a step opens in a page: a web address, a document the address itself or the page holds, a page of an extension, and a file of the host. */
const OPENED_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "about:", "data:", "blob:", EXTENSION_SCHEME, FILE_SCHEME]);

/** The schemes of an address that doesn't state a document of its own: a page the browser or the page already holds, and a file of the host. */
const HELD_SCHEMES: ReadonlySet<string> = new Set(["about:", "blob:", FILE_SCHEME]);

/** The refusal of an address whose scheme `scheme` a page doesn't open for a step, as one that wraps the address of a file of the host. */
export const unopenedSchemeRefusal = (scheme: string): string =>
	`a step doesn't open a ${scheme} address, since such an address can open any file of the host or a page of the browser's own. Serve the file, as \`serve files at\` does, and open its web address`;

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

	/** Throws where `address` is of a scheme a step doesn't open, where it is an extension's page in a call that may not read the host's files, where it is
	 *  a file of the host that `requireFile` doesn't admit, or where what bounds the call's connections doesn't admit one to the web address it is. */
	// C-DECISION: an address of any scheme but these is refused for every caller, a feature among them, so a scheme that wraps another, as `view-source:`
	// does, opens no file.
	// C-DECISION: a `data:` address holds a document the model wrote, whose images and scripts load from any host the document names, so a model's turn that
	// reads above public is refused one as it is refused another host's address.
	require(address: URL): void {
		if (!OPENED_SCHEMES.has(address.protocol)) throw new Error(unopenedSchemeRefusal(address.protocol));
		if (address.protocol === EXTENSION_SCHEME) requireHeld(this.world, READ_FILES_ACTION);
		if (address.protocol === FILE_SCHEME) this.requireFile(fileURLToPath(address));
		if (isWebAddress(address.href)) admitConnection("the page a step opens", address);
		else if (!HELD_SCHEMES.has(address.protocol)) refuseTurnOutside(ownDocumentReceiver(address.protocol));
	}

	/** Throws where a page shows a file of the host, at the address `shown`, that `requireFile` doesn't admit in the call. */
	// C-DECISION: a page of a file is judged as each action is made on it and not only as a step opens it, since a link, a script or the tab's history leads such a page to another
	// file, and a later call finds it open. The browser itself opens a file only from the page of another.
	requireShown(shown: string): void {
		if (isLocalFileAddress(shown)) this.requireFile(fileURLToPath(shown));
	}

	/** Throws where the call acts with less than all of the instance's own authority, and where a step may not read the file at `path` or `path` leads to it through a link. */
	// C-DECISION: a page opened from a file can lead the browser to any other file of the host, which no directory bounds. So one opens, and is acted on, only for a call that acts as the instance
	// itself, such as a line that opens the report it saved. A call from outside, and each line that runs under one, acts with its caller's authority and is refused.
	private requireFile(path: string): void {
		if (!isOwnWork(inCall())) throw new Error(unopenedSchemeRefusal(FILE_SCHEME));
		const judged = hostFilesOf(this.world).judged(["read"], "name", path);
		if (typeof judged !== "string" || resolve(judged) !== path) throw new Error(unreachedPathRefusal("read", path));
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
