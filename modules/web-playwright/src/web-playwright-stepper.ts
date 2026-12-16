/**
 * The browser's steps: navigating pages, clicking elements, filling forms, reading pages, capturing screenshots, making
 * requests inside the page, and reaching a browser a person attached through the relay. Each step reads its input and
 * calls a pipeline over the session's page; the cycles start and end a feature's session.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { PROCESS_GRANT, AStepper, CycleWhen, READING, StepperKinds, type IHasCycles, type IHasOptions, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { ActionSchema, readAction, type TAction } from "@haibun/core/lib/domains/actions.js";
import { inCall } from "@haibun/core/lib/domains/capability-context.js";
import {
	DOMAIN_FILE_PATH,
	DOMAIN_JSON,
	DOMAIN_LINK,
	DOMAIN_NUMBER,
	DOMAIN_STATEMENT,
	DOMAIN_TEXT,
	DOMAIN_VARIABLE_NAME,
	DOMAIN_VARIABLE_VALUE,
} from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_IMAGE_REFERENCE } from "@haibun/core/lib/domains/media-object.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import {
	actionNotOK,
	actionOKWithProducts,
	boolOrError,
	errorDetail,
	findStepperFromOptionOrKind,
	getStepperOption,
	getStepperOptionName,
	intOrError,
	stringOrError,
} from "@haibun/core/lib/domains/util.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { OK, Origin, type TActionResult } from "@haibun/core/lib/domains/protocol.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import type { IWebServer } from "@haibun/web-server-hono/defs.js";
import type { Page } from "playwright";
import { virtualAuthenticator, type TVirtualAuthenticator } from "./pipelines/virtual-authenticator.js";
import { PAGE_READ, READS_THE_PAGE, WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";
import { DOMAIN_BROWSER_TAB, DOMAIN_BROWSER_TABS, DOMAIN_BROWSER_TAB_TEXT, DOMAIN_RELAY_ATTACHMENT } from "./domains/relay.js";
import {
	DOMAIN_ACCESSIBILITY_SNAPSHOT,
	DOMAIN_JSON_RESPONSE,
	DOMAIN_BROWSER_EXTENSION,
	DOMAIN_BROWSER_PAGE,
	DOMAIN_BROWSER_TYPE,
	DOMAIN_FIND_WAY,
	DOMAIN_CLICK_MODE,
	DOMAIN_AUTHORIZATION_CREDENTIALS,
	DOMAIN_AUTHORIZATION_SCHEME,
	DOMAIN_HTTP_METHOD,
	DOMAIN_HTTP_METHOD_WITH_BODY,
	DOMAIN_HTTP_SAFE_METHOD,
	DOMAIN_HTTP_METHOD_WITHOUT_BODY,
	DOMAIN_HTTP_RESPONSE,
	DOMAIN_KEYBOARD_KEY,
	DOMAIN_MEDIA_TYPE,
	DOMAIN_PAGE_LOCATOR,
	DOMAIN_PAGE_TARGET,
	DOMAIN_PAGE_TEXT,
	DOMAIN_REQUEST_STATE,
	DOMAIN_USER_VERIFICATION_OUTCOME,
	DOMAIN_RUNNING_BROWSER_EXTENSION,
	DOMAIN_URL_GLOB,
	REQUEST_STATE,
	WEB_PAGES,
	WebPlaywrightDomains,
} from "./domains/web-playwright.js";
import { BrowserSession, type TPageAction } from "./pipelines/browser-session.js";
import { browserPages } from "./pipelines/browser-pages.js";
import { connecting, loadedResult, loadingExtension, type TLoadedExtension } from "./pipelines/browser-options.js";
import { expectDownload, receiveDownload } from "./pipelines/downloads.js";
import { runningExtension } from "./pipelines/extension.js";
import { endFeature, writeFeatureArtifact } from "./pipelines/feature-end.js";
import { goBack, goTo, reload, settle } from "./pipelines/navigation.js";
import { TRACE_MEMBER_DOMAINS } from "./pipelines/trace-members.js";
import { pageObserver } from "./pipelines/page-observer.js";
import {
	acceptDialogs,
	blur,
	click,
	clickBy,
	enterInto,
	hoverOver,
	press,
	resizeWindow,
	routeRequests,
	scrollUpAScreen,
	selectOption,
	setTimeouts,
	typeText,
	uploadFile,
	waitFor,
	waitGone,
	withinContainer,
	wheelOver,
	dragOver,
} from "./pipelines/page-input.js";
import { canvasIsEmpty, readThePage, screenshotOf } from "./pipelines/page-reads.js";
import { listTabs, openTab, readTab } from "./pipelines/relay-tabs.js";
import { AUTHORIZATION, authorization, logout, request, requestToken, setExtraHTTPHeaders, type TRestContext, jsonResponse } from "./pipelines/rest.js";
import { captureScreenshot } from "./pipelines/screenshots.js";
import type { TBrowserOptions, TBrowserRelay, TTwin } from "./ports.js";
import { browserPorts, closeBrowsers, serveRelay, type TBrowserPorts } from "./root.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

/** The action that attaches a browser a person runs to the relay. */
const WEB_PLAYWRIGHT_ATTACH: TAction = ActionSchema.parse(WEB_PLAYWRIGHT_ACTIONS.attach);

const WEB_PAGE = "webpage";
const HTTP = "HTTP";
/** Step names linked by accessibility snapshots to interact with inspected elements. */
const SNAPSHOT_ACTIONS = ["click", "clickBy", "setValue", "press", "selectionOption", "gotoPage", "goBack", "takeScreenshot"] as const;
/** Action result marker designating a page state change returned from browser evaluation. */
const ANSWERED_BY_THE_PAGE = { answeredBy: READS_THE_PAGE };
/** Browser command-line arguments to launch developer tools focused on the network panel when requested. */
const DEVTOOLS_ARGS = ["--auto-open-devtools-for-tabs", "--devtools-flags=panel-network", "--remote-debugging-port=9223"];
const ARGS_SEPARATOR = ";";

/** The grant of a step that opens a page: the child process of the browser it launches where no browser runs. A step that connects to a
 *  running browser, drives a person's attached browser or sets what a later launch reads doesn't launch one. */
const LAUNCHES_BROWSER = [PROCESS_GRANT.childProcess];

/** Configuration option key to start the WebSocket relay for external browser attachment. */
const BROWSER_RELAY = "BROWSER_RELAY";

export class WebPlaywright extends AStepper implements IHasOptions, IHasCycles {
	/** It loads pages, so a feature that runs its steps reads the browser bundles a page loads. */
	kind = StepperKinds.BROWSER;
	static readonly PERSISTENT_DIRECTORY = "PERSISTENT_DIRECTORY";
	description = "Navigate pages, click elements, fill forms, capture screenshots, and make REST API calls";
	cyclesWhen = { startActuality: CycleWhen.FIRST - 1, startFeature: CycleWhen.FIRST - 1 };
	options = {
		TWIN: { desc: "copy each element a step locates into a twin page", parse: (input: string) => boolOrError(input) },
		// A run that starts another runs its browsers as it runs its own.
		HEADLESS: { desc: "run browsers without a window (true, false)", default: "true", inherited: true, parse: (input: string) => boolOrError(input) },
		CHANNEL: {
			desc: "the browser channel to launch, as chromium for Chromium's full browser without a window, which shows a PDF where the headless shell downloads it",
			parse: (input: string) => stringOrError(input),
		},
		DEVTOOLS: { desc: "show browser devtools (true or false)", parse: (input: string) => boolOrError(input) },
		[WebPlaywright.PERSISTENT_DIRECTORY]: {
			directory: true,
			desc: "the directory of a launched browser's profile, kept across runs",
			parse: (input: string) => stringOrError(input),
		},
		ARGS: { desc: "the browser's arguments, separated by semicolons", parse: (input: string) => stringOrError(input) },
		CAPTURE_VIDEO: { desc: "capture video for every agent", parse: (input: string) => boolOrError(input), dependsOn: [StepperKinds.STORAGE] },
		TIMEOUT: { desc: "browser timeout for each step, in milliseconds (unset, Playwright's)", parse: (input: string) => intOrError(input) },
		[StepperKinds.STORAGE]: { desc: "Storage for output", parse: (input: string) => stringOrError(input) },
		[BROWSER_RELAY]: {
			desc: "serve the relay a person's extension attaches their browser through on each feature's web server, over `/rpc` as `relay.attach` and `relay.send`, which require `WebPlaywright:attach`, and drive that browser from the feature's first page (true, false). Actuality never closes the attached browser's pages or context, and a step that needs the browser is refused while one isn't attached",
			parse: (input: string) => boolOrError(input),
		},
	};
	captureVideo = false;
	/** Whether each feature serves the relay through which a person's browser attaches. */
	servesRelay = false;
	twin = false;
	headless = true;
	#storage: AStorage | undefined;
	#options: TBrowserOptions | undefined;
	#ports: TBrowserPorts | undefined;
	#session: BrowserSession | undefined;
	/** The relay a person's browser attaches through, where actuality serves one. */
	#relay: TBrowserRelay | undefined;
	/** The extension the launched browser loads, and what its manifest declares it runs. */
	#extension: TLoadedExtension | undefined;
	#twinPage: TTwin | undefined;

	get storage(): AStorage {
		return this.madeWithWorld(this.#storage, "storage");
	}
	get session(): BrowserSession {
		return this.madeWithWorld(this.#session, "browser session");
	}
	get #browserOptions(): TBrowserOptions {
		return this.madeWithWorld(this.#options, "browser options");
	}
	get #browser(): TBrowserPorts {
		return this.madeWithWorld(this.#ports, "browser ports");
	}
	get #rest(): TRestContext {
		return { session: this.session, world: this.getWorld(), storage: this.#storage, fetch: this.#browser.fetch };
	}

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		const option = (name: keyof WebPlaywright["options"]) => getStepperOption(this, name, world.moduleOptions);
		this.#storage = findStepperFromOptionOrKind(steppers, this, world.moduleOptions, StepperKinds.STORAGE);
		this.headless = option("HEADLESS") === "true";
		this.twin = option("TWIN") === "true";
		// The twin page's browser launches as actuality starts, whatever steps the features state.
		if (this.twin) this.processGrants = LAUNCHES_BROWSER;
		this.captureVideo = option("CAPTURE_VIDEO") === "true";
		this.servesRelay = option(BROWSER_RELAY) === "true";
		const devtools = option("DEVTOOLS") === "true";
		const given = option("ARGS");
		const args = [...(given === undefined ? [] : given.split(ARGS_SEPARATOR).filter((arg) => arg !== "")), ...(devtools ? DEVTOOLS_ARGS : [])];
		const channel = option("CHANNEL");
		const timeout = option("TIMEOUT");
		const persistentDirectory = option(WebPlaywright.PERSISTENT_DIRECTORY);
		this.#options = {
			options: this.captureVideo ? { recordVideo: { dir: await this.storage.ensureCaptureLocation(world, "video") } } : {},
			browserType: "chromium",
			launchOptions: { headless: this.headless, devtools, args, ...(channel === undefined ? {} : { channel }) },
			...(timeout === undefined ? {} : { defaultTimeout: Number(timeout) }),
			...(persistentDirectory === undefined ? {} : { persistentDirectory }),
		};
		// X-DECISION: a feature's page closes with its context as the feature ends, so a ControlAction on it doesn't outlive the feature. A
		// profile directory keeps the page's state, and actuality's record holds that directory's digest as a source, as an option that names a
		// directory states; attaching a browser is an UpdateAction of the browser outside actuality, which outlives the feature.
		this.#ports = browserPorts(
			world,
			() => this.#browserOptions,
			(pageKey) => pageObserver(world, pageKey),
		);
		this.#session = new BrowserSession({
			world,
			openPages: () => this.#browser.openPages(),
			captureVideo: this.captureVideo,
			relayed: () => this.#relay !== undefined,
			twin: () => this.#twinPage,
		});
	}

	/** The current tab's page. */
	/** The links an accessibility snapshot carries: each step that acts on what it read, by its method. */
	/** The virtual authenticator each page holds, which a later step on the page changes. */
	private readonly authenticators = new WeakMap<Page, TVirtualAuthenticator>();

	private snapshotLinks(): Record<string, { method: string }> {
		return Object.fromEntries(SNAPSHOT_ACTIONS.map((step) => [step, { method: stepMethodName(constructorName(this), step) }]));
	}

	getPage(): Promise<Page> {
		return this.session.page();
	}

	/** Runs one action on the page, after any action another caller is running on it. */
	withPage<TReturn>(action: TPageAction<TReturn>): Promise<TReturn> {
		return this.session.withPage(action);
	}

	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [...WebPlaywrightDomains, ...TRACE_MEMBER_DOMAINS],
			phrases: {
				press: "press",
				type: "type",
				setValue: "enter into",
				hoverOver: "hover over",
				wheelOver: "wheel over",
				dragOver: "drag",
				waitFor: "wait",
				waitGone: "wait until gone",
				scrollUpAScreen: "scroll up a screen",
				selectionOption: "select for",
				onNewTab: "on a new tab",
				makePageCurrent: "make the page current",
				click: "click",
				inElement: "in",
				clickBy: "click by",
				gotoPage: "go to the webpage",
				pageHasSettled: "page has settled",
				reloadPage: "reload page",
				goBack: "go back",
				blur: "blur",
				usingBrowserVar: "using browser",
				connectToBrowser: "connect to the browser at",
				loadBrowserExtension: "load the browser extension at",
				showBrowserExtension: "show the browser extension",
				showBrowserRelay: "show the browser relay",
				listBrowserTabs: "list the attached browser's tabs",
				readBrowserTab: "read the attached browser's tab",
				openBrowserTab: "open a tab in the attached browser at",
				closeBrowserTab: "close the attached browser's tab",
				uploadFile: "upload file using",
				expectDownload: "expect a download",
				receiveDownload: "receive download as",
				captureDialog: "accept next dialog to",
				canvasIsEmpty: "canvas is empty",
				takeScreenshotOf: "take a screenshot",
				takeScreenshot: "take a screenshot",
				takeAccessibilitySnapshot: "take an accessibility snapshot",
				resizeWindow: "resize window to",
				addVirtualAuthenticator: "add a virtual authenticator",
				requestsMatching: "requests matching are",
				usingTimeout: "using timeout of",
				setApiUserAgent: "API user agent is",
				useAuthorization: "use Authorization header with",
				restTokenRequest: "request OAuth 2.0 access token from",
				restTokenLogout: "perform OAuth 2.0 logout from",
				acceptEndpointRequest: "accept using HTTP to",
				restEndpointRequest: "make an HTTP request to",
				readEndpoint: "make a safe HTTP request to",
				restEndpointRequestWithPayload: "make an HTTP request with a body to",
				showJsonResponse: "show JSON response of",
			},
		}),
		onFailure: async ({ failedStep }) => {
			if (failedStep === undefined || !this.session.hasPage(this.session.tab)) return;
			await captureScreenshot(this.session, this.getWorld(), this.storage, "failure", failedStep).catch((e: unknown) =>
				this.getWorld().eventLogger.debug(`the failure screenshot wasn't captured: ${errorDetail(e)}`),
			);
		},
		beforeStep: () => {
			this.session.beforeStep();
			return Promise.resolve();
		},
		afterStep: async ({ featureStep }) => {
			await this.session.releaseAfter(inCall()?.step);
			// A page error fails the step that acted on the page, never another stepper's step dispatched meanwhile.
			if (featureStep.action.stepperName !== constructorName(this)) return {};
			const thrown = this.session.stepErrors();
			if (thrown.length === 0) return {};
			// The page's uncaught exception during this step fails it with its cause, before a later wait times out without one.
			const failed = `uncaught browser error during step: ${thrown.join(" | ")}`;
			this.getWorld().eventLogger.log(featureStep, "error", failed);
			return { failed };
		},
		startActuality: async () => {
			if (this.twin) this.#twinPage = await this.#browser.twin(this.storage, this.headless);
		},
		startFeature: async ({ resolvedFeature, index }) => {
			this.session.startFeature();
			// The property readers of the locator domains and of `browser-page` reach the page through the port, published
			// once the session is made, the way a storage publishes its files to the FilePath readers.
			(this.getWorld().runtime as Record<string, unknown>)[WEB_PAGES] = browserPages(this.session, this.getWorld());
			if (this.servesRelay) this.#serveRelay();
			await writeFeatureArtifact(this.storage, index, resolvedFeature);
		},
		endFeature: async ({ shouldClose }) => {
			// A failed or last feature leaves its browser open.
			if (shouldClose) await endFeature({ session: this.session, world: this.getWorld(), storage: this.storage, files: this.#browser.files, captureVideo: this.captureVideo });
			if (this.#twinPage) await this.#twinPage.writePage();
		},
		// A browser each feature kept for the next is closed as actuality ends, unless the process stays, so a long-lived process
		// doesn't hold a browser past its features.
		endActuality: async ({ stays }) => {
			if (!stays) await closeBrowsers();
		},
	};

	/** Drives a running browser from the next page actuality opens, instead of launching one. */
	#connectTo(cdp: NonNullable<TBrowserOptions["cdp"]>): TActionResult {
		const named = typeof cdp === "string" ? cdp : "the attached browser";
		if (this.session.hasPage(this.session.tab)) return actionNotOK(`connect to a browser before any step opens a page; ${named} was named after one`);
		const options = this.#browserOptions;
		const connected = connecting(options, cdp, { CAPTURE_VIDEO: this.captureVideo, TWIN: this.twin, PERSISTENT_DIRECTORY: options.persistentDirectory !== undefined });
		if ("refusal" in connected) return actionNotOK(connected.refusal);
		this.#options = connected.options;
		return OK;
	}

	/** Serves the relay on the feature's web server, which its start cycle made, and drives the attached browser from the
	 *  feature's first page. Throws where actuality doesn't hold a web server, since the relay is reached over its `/rpc`. */
	#serveRelay(): void {
		const world = this.getWorld();
		const webserver = world.runtime[WEBSERVER] as IWebServer | undefined;
		if (webserver === undefined)
			throw new Error(`${BROWSER_RELAY} serves the browser relay on each feature's web server, and actuality doesn't hold one: load @haibun/web-server-hono/web-server-stepper`);
		const relay = serveRelay(webserver, WEB_PLAYWRIGHT_ATTACH, (error) => world.eventLogger.error(`browser relay: ${errorDetail(error)}`));
		this.#relay = relay;
		const connected = this.#connectTo(() => relay.transport());
		if (!connected.ok) throw new Error(connected.errorMessage);
	}

	/** Runs `use` with the relay a person's browser attaches through, or refuses where actuality doesn't serve one. */
	#withRelay(use: (relay: TBrowserRelay) => Promise<TActionResult>): Promise<TActionResult> {
		return this.#relay === undefined ? Promise.resolve(actionNotOK(`the browser relay is not served: set ${getStepperOptionName(this, BROWSER_RELAY)} to true`)) : use(this.#relay);
	}

	steps = declareSteps(
		{
			// INPUT
			press: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `press {key: ${DOMAIN_KEYBOARD_KEY}}`,
				description: "Presses the key on the page's keyboard.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ key }) => press(this.session, key),
			},
			type: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `type {text: ${DOMAIN_TEXT}}`,
				description: "Types the text with the page's keyboard, so the element the page holds focused receives it.",
				contract: { changes: [] },
				action: async ({ text }) => {
					await typeText(this.session, text);
					return OK;
				},
			},
			setValue: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `enter {what: ${DOMAIN_TEXT}} into {field: ${DOMAIN_PAGE_TARGET}}`,
				description: "Fills the field the target locates with the text, replacing what it held.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ what, field }) => enterInto(this.session, what, field),
			},
			hoverOver: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `hover over {target: ${DOMAIN_PAGE_TARGET}}`,
				description: "Moves the pointer over the element the target locates.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target }) => hoverOver(this.session, target),
			},
			wheelOver: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `wheel {deltaY: ${DOMAIN_NUMBER}} over {target: ${DOMAIN_PAGE_TARGET}} at {across: ${DOMAIN_NUMBER}},{down: ${DOMAIN_NUMBER}}`,
				description: "Turns the wheel by deltaY pixels, a negative one forward, with the pointer at the point the shares across and down of the element the target locates name.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ deltaY, target, across, down }) => wheelOver(this.session, target, deltaY, { across, down }),
			},
			dragOver: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `drag {target: ${DOMAIN_PAGE_TARGET}} at {across: ${DOMAIN_NUMBER}},{down: ${DOMAIN_NUMBER}} by {dx: ${DOMAIN_NUMBER}},{dy: ${DOMAIN_NUMBER}}`,
				description: "Presses at the point the shares across and down of the element the target locates name, moves the pointer by dx and dy pixels, and releases.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target, across, down, dx, dy }) => dragOver(this.session, target, { across, down }, dx, dy),
			},
			waitFor: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `wait for {target: ${DOMAIN_PAGE_TARGET}}`,
				description: "Waits for the first element the target locates: a page target the concern catalog declares until it is attached, every other target until it is visible.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target }) => waitFor(this.session, target),
			},
			waitGone: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `wait until {target: ${DOMAIN_PAGE_TARGET}} is gone`,
				description: "Waits until the first element the target locates is detached or hidden.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target }) => waitGone(this.session, target),
			},
			scrollUpAScreen: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `scroll {target: ${DOMAIN_PAGE_TARGET}} up a screen`,
				description: "Scrolls the element the target locates up by the height of the viewport.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target }) => scrollUpAScreen(this.session, target),
			},
			selectionOption: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `select {option: ${DOMAIN_PAGE_TEXT}} for {field: ${DOMAIN_PAGE_TARGET}}`,
				description: "Selects the option for the select field the target locates.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ option, field }) => selectOption(this.session, option, field),
			},

			// TABS
			onNewTab: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: "on a new tab",
				description:
					"Makes the first tab after the current one that actuality doesn't hold open current, so a tab a page opens as a popup doesn't take the place of one opened after it.",
				contract: { changes: [] },
				action: () => {
					this.session.newTab();
					return OK;
				},
			},
			makePageCurrent: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `make the page {page: ${DOMAIN_BROWSER_PAGE}} current`,
				description: "Makes the tab the page numbers current, so the steps that follow act on it, and the session opens its page where the tab doesn't hold one.",
				contract: { changes: [] },
				action: ({ page }) => {
					this.session.tab = page;
					return OK;
				},
			},
			// What a page shows, holds or waits for is read through the locator domains' properties: `see {text}` and the
			// rest are waypoints in @haibun/web-playwright/waypoints over `variable {target}.text`, `variable {target}.count`
			// and `until variable {target}.visible`, and the page's own fields are read as `BrowserPage:{tab}.uri` and the
			// like. `on a new tab` and `make the page {tab} current` move the session, and a step that acts on a page acts
			// on the current tab; to read another tab's page without moving the session, name it: `variable BrowserPage:1.uri`.

			// CLICK
			click: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `click {target: ${DOMAIN_PAGE_TARGET}}( using {mode: ${DOMAIN_CLICK_MODE}})?`,
				description:
					"Clicks the located element with the pointer; the double click of that mode selects a word of the text the element shows, and accessibility activation preserves pointer position and keyboard focus.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target, mode }) => click(this.session, target, mode),
			},
			inElement: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.read,
				gwta: `in {container: ${DOMAIN_PAGE_TARGET}}, {what: ${DOMAIN_STATEMENT}}`,
				description:
					"Proves the statement within the element the target finds, or within the document it shows where it is an iframe. The target is any page target, a concern's target, a role, a label or a locator, and the statement is any step, another `in` among them, so `in X, take an accessibility snapshot` reads X alone.",
				contract: { changes: [] },
				reading: READING.within,
				context: ({ container }) => Promise.resolve(<T>(run: () => Promise<T>) => withinContainer(this.session, container, run)),
			},
			clickBy: {
				processGrants: LAUNCHES_BROWSER,
				precludes: [`${constructorName(this)}.click`],
				gwta: `click {target: ${DOMAIN_PAGE_TARGET}} by {method: ${DOMAIN_FIND_WAY}}`,
				description: "Clicks the element found by the way named, such as its role, its label or its text.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ target, method }) => clickBy(this.session, String(target.value), method),
			},

			// NAVIGATION
			gotoPage: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `go to the {name: ${DOMAIN_LINK}} ${WEB_PAGE}`,
				description: "Opens the address in the current tab, and waits for its document to parse.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: ({ name }) => goTo(this.session, name),
			},
			pageHasSettled: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.read,
				gwta: "page has settled",
				description: "Waits for the page's document to parse, then gives the page a moment to render. A page that isn't parsed in time fails the step.",
				contract: { changes: [] },
				action: async () => {
					await settle(this.session);
					return OK;
				},
			},
			reloadPage: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: "reload page",
				description: "Reloads the page, and waits for it as a navigation does, for its document to parse and a moment to render.",
				contract: { changes: [] },
				action: () => reload(this.session),
			},
			goBack: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: "go back",
				description: "Navigates the tab to the previous page of its history.",
				contract: { changes: [] },
				...ANSWERED_BY_THE_PAGE,
				action: () => goBack(this.session),
			},
			blur: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `blur {what: ${DOMAIN_PAGE_TARGET}}`,
				description: "Blurs the element the target locates, so the page's focus leaves it.",
				contract: { changes: [] },
				action: async ({ what }) => {
					await blur(this.session, what);
					return OK;
				},
			},

			// BROWSER
			usingBrowserVar: {
				gwta: `using {browser: ${DOMAIN_BROWSER_TYPE}} browser`,
				description: "Sets the browser actuality launches from the next page it opens, so the steps that follow run in the browser named.",
				contract: { changes: [] },
				action: ({ browser }) => {
					this.#options = { ...this.#browserOptions, browserType: browser };
					return OK;
				},
			},
			connectToBrowser: {
				gwta: `connect to the browser at {endpoint: ${DOMAIN_LINK}}`,
				description:
					"Drives a running browser through its Chrome DevTools Protocol endpoint instead of launching one. Tab 0 is the one page the browser's own context holds open. Actuality never closes that page or that context, and leaves their dialogs to the browser's owner.",
				contract: { actionType: OUTSIDE_ACTION.update, changes: [] },
				action: ({ endpoint }) => this.#connectTo(endpoint),
			},
			loadBrowserExtension: {
				descriptionMedia: MEDIA_TYPE.markdown,
				gwta: `load the browser extension at {where: ${DOMAIN_FILE_PATH}}`,
				description:
					"Loads the unpacked extension in the directory `where` into the browser actuality launches, from the next page it opens, and returns the extension's id and origin, derived from the key its manifest pins, so a step can open its pages.",
				contract: { products: DOMAIN_BROWSER_EXTENSION, changes: [] },
				action: ({ where }) => {
					if (this.session.hasPage(this.session.tab)) return actionNotOK(`load an extension before any step opens a page; ${where} was named after one`);
					const loading = loadingExtension(this.#browser.files, this.#browserOptions, where);
					if (!("refusal" in loading)) {
						this.#options = loading.options;
						this.#extension = loading.loaded;
					}
					return loadedResult(loading);
				},
			},
			showBrowserExtension: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.read,
				gwta: "show the browser extension",
				description:
					"Returns the extension the browser runs: its worker, once it has started, and the side panel its toolbar button opens, as the worker reads it. A worker that doesn't start fails the step.",
				contract: { actionType: OUTSIDE_ACTION.read, changes: [], products: DOMAIN_RUNNING_BROWSER_EXTENSION },
				action: () => runningExtension(this.session, this.#extension),
			},
			showBrowserRelay: {
				// The person who attached a browser, and their tabs, are theirs alone, so the read is private.
				capability: readAction(Access.private),
				gwta: "show the browser relay",
				description: "Whether a person's browser is attached through the relay, the key that attached it, and its tabs, each with whether actuality drives it.",
				contract: { actionType: OUTSIDE_ACTION.read, products: DOMAIN_RELAY_ATTACHMENT },
				action: () =>
					this.#withRelay((relay) => {
						const attachment = relay.attachment();
						return Promise.resolve(actionOKWithProducts({ ...attachment, ...counted(attachment.tabs.length) }));
					}),
			},
			listBrowserTabs: {
				capability: WEB_PLAYWRIGHT_ACTIONS.listTabs,
				readsAt: Access.private,
				gwta: "list the attached browser's tabs",
				description: "Every tab open in the browser a person attached through the relay, attached or not: its id, title and address.",
				contract: { actionType: OUTSIDE_ACTION.read, products: DOMAIN_BROWSER_TABS },
				action: () =>
					this.#withRelay(async (relay) => {
						const { tabs } = await listTabs(relay);
						return actionOKWithProducts({ tabs, ...counted(tabs.length) });
					}),
			},
			readBrowserTab: {
				capability: WEB_PLAYWRIGHT_ACTIONS.readTab,
				readsAt: Access.private,
				gwta: `read the attached browser's tab {tabId: ${DOMAIN_NUMBER}}`,
				description:
					"The title, address and text of the page a tab of the attached browser shows, read by the extension without the debugger, so Chrome doesn't show its debugging infobar.",
				contract: { actionType: OUTSIDE_ACTION.read, products: DOMAIN_BROWSER_TAB_TEXT },
				action: ({ tabId }) => this.#withRelay(async (relay) => actionOKWithProducts(await readTab(relay, tabId))),
			},
			openBrowserTab: {
				capability: WEB_PLAYWRIGHT_ACTIONS.openTab,
				gwta: `open a tab in the attached browser at {url: ${DOMAIN_LINK}}`,
				description: "Opens a tab in the browser a person attached through the relay, where actuality's steps may then act as they act in the tab the person attached.",
				contract: { products: DOMAIN_BROWSER_TAB, changes: [] },
				action: ({ url }) => this.#withRelay(async (relay) => actionOKWithProducts(await openTab(relay, url))),
			},
			closeBrowserTab: {
				capability: WEB_PLAYWRIGHT_ACTIONS.closeTab,
				gwta: `close the attached browser's tab {tabId: ${DOMAIN_NUMBER}}`,
				description: "Closes a tab of the browser a person attached through the relay. Closing the last tab the relay may act in ends the attachment.",
				contract: { changes: [] },
				action: ({ tabId }) => this.#withRelay((relay) => relay.closeTab(tabId).then(() => OK)),
			},

			// FILES
			uploadFile: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `upload file {file: ${DOMAIN_FILE_PATH}} using {selector: ${DOMAIN_PAGE_TARGET}}`,
				description: "Uploads the file at the path to the input the selector locates.",
				contract: { changes: [] },
				action: async ({ file, selector }) => {
					await uploadFile(this.session, file, selector);
					return OK;
				},
			},
			expectDownload: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: "expect a download",
				description:
					"Expects the page's next download without holding the page, so the action that causes the download runs after the step, and the step that receives the download reads the wait's outcome.",
				contract: { changes: [] },
				action: () => expectDownload(this.session),
			},
			receiveDownload: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `receive download as {file: ${DOMAIN_FILE_PATH}}`,
				description:
					"Saves the download `expect a download` expected to the file, which the feature's end removes, and fails where a download isn't expected, where the download doesn't arrive, or where the save fails.",
				contract: { changes: [] },
				action: ({ file }) => receiveDownload(this.session, file),
			},

			// DIALOGS, CANVAS, SCREENSHOTS AND CONTENTS
			captureDialog: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `accept next dialog to {where: ${DOMAIN_VARIABLE_NAME}}`,
				description: "Accepts each dialog the page opens from the step, and keeps its message, type and default value into the variable named.",
				contract: { changes: [] },
				action: async ({ where }, featureStep) => {
					const { shared, eventLogger } = this.getWorld();
					// A dialog's listener doesn't wait, so the dialog is kept in the background.
					await acceptDialogs(
						this.session,
						(said) =>
							void shared.setJSON(where, said, Origin.var, featureStep).catch((e: unknown) => eventLogger.error(`keeping the dialog in ${where} failed: ${errorDetail(e)}`)),
					);
					return OK;
				},
			},
			canvasIsEmpty: {
				processGrants: LAUNCHES_BROWSER,
				// The page is the person's own, so reading its canvas is a private read.
				readsAt: Access.private,
				gwta: `canvas {what: ${DOMAIN_PAGE_LOCATOR}} is empty`,
				description:
					"Holds where the canvas the locator finds is blank: a canvas that doesn't attach in time, or that lacks a 2D context, is blank. A canvas that draws fails the step.",
				contract: { actionType: OUTSIDE_ACTION.read, changes: [] },
				action: ({ what }) => canvasIsEmpty(this.session, what),
			},
			takeScreenshotOf: {
				processGrants: LAUNCHES_BROWSER,
				...PAGE_READ,
				gwta: `take a screenshot of {what: ${DOMAIN_PAGE_TARGET}} to {where: ${DOMAIN_FILE_PATH}}`,
				description: "Saves a screenshot of the element the target locates to the file.",
				contract: { changes: [] },
				action: ({ what, where }) => screenshotOf(this.session, what, where),
			},
			takeScreenshot: {
				processGrants: LAUNCHES_BROWSER,
				...PAGE_READ,
				gwta: "take a screenshot",
				description: "Screenshots the page into actuality's storage, and returns where the image's bytes are kept and their media type.",
				contract: { products: DOMAIN_IMAGE_REFERENCE, changes: [] },
				action: async (_args, featureStep) =>
					actionOKWithProducts(
						await captureScreenshot(this.session, this.getWorld(), this.storage, "action", { seqPath: featureStep.seqPath, path: featureStep.source?.path, in: featureStep.in }),
					),
			},
			takeAccessibilitySnapshot: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: LAUNCHES_BROWSER,
				...PAGE_READ,
				gwta: "take an accessibility snapshot",
				description:
					'Reads the page as Playwright\'s aria snapshot in its AI mode: YAML naming each element\'s role and accessible name, and its reference, such as [ref=e2], which `click "e2" by "reference"` clicks. Its links name the steps that act on what it read, and a caller of each of those receives this read.',
				contract: { actionType: OUTSIDE_ACTION.read, changes: [], products: DOMAIN_ACCESSIBILITY_SNAPSHOT },
				action: async () => actionOKWithProducts(await readThePage(this.session, this.snapshotLinks())),
			},
			resizeWindow: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `resize window to {width: ${DOMAIN_NUMBER}}x{height: ${DOMAIN_NUMBER}}`,
				description: "Sets the page's viewport to the width and height named.",
				contract: { changes: [] },
				action: async ({ width, height }) => {
					await resizeWindow(this.session, width, height);
					return OK;
				},
			},
			addVirtualAuthenticator: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `add a virtual authenticator where user verification {outcome: ${DOMAIN_USER_VERIFICATION_OUTCOME}}`,
				description:
					"Adds a virtual authenticator (WebAuthn Level 3, section 11.2) to the page over the DevTools protocol: CTAP2 over the internal transport, with discoverable credentials and user verification, the person's presence simulated, and its check of the person passing or failing. On a page that holds one, it sets whether the check passes, so a passkey made before asserts with the check failing. A test of a relying party's passkey ceremonies uses it; a production page never does.",
				contract: { changes: [] },
				action: async ({ outcome }) => {
					await virtualAuthenticator(this.session, this.authenticators, outcome);
					return OK;
				},
			},
			requestsMatching: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.act,
				gwta: `requests matching {pattern: ${DOMAIN_URL_GLOB}} are {state: ${DOMAIN_REQUEST_STATE}}`,
				description: `Blocks, holds or allows the requests this page makes, by URL glob, for the rest of the feature: what a view does when its server is unreachable, and what it does when the server responds again. ${Object.values(REQUEST_STATE).join(" or ")}.`,
				contract: { changes: [] },
				action: async ({ pattern, state }) => {
					await routeRequests(this.session, pattern, state);
					return OK;
				},
			},
			usingTimeout: {
				processGrants: LAUNCHES_BROWSER,
				gwta: `using timeout of {timeout: ${DOMAIN_NUMBER}}ms`,
				description: "Sets the page's default timeout and its default navigation timeout to the milliseconds, for the steps that follow.",
				contract: { changes: [] },
				action: async ({ timeout }) => {
					await setTimeouts(this.session, timeout);
					return OK;
				},
			},

			// REQUESTS INSIDE THE PAGE
			setApiUserAgent: {
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `API user agent is {agent: ${DOMAIN_TEXT}}`,
				description: "Sets the user agent the page's requests carry, and each request that runs while it is set sends it as a header of that request alone.",
				contract: { changes: [] },
				action: ({ agent }) => {
					this.session.apiUserAgent = agent;
					return OK;
				},
			},
			useAuthorization: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `use Authorization {scheme: ${DOMAIN_AUTHORIZATION_SCHEME}} header with {credentials: ${DOMAIN_AUTHORIZATION_CREDENTIALS}}`,
				description: "Sets the page's context to carry an Authorization header of the scheme with the credentials, on every request it makes from the step.",
				contract: { changes: [] },
				action: async ({ scheme, credentials }) => {
					await setExtraHTTPHeaders(this.session, { [AUTHORIZATION]: authorization(scheme, credentials) });
					return OK;
				},
			},
			restTokenRequest: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `request OAuth 2.0 access token from {endpoint: ${DOMAIN_LINK}}`,
				description:
					"Requests an OAuth 2.0 access token from the endpoint inside the page, sends it as the bearer of every later request the page makes, and returns the endpoint's response as the step's product. A response without the access token fails the step.",
				contract: { products: DOMAIN_HTTP_RESPONSE, changes: [] },
				action: ({ endpoint }, featureStep) => requestToken(this.#rest, featureStep, endpoint),
			},
			restTokenLogout: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `perform OAuth 2.0 logout from {endpoint: ${DOMAIN_LINK}}`,
				description:
					"Logs the page out of OAuth 2.0 through the endpoint, so the later requests the page makes drop the extra headers, and returns the endpoint's response as the step's product.",
				contract: { products: DOMAIN_HTTP_RESPONSE, changes: [] },
				action: ({ endpoint }, featureStep) => logout(this.#rest, featureStep, endpoint),
			},
			acceptEndpointRequest: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `accept {accept: ${DOMAIN_MEDIA_TYPE}} using ${HTTP} {method: ${DOMAIN_HTTP_METHOD_WITHOUT_BODY}} to {endpoint: ${DOMAIN_LINK}}( as {name: ${DOMAIN_FILE_PATH}})?`,
				description:
					"Makes the HTTP request of the method to the endpoint inside the page, with the Accept header set to the media type named, optionally saving a binary response with the given name, and returns its response as the step's product.",
				// The response is the step's product, and the HttpRequest, HttpHost and HttpClient records the request observes
				// are observation records, which actuality writes as its own bookkeeping, leaving the step's change list empty.
				contract: { products: DOMAIN_HTTP_RESPONSE, changes: [] },
				action: ({ accept, method, endpoint, name }, featureStep) =>
					request(this.#rest, featureStep, endpoint, method, { headers: { accept }, ...(name !== undefined ? { saveAs: name } : {}) }),
			},
			restEndpointRequest: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `make an ${HTTP} {method: ${DOMAIN_HTTP_METHOD}} to {endpoint: ${DOMAIN_LINK}}`,
				description:
					"Makes the HTTP request of the method to the endpoint inside the page and returns its response as the step's product. A method that sends a body sends an empty JSON body where the step omits it.",
				contract: { products: DOMAIN_HTTP_RESPONSE, changes: [] },
				action: ({ method, endpoint }, featureStep) => request(this.#rest, featureStep, endpoint, method),
			},
			readEndpoint: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				precludes: [`${constructorName(this)}.restEndpointRequest`],
				gwta: `make an ${HTTP} {method: ${DOMAIN_HTTP_SAFE_METHOD}} to {endpoint: ${DOMAIN_LINK}}`,
				description:
					"Makes the request of a safe method, GET or HEAD, to the endpoint and returns its response as the step's product. It reads, so a waypoint's proof states it, and an endpoint that doesn't respond refuses it with the fetch's cause.",
				contract: { actionType: OUTSIDE_ACTION.check, changes: [], products: DOMAIN_HTTP_RESPONSE },
				action: ({ method, endpoint }, featureStep) => request(this.#rest, featureStep, endpoint, method),
			},
			restEndpointRequestWithPayload: {
				processGrants: LAUNCHES_BROWSER,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				precludes: [`${constructorName(this)}.restEndpointRequest`],
				gwta: `make an ${HTTP} {method: ${DOMAIN_HTTP_METHOD_WITH_BODY}} to {endpoint: ${DOMAIN_LINK}} with {payload: ${DOMAIN_JSON}}`,
				description: "Makes the HTTP request of the method to the endpoint inside the page with the JSON payload and returns its response as the step's product.",
				contract: { products: DOMAIN_HTTP_RESPONSE, changes: [] },
				action: ({ method, endpoint, payload }, featureStep) =>
					request(this.#rest, featureStep, endpoint, method, { postData: JSON.stringify(payload), headers: { "Content-Type": MEDIA_TYPE.json } }),
			},
			showJsonResponse: {
				descriptionMedia: MEDIA_TYPE.markdown,
				capability: WEB_PLAYWRIGHT_ACTIONS.fetch,
				gwta: `show JSON response of {response: ${DOMAIN_VARIABLE_VALUE}}`,
				description:
					'Lists the members of the JSON response. Narrow, count and iterate them with the list combinators, as in `exactly 2, whose "name" matches "Include", show JSON response of records`.',
				contract: { actionType: OUTSIDE_ACTION.read, products: DOMAIN_JSON_RESPONSE },
				action: ({ response }) => jsonResponse(response),
			},
		},
		OUTSIDE_ACTION.control,
	);
}

export default WebPlaywright;
