/** What a call does to a page of the browser, and what a model's turn that reads above unrestricted sends through one: an input is made only in a page of this
 *  instance's own origins, and the requests of a page the turn acts on are held to those origins. */
import type { BrowserContext, Page, Request, Route } from "playwright";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { isTurnHeld, refuseTurnAt, refuseTurnOutside, servedOrigins, turnBound } from "@haibun/core/lib/domains/capability-context.js";
import { holdsItsContent } from "@haibun/core/lib/domains/egress.js";
import { isWebAddress } from "@haibun/core/lib/domains/web-address.js";
import { outsideReceiver, refuseTurnAbove } from "@haibun/core/lib/conversation/domains/egress-ceiling.js";
import { turnOfBoth, type TTurn } from "@haibun/core/lib/domains/turn.js";
import { TURN_HEADER, turnHeader } from "@haibun/core/lib/transport/domains/turn-header.js";
import { ownDocumentReceiver } from "./page-opening.js";

/** What an action does to its page: it asks for the page's address alone, it reads the page and puts nothing of the call in it, it opens another document in it, or it makes an input, which puts a
 *  value in the page or triggers an event of it, as a move to another part of its document does. */
export const PAGE_USE = { address: "address", read: "read", open: "open", input: "input" } as const;
export type TPageUse = (typeof PAGE_USE)[keyof typeof PAGE_USE];

/** What receives the requests of a page this instance can't hold, for the reason `why`. */
export const unheldReceiver = (why: string): string => `each host the page requests from, which this instance can't hold (${why})`;
/** Why the requests of a page of a person's own browser aren't held. */
export const ADOPTED = "the browser is a person's own, whose requests are its owner's. Use a Chromium browser that this instance launches";

const [BLANK, ABOUT] = ["about:blank", "about:"];
/** The error a page reads of a request that is held, as Playwright names it. */
const REFUSED = "blockedbyclient";
/** A network condition of the browser that delays or slows nothing. */
const UNSLOWED = { latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
/** The network conditions of a page held to the origins `own`: a request or a socket of one of them connects, and every other one is offline. The browser
 *  takes the first condition whose pattern an address matches, and an empty pattern matches each address. */
const heldTo = (own: ReadonlySet<string>) => [
	...[...own].flatMap((origin) => [origin, origin.replace(/^http/, "ws")]).map((origin) => ({ urlPattern: `${origin}/*`, offline: false, ...UNSLOWED })),
	{ urlPattern: "", offline: true, ...UNSLOWED },
];

/** A page a turn acted on: the origins its requests are held to, the limit of every turn that acted on it, the addresses of other hosts the page asked to open in its
 *  place during an action, and the end of the hold. */
type THeld = { readonly own: ReadonlySet<string>; turn: TTurn; readonly refused: string[]; readonly end: () => Promise<void> };

/** The page `request` is made in, or undefined where Playwright doesn't give it, as for the first request of a page another one opens. */
function pageOf(request: Request): Page | undefined {
	try {
		const page = request.frame().page();
		return page.context().pages().includes(page) ? page : undefined;
	} catch {
		// Playwright throws for a request whose frame it doesn't give yet, which `#passes` refuses while a page of the context is held.
		return undefined;
	}
}

/** Throws in a call of a held turn, unless each frame of `page` shows a document of this instance's own origins. */
// C-DECISION: each frame is checked and not only the one that receives the input, since a page moves its focus between the check and a key's press.
function requireOwnFrames(page: Page): void {
	for (const frame of page.frames()) {
		const address = new URL(frame.url() === "" ? BLANK : frame.url());
		// The document of a frame at an `about:` address is written by the frame that holds it, which is checked as each other one is.
		if (address.protocol === ABOUT && frame.parentFrame() !== null) continue;
		if (isWebAddress(address.href)) refuseTurnAt(address);
		else if (!servedOrigins().includes(address.origin)) refuseTurnOutside(ownDocumentReceiver(address.protocol));
	}
}

/** The pages of a session that a held turn acted on (`isTurnHeld`). */
// C-DECISION: a hold lasts after the call that starts it, since a page's timer or a slow script makes a request later. It ends as a call outside such a
// turn opens another document in the page, which is that caller's act, or as the page closes.
// C-DECISION: a page's requests are held in two ways, since neither holds each one: the browser's network conditions hold a redirect and a socket, which
// Playwright's route isn't asked about, and the route holds a worker's fetch and the first request of a window the page opens.
export class PageHold {
	readonly #held = new Map<Page, THeld>();
	/** The windows held pages opened. The conditions of the page that opens a window don't apply to it, so it doesn't make a request until a call opens an address in it. */
	readonly #windows = new WeakSet<Page>();
	readonly #routed = new WeakSet<BrowserContext>();

	/** Runs `act`, an action of the use `use`, on `page`, which `adopted` states is a person's own. In a held turn, an input is refused outside this instance's
	 *  own origins, and an input and an opening each hold the page's requests. An action during which a held page asks to open another host's address in its
	 *  place throws the turn's refusal of it. */
	async during<T>(page: Page, use: TPageUse, adopted: boolean, act: () => T | Promise<T>): Promise<T> {
		if (use === PAGE_USE.address || use === PAGE_USE.read) return await act();
		if (isTurnHeld()) {
			if (use === PAGE_USE.input) requireOwnFrames(page);
			await this.#hold(page, adopted);
		} else if (use === PAGE_USE.open) return await this.#leaving(page, act);
		const [held, turn] = [this.#held.get(page), turnBound()];
		if (held === undefined) return await act();
		// The page can hold what each turn put in it, a turn that isn't held among them.
		if (turn !== undefined) held.turn = turnOfBoth(held.turn, turn);
		held.refused.length = 0;
		const [acted] = await Promise.allSettled([Promise.resolve().then(act)]);
		const [refused] = held.refused;
		if (refused !== undefined) refuseTurnAbove(outsideReceiver(new URL(refused).hostname), held.turn);
		if (acted.status === "rejected") throw acted.reason;
		return acted.value;
	}

	async #hold(page: Page, adopted: boolean): Promise<void> {
		const turn = turnBound();
		if (turn === undefined || this.#held.has(page)) return;
		if (adopted) return refuseTurnOutside(unheldReceiver(ADOPTED));
		await this.#holdTo(page, { own: new Set(servedOrigins()), turn }).catch((err: unknown) => refuseTurnOutside(unheldReceiver(errorDetail(err))));
	}

	/** Holds the requests of `page` to the origins `own`, as those of a page that turns of the limit `turn` acted on. */
	async #holdTo(page: Page, { own, turn }: Pick<THeld, "own" | "turn">): Promise<void> {
		const end = await this.#networkHeld(page, own);
		const [asked, opened] = [(request: Request) => this.#noteOpening(page, request), (window: Page) => void this.#windows.add(window)];
		page.on("request", asked).on("popup", opened);
		page.on("close", () => this.#held.delete(page));
		this.#windows.delete(page);
		this.#held.set(page, {
			own,
			turn,
			refused: [],
			end: async () => {
				page.off("request", asked).off("popup", opened);
				await end();
			},
		});
	}

	/** Holds the network of `page`, and of what it opens in its context, to the origins `own`, and returns what ends the page's conditions. */
	async #networkHeld(page: Page, own: ReadonlySet<string>): Promise<() => Promise<void>> {
		const context = page.context();
		if (!this.#routed.has(context)) {
			await context.route("**/*", (route) => this.#passes(context, route));
			this.#routed.add(context);
		}
		const cdp = await context.newCDPSession(page);
		await cdp.send("Network.enable");
		await cdp.send("Network.emulateNetworkConditionsByRule", { matchedNetworkConditions: heldTo(own) });
		return () => cdp.detach();
	}

	/** Passes a request on unless a held page makes it to another host. A held page's request to this instance states the turn that acted on the page, which the
	 *  page's own calls don't state, so what they send is held to the turn as a call of the turn is. */
	async #passes(context: BrowserContext, route: Route): Promise<void> {
		const request = route.request();
		const page = pageOf(request);
		const held = page === undefined ? undefined : this.#held.get(page);
		const ofAWindow = page === undefined ? [...this.#held.keys()].some((other) => other.context() === context) : this.#windows.has(page);
		if (ofAWindow) return await route.abort(REFUSED);
		if (held === undefined || holdsItsContent(request.url())) return await route.fallback();
		if (!held.own.has(new URL(request.url()).origin)) return await route.abort(REFUSED);
		await route.fallback({ headers: { ...request.headers(), [TURN_HEADER]: turnHeader(held.turn) } });
	}

	/** Notes an address that `request` asks to open in the place of `page`, itself or as a redirect leads to it, where it isn't one of the held origins. */
	#noteOpening(page: Page, request: Request): void {
		const held = this.#held.get(page);
		if (held === undefined || !request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
		if (!held.own.has(new URL(request.url()).origin)) held.refused.push(request.url());
	}

	/** Runs `act`, which opens another document in `page` outside a held turn, and ends the page's hold for it. The page is held again where its document stays, as
	 *  where the browser saves the file it opened. */
	// C-DECISION: the tab's history forgets each document before the one opened, so a person can't go back to them, since the browser fills in the fields of a
	// document it opens again with what the turn put in them.
	async #leaving<T>(page: Page, act: () => T | Promise<T>): Promise<T> {
		this.#windows.delete(page);
		const held = this.#held.get(page);
		if (held === undefined) return await act();
		const cdp = await page.context().newCDPSession(page);
		// The browser names each document it loads, and the name stays as the page moves within the document.
		const documentShown = async (): Promise<string> => (await cdp.send("Page.getFrameTree")).frameTree.frame.loaderId;
		const left = await documentShown();
		this.#held.delete(page);
		await held.end();
		try {
			return await act();
		} finally {
			if (!page.isClosed()) {
				await ((await documentShown()) === left ? this.#holdTo(page, held) : cdp.send("Page.resetNavigationHistory"));
				await cdp.detach();
			}
		}
	}
}
