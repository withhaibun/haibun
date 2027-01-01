/**
 * A feature's session with the browser: the tab its steps act in, the page each tab shows, one action at a time on a
 * page, the tab in front, the container a step scopes its finds to, the errors the page threw during a step, and the
 * pages a relayed browser drives until the outermost step that drove them ends.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { ConsoleMessage, Download, Locator, Page } from "playwright";
import { admitApart, inCall, isTurnHeld, type TStepInFlight } from "@haibun/core/lib/domains/capability-context.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { VideoStartArtifact } from "@haibun/core/lib/domains/protocol.js";
import type { TBrowserPages, TTwin } from "../ports.js";
import { concernCatalogOf } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { outsideRequestSaid } from "../domains/browser-reach.js";
import type { TPageTargets } from "../derivations/page-target.js";
import type { ContainerScope } from "./container-scope.js";
import type { TLocatedTarget, TLocating } from "./locate.js";
import { PageOpening } from "./page-opening.js";
import { PAGE_USE, PageHold, type TPageUse } from "./page-hold.js";

/** What a refusal names where a page would act apart from the call that uses it. */
export const PAGE_APART = "a page";

/** Where a step finds elements: within the container `in {container}, {what}` names, or on the page. */
export type TPageScope = Page | Locator;
/** An action on the page. */
export type TPageAction<TReturn> = (page: Page) => TReturn | Promise<TReturn>;

type TSessionContext = {
	world: TWorld;
	/** The pages of a feature, made where the session opens its first page in it. */
	openPages: () => TBrowserPages;
	captureVideo: boolean;
	/** Whether a relay drives the browser: its pages are let go once the outermost step that drove them ends. */
	relayed: () => boolean;
	/** The twin that copies what a step locates, where actuality keeps one. */
	twin: () => TTwin | undefined;
};

export class BrowserSession implements TLocating {
	/** The tab of the current step's actions. */
	tab = 0;
	/** The uncaught errors the page threw since the feature started. A step during which one is thrown fails. */
	browserErrors: string[] = [];
	/** How many errors were thrown before the current step. */
	errorMark = 0;
	/** The targets the current step located, each with its locator, in the order it located them. */
	#located: TLocatedTarget[] = [];
	extraHTTPHeaders: Record<string, string> = {};
	apiUserAgent: string | undefined;
	/** The download a step expects, which the step that receives it saves, or the failure of the wait for it. */
	expectedDownload: Promise<{ download: Download } | { failed: string }> | undefined;
	/** The files the feature's downloads were saved to, which its end removes. */
	downloaded: string[] = [];
	/** What the session's pages open and show. */
	readonly opening: PageOpening;
	readonly #context: TSessionContext;
	#pages: TBrowserPages | undefined;
	#videoStartEmitted = false;
	/** The page in front, where a step's action brought it there; undefined once another page may be in front. */
	#front: Page | undefined;
	/** The outermost steps whose calls drove the relayed browser, held until the last of them ends. */
	readonly #drivingFor = new Set<string>();
	readonly #boundPages = new WeakSet<Page>();
	/** The container `in {container}, {what}` scopes the finds of the calls it wraps to, with the way and value that named it, so
	 *  a re-entry of the same `in` step keeps the scope rather than finding the container again inside it. Each call chain
	 *  holds its own, so a call outside the statement doesn't act inside it, and the statement doesn't hold the page. */
	readonly #container = new AsyncLocalStorage<ContainerScope>();
	/** The pages the current call chain holds, so an action nested in another doesn't wait behind it. */
	readonly #holding = new AsyncLocalStorage<Set<Page>>();
	/** The pages a model's turn acted on whose requests are held. */
	readonly #hold = new PageHold();
	/** The last action queued on each page. */
	readonly #queues = new WeakMap<Page, Promise<unknown>>();

	constructor(context: TSessionContext) {
		this.#context = context;
		this.opening = new PageOpening(context.world, () => this.#pages?.connected === true);
	}

	/** The page targets the concern catalog declares, by which a step finds the elements of a declared concern. */
	get targets(): TPageTargets {
		return concernCatalogOf(this.#context.world).targets;
	}

	/** The feature's pages, where the session disclosed one. */
	get pages(): TBrowserPages | undefined {
		return this.#pages;
	}

	hasPage(tab: number): boolean {
		return this.#pages !== undefined && this.#pages.hasPage(this.#context.world.tag.featureNum, tab);
	}

	/** The current tab's page, opened where the tab doesn't hold one. */
	async page(): Promise<Page> {
		const { world, captureVideo, relayed } = this.#context;
		const driving = relayed() ? inCall()?.step?.outermost : undefined;
		if (driving !== undefined) this.#drivingFor.add(driving);
		const { featureNum } = world.tag;
		const opening = !this.hasPage(this.tab);
		this.#pages ??= this.#context.openPages();
		const pages = this.#pages;
		const page = await pages.page(featureNum, this.tab);
		if (opening) {
			// A page that opens may come to the front, so the next action brings its own page there.
			this.#front = undefined;
			if (Object.keys(this.extraHTTPHeaders).length > 0) await page.context().setExtraHTTPHeaders(this.extraHTTPHeaders);
			if (captureVideo && !this.#videoStartEmitted) this.#emitVideoStart();
		}
		if (!this.#boundPages.has(page)) {
			this.#boundPages.add(page);
			page.on("popup", async (popup: Page) => {
				const loaded = await popup.waitForLoadState().then(
					() => true,
					(error: unknown) => {
						// A window that closes before it loads, by its own script or as the feature ends, isn't a tab.
						if (popup.isClosed()) return false;
						throw error;
					},
				);
				if (!loaded) return;
				this.newTab();
				this.#front = undefined;
				pages.registerPopup(featureNum, this.tab, popup);
			});
			page.on("close", () => {
				if (this.#front === page) this.#front = undefined;
			});
			// An adopted page's errors and console are its owner's browsing, not actuality's. What the page writes to its console
			// reaches actuality's log, which then shows what the page reported as a step went wrong. The page reads at the browser's
			// authority, so its console is confidential, whatever the ceiling of the call that delivers the message.
			if (!pages.isAdopted(page)) {
				page.on("pageerror", (error: Error) => this.browserErrors.push(error.stack ?? error.message));
				page.on("console", (message: ConsoleMessage) => world.eventLogger.debugPrivate(`[browser ${message.type()}] ${message.text()}`));
			}
		}
		return page;
	}

	/** Runs one action on the page, after any action another caller is running on it: every caller of a running instance
	 *  shares its page. An action nested in another, such as the steps `in {container}, {what}` runs, holds the page
	 *  already and runs at once. Within a container, the page is the container's page. An action that doesn't state its use of the
	 *  page is an input, the use a model's turn is refused where a read isn't (`PageHold`). */
	async withPage<TReturn>(action: TPageAction<TReturn>, use: TPageUse = PAGE_USE.input): Promise<TReturn> {
		return await this.withScope((_scope, page) => action(page), use);
	}

	/** Reads what the browser states of the page of the tab `tab`, its address or its title, or returns undefined where that tab is absent: a read never opens one. */
	// C-DECISION: the read doesn't wait for the action that has the page, since it needs no drawing, and that action may wait for what the read's own caller shows.
	async readTab<TReturn>(tab: number, read: TPageAction<TReturn>): Promise<TReturn | undefined> {
		const page = await this.#pageOf(tab);
		return page === undefined ? undefined : await this.opening.readShown(page, () => read(page));
	}

	/** Runs `listen` on the page as a read, and passes each thing it hears of the page to `hear`, only where the session holds pages and `PageOpening` doesn't refuse the page at that moment. */
	async listenToPage<THeard, TReturn>(listen: (page: Page, heard: (said: THeard) => void) => Promise<TReturn>, hear: (said: THeard) => void): Promise<TReturn> {
		return await this.withPage((page) => listen(page, (said) => (this.#pages === undefined || this.opening.refusalOf(page) !== undefined ? undefined : hear(said))), PAGE_USE.read);
	}

	async #pageOf(tab: number): Promise<Page | undefined> {
		return this.hasPage(tab) ? await this.#pages?.page(this.#context.world.tag.featureNum, tab) : undefined;
	}

	/** Runs a read that a line's end makes, of the current tab's page, or returns undefined where that page is closed, is its owner's browsing, or shows what the line's caller may not read. */
	async readAfterLine<TReturn>(read: TPageAction<TReturn>): Promise<TReturn | undefined> {
		const page = await this.#pageOf(this.tab);
		if (page === undefined || page.isClosed() || this.#pages?.isAdopted(page) === true || this.opening.refusalOf(page) !== undefined) return undefined;
		return await this.#inTurn(page, read, PAGE_USE.read);
	}

	/** Runs one action on `page` after any other caller's, or at once where the call chain holds the page. */
	async #inTurn<TReturn>(page: Page, action: TPageAction<TReturn>, use: TPageUse): Promise<TReturn> {
		const held = this.#holding.getStore();
		if (held?.has(page)) return await this.#act(page, action, use);
		const queued = this.#queues.get(page);
		const after = queued === undefined ? Promise.resolve() : queued;
		const turn = after.then(() => this.#holding.run(new Set([...(held === undefined ? [] : held), page]), () => this.#act(page, action, use)));
		this.#queues.set(
			page,
			turn.catch((): void => undefined),
		);
		return await turn;
	}

	/** Runs one action where a step finds elements, as `withPage` runs one on the page. The action waits for its container, as it waits for its target. */
	async withScope<TReturn>(action: (scope: TPageScope, page: Page) => TReturn | Promise<TReturn>, use: TPageUse = PAGE_USE.input): Promise<TReturn> {
		const container = this.#container.getStore();
		if (container === undefined) return await this.#inTurn(await this.page(), (page) => action(page, page), use);
		return await this.#inTurn(container.page, async (page) => action(await container.element(true), page), use);
	}

	/** Reads the elements that are there now, where a step finds elements, without a wait for one or for its container to arrive. */
	// X-DECISION: as `readTab`, the read doesn't wait for the action that has the page. A reader's read proves a waypoint by such a read
	// (`proveWaypoint`) while a step that has the page waits for what that reader shows, so a read in the page's turn ends neither.
	async readNow<TReturn>(read: (scope: TPageScope) => TReturn | Promise<TReturn>): Promise<TReturn> {
		const container = this.#container.getStore();
		if (container !== undefined) return await this.opening.readShown(container.page, async () => read(await container.element(false)));
		const page = await this.page();
		return await this.opening.readShown(page, () => read(page));
	}

	/** The container the current call chain's finds are scoped to, where it is within one. */
	get container(): ContainerScope | undefined {
		return this.#container.getStore();
	}

	/** Runs `run` with its finds scoped to `container`, in its own call chain. */
	withinScope<T>(container: ContainerScope, run: () => Promise<T>): Promise<T> {
		return this.#container.run(container, run);
	}

	/** Makes a new tab current: the first after the current one that actuality doesn't hold open, so a tab opened from an
	 *  earlier one, as a page's popup, doesn't take the place of one opened after it. */
	newTab(): void {
		let tab = this.tab + 1;
		while (this.hasPage(tab)) tab++;
		this.tab = tab;
	}

	/** A new feature's session: its first tab, without errors, video or the last feature's request headers. */
	startFeature(): void {
		this.tab = 0;
		this.browserErrors = [];
		this.#videoStartEmitted = false;
		this.extraHTTPHeaders = {};
		this.apiUserAgent = undefined;
	}

	/** Marks where the current step's errors start. A feature's line clears the targets the last line located; a step the line calls
	 *  adds to the line's, so the line's end reads every target the line and its calls located. */
	beforeStep(line: boolean): void {
		this.errorMark = this.browserErrors.length;
		if (line) this.#located = [];
	}

	/** Keeps a target the current line located. */
	located(target: TLocatedTarget): void {
		this.#located.push(target);
	}

	/** The targets the current line located. */
	stepLocated(): readonly TLocatedTarget[] {
		return this.#located;
	}

	/** The errors the page threw during the current step. */
	stepErrors(): string[] {
		return this.browserErrors.slice(this.errorMark);
	}

	/** Fails the current step once for `origin`, which one of its pages requested and its browser refused. */
	requestedOutside(origin: string): void {
		const said = outsideRequestSaid(origin);
		if (!this.stepErrors().includes(said)) this.browserErrors.push(said);
	}

	/** Lets go of the relayed browser once the outermost step of the last call that drove it ends: the debugger leaves its
	 *  tabs, and with it Chrome's debugging infobar, until a step drives it again. A turn's calls run within its step, so
	 *  they drive it on one connection. */
	async releaseAfter(step: TStepInFlight | undefined): Promise<void> {
		if (!step || step.outermost !== step.seqPath || !this.#drivingFor.delete(step.seqPath) || this.#drivingFor.size > 0) return;
		this.#front = undefined;
		if (this.#pages) await this.#pages.disconnect();
	}

	/** Closes the feature's context and its pages, ends the session's pages, and lets go of the browser: a launched browser stays for
	 *  the next feature, which opens a context of its own, so a feature doesn't wait for a browser to launch. */
	async close(): Promise<void> {
		const pages = this.#pages;
		if (pages === undefined) return;
		this.#pages = undefined;
		this.#front = undefined;
		await pages.closeContext(this.#context.world.tag.featureNum);
		await pages.release();
	}

	/** Runs one action on the page with its tab in front, since a browser doesn't draw a page in a background tab, and an
	 *  action such as a click waits for the page to draw. A page another tab took the front from comes back to it first. A page is acted on and
	 *  read only where `PageOpening` doesn't refuse what it shows, unless the action opens another document or asks for the address to open one from. */
	// C-DECISION: a page signs its own calls, which state the actions that a person confirms only where a held turn acted on the page (`PageHold`). An input and an opening outside such a turn are refused there.
	async #act<TReturn>(page: Page, action: TPageAction<TReturn>, use: TPageUse): Promise<TReturn> {
		if (use !== PAGE_USE.read && !isTurnHeld()) admitApart(PAGE_APART);
		if (this.#front !== page) {
			await page.bringToFront();
			this.#front = page;
		}
		const twin = this.#context.twin();
		if (this.#container.getStore() === undefined && twin !== undefined) await twin.patchPage(page);
		const acting = () => this.#hold.during(page, use, this.#pages?.isAdopted(page) === true, () => action(page));
		return use === PAGE_USE.open || use === PAGE_USE.address ? await acting() : await this.opening.readShown(page, acting, use === PAGE_USE.input);
	}

	#emitVideoStart(): void {
		const { world } = this.#context;
		const { featureNum } = world.tag;
		this.#videoStartEmitted = true;
		const videoStart = VideoStartArtifact.parse({
			id: `feat-${featureNum}.video-start`,
			timestamp: Date.now(),
			kind: "artifact",
			artifactType: "video-start",
			startTime: 0,
			level: "debug",
		});
		world.eventLogger.artifact(videoStart);
	}
}
