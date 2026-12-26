/** What a page of the browser may open in a call: an address the call's actions and the bounds of its connections admit, and each address a redirect leads to. */
import { AsyncLocalStorage } from "node:async_hooks";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext, Page, Route } from "playwright";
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

/** The refusal of a page that could show any file of the host, since this instance doesn't judge the files the page asks for. */
export const UNHELD_FILE_PAGE =
	"no web address served this page, and this instance doesn't judge the files such a page asks for in this browser, so the page could show any file of the host. To show a file, serve it, as `serve files at` does, and open its web address";

/** The refusal to read the page at `address`, or to state what it is, in a browser whose requests for files this instance doesn't judge. */
// C-DECISION: a page of a file can write the file's text in a document of any address but a web address, as a `blob:` or an `about:` one, so there a page is read only where a web address served it.
export const unjudgedPageRefusal = (address: string | undefined): string | undefined => (address !== undefined && isWebAddress(address) ? undefined : UNHELD_FILE_PAGE);

/** The error of a request for a file that a page may not show, as Playwright names it. */
const NOT_SHOWN = "blockedbyclient";

/** What receives the requests of a page whose address, of the scheme `scheme`, states its document or wraps another address. */
export const ownDocumentReceiver = (scheme: string): string => `a host from which a page at a ${scheme} address loads`;

/** The refusal to open a page in a call whose connections are bounded, in a browser that follows a redirect before this instance can admit it. */
export const REDIRECTS_NOT_HELD =
	"the call's connections are bounded, and this instance can't check where a redirect leads before this browser follows it. Open the page in a Chromium browser that this instance launches";

/** Returns whether what bounds the call's connections decides where a page at `address` may be redirected. */
const boundsRedirectsOf = (address: URL): boolean => isWebAddress(address.href) && isConnectionBounded();

/** The refusal of the page of a file to a call that acts with less than all of the instance's own authority. */
// C-DECISION: a page of a file opens, and is acted on, only for a call that acts as the instance itself, such as a line that opens the report it saved. What the page shows states no
// level a caller could be held to. A call from outside, and each line that runs under one, acts with its caller's authority and is refused.
const ownWorkRefusal = (): string | undefined => (isOwnWork(inCall()) ? undefined : unopenedSchemeRefusal(FILE_SCHEME));

/** What the pages of a session in `world` open and show. `connected` states whether its browser is one this instance attached to. */
// C-DECISION: a file that a page asks for is judged as each request is made, by the one route of the page's context, since a frame, an image, a link, a script or the tab's history
// asks for one and the browser has read it before anything can judge what the page shows. The route is set before the first page of a file opens, as only the page of a file asks for one.
export class PageOpening {
	/** The contexts whose requests for files a route judges, each with whether its browser asked the route about the page of a file that a step opened. */
	readonly #routed = new WeakMap<BrowserContext, { asked: boolean }>();
	/** The path of the file whose page a step opened last. */
	#opened: string | undefined;
	/** The pages that showed a file, and the windows such a page opened, each of which it may have written a file's text in. */
	readonly #ofFiles = new WeakSet<Page>();

	constructor(
		private readonly world: TWorld,
		private readonly connected: () => boolean,
	) {}

	/** Throws where `address` is of a scheme a step doesn't open, where it is an extension's page in a call that may not read the host's files, where it is
	 *  a file of the host that `requireFile` doesn't admit, or where what bounds the call's connections doesn't admit one to the web address it is. */
	// C-DECISION: an address of any scheme but these is refused for every caller, a feature among them, so a scheme that wraps another, as `view-source:`
	// does, opens no file.
	// C-DECISION: a `data:` address holds a document the model wrote, whose images and scripts load from any host the document names, so a model's turn that
	// reads above public is refused one as it is refused another host's address.
	require(address: URL): void {
		if (!OPENED_SCHEMES.has(address.protocol)) throw new Error(unopenedSchemeRefusal(address.protocol));
		if (address.protocol === EXTENSION_SCHEME) requireHeld(this.world, READ_FILES_ACTION);
		if (address.protocol === FILE_SCHEME) this.#requireFile(fileURLToPath(address));
		if (isWebAddress(address.href)) admitConnection("the page a step opens", address);
		else if (!HELD_SCHEMES.has(address.protocol)) refuseTurnOutside(ownDocumentReceiver(address.protocol));
	}

	/** Throws where `refusalOf` returns a refusal of `page`. */
	requireShown(page: Page): void {
		const refusal = this.refusalOf(page);
		if (refusal !== undefined) throw new Error(refusal);
	}

	/** The refusal to act on `page` or read it: in a browser this instance attached to, where no web address served it, and in one it launched, where it shows a file of the host, or may hold the
	 *  text of one, and the browser doesn't ask about each file or the call doesn't act with all of the instance's own authority. */
	refusalOf(page: Page): string | undefined {
		if (this.connected()) return unjudgedPageRefusal(page.url());
		if (!this.#showsFile(page)) return undefined;
		return this.#routed.get(page.context())?.asked ? ownWorkRefusal() : UNHELD_FILE_PAGE;
	}

	/** Whether a frame of `page` is a file, or the page showed one or was opened by a page that did, and shows a document that no web address served, which such a page may have written. */
	#showsFile(page: Page): boolean {
		return page.frames().some((frame) => isLocalFileAddress(frame.url())) || (this.#ofFiles.has(page) && !isWebAddress(page.url()));
	}

	/** Throws in a browser this instance attached to, in a call that acts with less than all of the instance's own authority, and where a step may not read the file at `path` or `path`
	 *  leads to it through a link. */
	#requireFile(path: string): void {
		if (this.connected()) throw new Error(UNHELD_FILE_PAGE);
		const refusal = ownWorkRefusal();
		if (refusal !== undefined) throw new Error(refusal);
		if (!this.#mayRead(path)) throw new Error(unreachedPathRefusal("read", path));
	}

	/** Whether a step may read the file at `path`, which no link leads to. */
	#mayRead(path: string): boolean {
		const judged = hostFilesOf(this.world).judged(["read"], "name", path);
		return typeof judged === "string" && resolve(judged) === path;
	}

	/** Judges each request for a file in `context` from now on, and notes each page of it that shows one. */
	async #judgeFiles(context: BrowserContext): Promise<void> {
		if (this.#routed.has(context)) return;
		const routed = { asked: false };
		await context.route(
			(address) => address.protocol === FILE_SCHEME,
			(route) => this.#asked(route, routed),
		);
		this.#routed.set(context, routed);
		for (const page of context.pages()) this.#watch(page);
		context.on("page", (page) => this.#watch(page));
	}

	/** Passes on the request of a file that a step may read, and refuses every other one, also one whose address names no file of this host. */
	async #asked(route: Route, routed: { asked: boolean }): Promise<void> {
		const refusal = this.#partRefusal(route.request().url(), routed);
		if (refusal === undefined) return await route.fallback();
		this.world.eventLogger.warn(`the page of a file didn't load a part: ${refusal}`);
		await route.abort(NOT_SHOWN);
	}

	#partRefusal(address: string, routed: { asked: boolean }): string | undefined {
		try {
			const path = fileURLToPath(address);
			if (path === this.#opened) routed.asked = true;
			return this.#mayRead(path) ? undefined : unreachedPathRefusal("read", path);
		} catch (error) {
			return `${address}: ${errorDetail(error)}`;
		}
	}

	#watch(page: Page): void {
		page.on("framenavigated", (frame) => {
			if (isLocalFileAddress(frame.url())) this.#ofFiles.add(page);
		});
		page.on("popup", (opened) => {
			if (this.#showsFile(page)) this.#ofFiles.add(opened);
		});
	}

	/** Throws where `require` does, where `address` is a file of the host, and where a tab the attached browser opens would follow a redirect that a bound of the call doesn't admit. */
	// C-DECISION: the person's browser opens the tab, so its redirects can't be held, and a bounded call is refused instead of opened unchecked.
	requireInTab(address: URL): void {
		if (isLocalFileAddress(address.href)) throw new Error(UNHELD_FILE_PAGE);
		this.require(address);
		if (boundsRedirectsOf(address)) throw new Error(REDIRECTS_NOT_HELD);
	}

	/** Runs `go`, the navigation of `page` to `address`. Where that is a file, each file the page asks for is judged, and the opening is refused where the browser didn't ask about the page itself. In a call whose connections are bounded, the browser asks whether each address the page's own
	 *  document is requested from may be opened, the address of each redirect among them. The request of an address that `require` throws for isn't sent,
	 *  and its refusal is thrown. */
	async through<T>(page: Page, address: URL, go: () => Promise<T>): Promise<T> {
		if (address.protocol === FILE_SCHEME) {
			this.#opened = fileURLToPath(address);
			await this.#judgeFiles(page.context());
			const gone = await go();
			this.requireShown(page);
			return gone;
		}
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
