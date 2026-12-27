/**
 * The page's composition root. It installs each of the page's ports once per page, and every bundle on the page reads the
 * installed port, since a bundle that loads this module holds its own copy of it.
 */
import * as z from "zod";
import { pagePinned } from "./adapters/page-held.js";
import { lackedOf } from "./domains/page-calls.js";
import type { TLink } from "./domains/links.js";
import { loadedOnFirstUse } from "./adapters/loaded-on-first-use.js";

/** A load made at its first use: a view loads a module it rarely needs with it. */
export { pagePinned } from "./adapters/page-held.js";
export { loadedOnFirstUse, refusalShown, scriptLoaded, unloadedPart, UnloadedPartError } from "./adapters/loaded-on-first-use.js";
import { type Machine, machine } from "@haibun/core/lib/machines/machine.js";
import { Cell, type ICell } from "@haibun/core/lib/machines/cell.js";
export { pagePreferences, pageClipboard } from "./browser/root.js";
export {
	subjectMachine,
	timeCursor,
	activePane,
	pageRoute,
	returnedPlaces,
	pageContext,
	pageDrawer,
	dockedPane,
	pageTrail,
	pageStatus,
	selectValues,
	stripPanes,
	embeddedPageView,
	givenDelegation,
	conversationTarget,
	pageTapAction,
} from "./cells/root.js";
import type {
	TAuthority,
	TBlipRing,
	TClientLog,
	TClock,
	TConduit,
	TElements,
	TEmbedderChannel,
	THydrationElement,
	THydrationRead,
	THeldDocuments,
	TBrowserAddress,
	TPresenterMount,
	TPageObservers,
	TEventStream,
	TStreamReports,
	TPaneMarks,
	TPaneStrip,
	TStripElement,
	TRemedies,
} from "./ports.js";
import { RELOAD, SSE_ROUTE, authorityFailed, isServerUnreachable, refusalCarried } from "@haibun/core/lib/rpc-wire.js";
import type { TProveRequest } from "@haibun/core/lib/transport/ports.js";
import { failFastOrLog, isDev } from "@haibun/core/lib/domains/dev-mode.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { HAIBUN_LOG_LEVELS, LOG_LEVEL_INFO, type THaibunLogLevel } from "@haibun/core/lib/domains/protocol.js";
import { acts } from "./domains/links.js";
import { viewScriptAt } from "./domains/view-script.js";
import type { TPageRefusal } from "./domains/refusal.js";
import { CLIENT_LOG_ACTION, CLIENT_LOG_METHOD } from "./domains/page-calls.js";
import { initialConduitHeld, LiveConduit, type TConduitHeld } from "./adapters/live-conduit.js";
import { carriedConduit } from "./adapters/carried-conduit.js";
import { browserClock } from "./adapters/clock.js";
import { browserElements } from "./adapters/elements.js";
import { browserObservers } from "./adapters/page-observers.js";
import { browserAddress } from "./adapters/browser-address.js";
import { embedderChannel } from "./adapters/embedder-channel.js";
import { browserPresenterMount } from "./adapters/presenter-mount.js";
import { blipRing } from "./adapters/blip-ring.js";
import { documentHydration } from "./adapters/hydration.js";
import { documentHeldDocuments } from "./adapters/held-documents.js";
import { DOCUMENTS_ID } from "../domains/elements.js";
import type { TBlipChannel, TBlipSending } from "./pipelines/client-blips.js";
import { FOLLOWS_THE_RUN, READS_THE_RUNS_ARTIFACTS } from "@haibun/core/lib/domains/actions.js";
import type { TPanesHeld } from "./pipelines/panes.js";
import { browserPaneStrip } from "./adapters/pane-strip.js";
import { INITIAL_PANES, panesTransition, type TPanesEvent, type TPanesState } from "./machines/panes.js";
import { liveEventStream, type TLiveStreamSource } from "./adapters/live-event-stream.js";
import { CarriedEventStream } from "./adapters/carried-event-stream.js";
import { INITIAL_STREAM_STATUS, STREAM_EVENT, streamTransition, type TStreamEvent, type TStreamStatus } from "./machines/event-stream.js";
import { LiveReads } from "./adapters/live-reads.js";
import { INITIAL_REGISTRY, REGISTRY_EVENT, REGISTRY_STATUS, registryTransition, type TRegistryEvent, type TRegistryState } from "./machines/registry.js";
import type { TReadStepsScope, TRegistryReads } from "./pipelines/read-steps.js";
import type { TRecordStore } from "./pipelines/open-record.js";
import { pageDeviceStore } from "./client-cache/root.js";

const CLOCK_KEY = "__SHU_CLOCK__";
const ELEMENTS_KEY = "__SHU_ELEMENTS__";
const OBSERVERS_KEY = "__SHU_OBSERVERS__";
const ADDRESS_KEY = "__SHU_ADDRESS__";
const EMBEDDER_KEY = "__SHU_EMBEDDER__";
const PRESENTER_MOUNT_KEY = "__SHU_PRESENTER_MOUNT__";
const BLIPS_KEY = "__SHU_CLIENT_BLIPS__";
const EVENT_STREAM_KEY = "__SHU_EVENT_STREAM__";
const LIVE_READS_KEY = "__SHU_LIVE_READS__";
const STREAM_STATUS_KEY = "__SHU_STREAM_STATUS__";
const STREAM_REFUSAL_KEY = "__SHU_STREAM_REFUSAL__";
const CONDUIT_KEY = "__SHU_CONDUIT__";
const CALL_ANSWERED_KEY = "__SHU_CALL_ANSWERED__";
const CONDUIT_HELD_KEY = "__SHU_CONDUIT_HELD__";
const AUTHORITY_PORT_KEY = "__SHU_AUTHORITY_PORT__";
const HYDRATION_KEY = "__SHU_HYDRATION__";
const HELD_DOCUMENTS_KEY = "__SHU_HELD_DOCUMENTS__";
const REGISTRY_KEY = "__SHU_STEP_REGISTRY__";
const REGISTRY_READS_KEY = "__SHU_STEP_REGISTRY_READS__";
const PANES_KEY = "__SHU_PANES__";
const PANES_HELD_KEY = "__SHU_PANES_HELD__";
const REMEDIES_KEY = "__SHU_REMEDIES__";
const RECORDS_KEY = "__SHU_ENTITY_STORE__";
const VIEW_LOADERS_KEY = "__SHU_VIEW_LOADERS__";

/** The page's own views that load where a pane first shows them, each by its tag, as the page's entry installs them. */
type TViewLoaders = Readonly<Record<string, () => Promise<unknown>>>;

declare global {
	interface TShuPageValues {
		[CLOCK_KEY]: TClock;
		[ELEMENTS_KEY]: TElements;
		[OBSERVERS_KEY]: TPageObservers;
		[ADDRESS_KEY]: TBrowserAddress;
		[EMBEDDER_KEY]: TEmbedderChannel;
		[PRESENTER_MOUNT_KEY]: TPresenterMount;
		[BLIPS_KEY]: { ring: TBlipRing; sending: TBlipSending };
		[EVENT_STREAM_KEY]: { stream?: TEventStream };
		[LIVE_READS_KEY]: LiveReads;
		[STREAM_STATUS_KEY]: Machine<TStreamStatus, TStreamEvent>;
		[STREAM_REFUSAL_KEY]: ICell<TPageRefusal | null>;
		[CONDUIT_KEY]: { conduit?: TConduit };
		[CALL_ANSWERED_KEY]: ICell<TLink | null>;
		[CONDUIT_HELD_KEY]: TConduitHeld;
		[AUTHORITY_PORT_KEY]: { authority: TAuthority | undefined; unfollow: (() => void) | undefined };
		[HYDRATION_KEY]: { hydration: THydrationRead | undefined };
		[HELD_DOCUMENTS_KEY]: THeldDocuments;
		[REGISTRY_KEY]: Machine<TRegistryState, TRegistryEvent>;
		[REGISTRY_READS_KEY]: TRegistryReads;
		[PANES_KEY]: Machine<TPanesState, TPanesEvent>;
		[PANES_HELD_KEY]: TPanesHeld;
		[REMEDIES_KEY]: TRemedies;
		[RECORDS_KEY]: TRecordStore;
		[VIEW_LOADERS_KEY]: TViewLoaders;
	}
}

/** Returns the page's clock: the browser's time, timers and frames, or the clock `installClock` installed. */
export const pageClock = (): TClock => pagePinned(CLOCK_KEY, () => browserClock(window));

/** Installs `clock` as the page's clock where the page doesn't hold one yet. A test installs a clock it advances. */
export const installClock = (clock: TClock): TClock => pagePinned(CLOCK_KEY, () => clock);

/** Returns the page's address as the browser states it. */
const pageHref = (): string => pageBrowserAddress().at().href;

/** Returns the address from which the page imports a view's script `ref`, refused where another origin serves it. */
export const viewScript = (ref: string): string => viewScriptAt(ref, pageHref());

/** Returns the page's custom elements. */
export const pageElements = (): TElements => pagePinned(ELEMENTS_KEY, () => browserElements(customElements, pageHref));

/** Installs the loaders of the page's own views that load where a pane first shows them. */
export const installViewLoaders = (loaders: TViewLoaders): TViewLoaders => pagePinned(VIEW_LOADERS_KEY, () => loaders);

/** Returns the loader of the page's own view `tag`, where the page's entry installs one. */
export const pageViewLoader = (tag: string): (() => Promise<unknown>) | undefined => pagePinned(VIEW_LOADERS_KEY, () => ({}))[tag];

/** Returns what the browser reports of the page. */
export const pageObservers = (): TPageObservers => pagePinned(OBSERVERS_KEY, () => browserObservers(window));

/** Returns the browser's address of the page. */
export const pageBrowserAddress = (): TBrowserAddress => pagePinned(ADDRESS_KEY, () => browserAddress(window));

/** Returns the page's panes, held across its bundles, and empty on each new page. */
export const pagePanes = (): Machine<TPanesState, TPanesEvent> => pagePinned(PANES_KEY, () => machine(INITIAL_PANES, panesTransition));

/** Returns what the page holds of its panes beside their machine. The strip stops following the route when the page ends. */
export const panesHeld = (): TPanesHeld =>
	pagePinned(
		PANES_HELD_KEY,
		() => ({ strip: undefined, hooks: undefined, unfollow: undefined, unwritten: undefined, reconciling: false, requested: false }),
		(held) => held.unfollow?.(),
	);

/** Returns the pane strip over `strip`, whose panes carry the names `marks` gives. */
export const pagePaneStrip = (strip: TStripElement, marks: TPaneMarks): TPaneStrip => browserPaneStrip(document, customElements, strip, marks);

/** Returns the remedies the page performs itself. */
export const pageRemedies = (): TRemedies => pagePinned(REMEDIES_KEY, () => ({ reloadPage: () => pageBrowserAddress().reload() }));

/** Installs `remedies` as the page's, before a read of them, as a test installs a fake. */
export const installRemedies = (remedies: TRemedies): TRemedies => pagePinned(REMEDIES_KEY, () => remedies);

/** The records the page shows. Ending the page ends its subscription to observed quads. */
export const pageRecords = (): TRecordStore =>
	pagePinned(
		RECORDS_KEY,
		() => ({ entries: new Map(), followers: new Set(), unsubscribe: undefined }),
		(store) => store.unsubscribe?.(),
	);

/** Returns the channel to the window that embeds the page, at the deployment's embedder origin `origin`. */
export const pageEmbedder = (origin: string): TEmbedderChannel => pagePinned(EMBEDDER_KEY, () => embedderChannel(window, origin));

/** Returns where the page's views hold the graph presenters they embed. */
export const pagePresenterMount = (): TPresenterMount => pagePinned(PRESENTER_MOUNT_KEY, () => browserPresenterMount(document));

/** Returns the page's blip channel: its ring of `capacity` blips and its pending send, held across its bundles, its clock, and its conduit where
 *  a site serves the page and the page holds one. The page cancels its pending send when it ends. */
export function pageBlips(capacity: number): TBlipChannel {
	const { ring, sending } = pagePinned(
		BLIPS_KEY,
		() => ({ ring: blipRing(capacity), sending: { cancel: undefined } }),
		(held) => held.sending.cancel?.(),
	);
	return { ring, sending, clock: pageClock(), may: (action) => pageAuthorityPort().may(action), conduit: !pageOffline() && hasConduit() ? pageConduit() : undefined, log: pageLog };
}

/** Returns the page's hydration element, by its id `id`. */
export const pageHydrationElement = (id: string): THydrationElement => documentHydration(document, id);

/** Returns the shared documents the page holds beside its own code, keyed by address: a report's file holds the documents its
 *  records refer to, and a page a site serves holds none and reads each address from the site. */
export const pageHeldDocuments = (): THeldDocuments => pagePinned(HELD_DOCUMENTS_KEY, () => documentHeldDocuments(document, DOCUMENTS_ID));

/** Returns the step registry the page runs on, held across its bundles, and unread on each new page. */
export const pageRegistry = (): Machine<TRegistryState, TRegistryEvent> => pagePinned(REGISTRY_KEY, () => machine(INITIAL_REGISTRY, registryTransition));

/** Returns the reads of actuality's steps under way, across the page's bundles. The page stops following actuality's signals
 *  when it ends. */
const registryReads = (): TRegistryReads =>
	pagePinned(
		REGISTRY_READS_KEY,
		() => ({ pending: undefined, unfollow: undefined }),
		(reads) => reads.unfollow?.(),
	);

/** Returns what a read of actuality's steps reads: the registry, the reads under way, the page's authority, the conduit, the stream and the page's live reads. */
export const registryScope = (): TReadStepsScope => ({
	registry: pageRegistry(),
	reads: registryReads(),
	mayCall: (step) => lackedOf(pageAuthorityPort(), step) === undefined,
	conduit: pageConduit,
	stream: pageEventStream,
	live: pageLiveReads,
	device: pageDeviceStore,
	log: pageLog,
});

/** Returns the status of the page's event stream, which its adapter moves as the stream opens, breaks and closes. */
export const streamStatus = (): Machine<TStreamStatus, TStreamEvent> => pagePinned(STREAM_STATUS_KEY, () => machine(INITIAL_STREAM_STATUS, streamTransition));

/** The site's refusal of the page's event stream, while it stays refused, or null. */
export const streamRefusal = (): ICell<TPageRefusal | null> => pagePinned(STREAM_REFUSAL_KEY, () => new Cell<TPageRefusal | null>(null));

/** The reports of the page's event stream, each an event of its status machine; a refusal also states its reason, until the stream opens. */
const streamReports = (): TStreamReports => {
	const status = streamStatus();
	return {
		opened: () => {
			streamRefusal().set(null);
			status.dispatch({ type: STREAM_EVENT.OPENED });
		},
		refused: (reason) => {
			streamRefusal().set({ error: reason, remedy: RELOAD.client });
			status.dispatch({ type: STREAM_EVENT.REFUSED });
		},
		broke: () => status.dispatch({ type: STREAM_EVENT.BROKE }),
		closed: () => status.dispatch({ type: STREAM_EVENT.CLOSE }),
	};
};

const installedStream = () => pagePinned(EVENT_STREAM_KEY, () => ({}));

/** Installs the page's stream of actuality's events, read from actuality's stream at `source`. A served page installs it. */
function installLiveEventStream(source: () => TLiveStreamSource): TEventStream {
	const stream = liveEventStream(source, streamReports());
	installedStream().stream = stream;
	return stream;
}

/** An address `path` of the site that served the page, built on that site's own origin rather than on the page's address: a page
 *  opened through a site's basic auth holds the sign-in in its address, and `fetch` refuses a URL that carries credentials, so
 *  every address the page fetches is built on the origin, as the conduit builds its base. */
const runAddress = (path: string): string => new URL(path, pageBrowserAddress().origin()).href;

/** Installs the stream of actuality's events at `url` of the site that served the page, signed under a delegation that allows
 *  following actuality where the page holds one, and reopened after a break after the deployment's delay. */
export const installServedEventStream = (url: string): TEventStream =>
	installLiveEventStream(() => ({
		url: runAddress(url),
		actualityId: pageHydration().actualityId(),
		headers: (at) => pageAuthorityPort().readingHeaders(runAddress(at), FOLLOWS_THE_RUN),
		reconnectDelayMs: pageHydration().settings().streamReconnectAfterMs,
	}));

/** Installs a stream of the events a page carries or a test supplies, and returns it, so the caller adds its events. */
export function installCarriedEventStream(): CarriedEventStream {
	const stream = new CarriedEventStream(streamReports());
	installedStream().stream = stream;
	return stream;
}

/** Whether the page holds an event stream. A page under test that doesn't drive events doesn't install one. */
export const hasEventStream = (): boolean => installedStream().stream !== undefined;

/** The message of a page that holds no event stream, which names what installs one. */
export const NO_EVENT_STREAM_REFUSAL = "the page doesn't hold an event stream: the page's start installs one, and a test calls setupShuTest() first";

/** Returns the page's event stream. Throws where the page's start, or a test's `setupShuTest`, didn't install one. */
export function pageEventStream(): TEventStream {
	const { stream } = installedStream();
	if (!stream) throw new Error(NO_EVENT_STREAM_REFUSAL);
	return stream;
}

/** Returns the page's live reads: what a view reads again as the stream reports a change of it, one at a time across the page's bundles. */
export const pageLiveReads = (): LiveReads =>
	pagePinned(
		LIVE_READS_KEY,
		() => new LiveReads(pageClock()),
		(live) => live.end(),
	);

const installedHydration = () => pagePinned(HYDRATION_KEY, () => ({ hydration: undefined }));

/** Installs `hydration` as what the page holds of its hydration. The page's start reads it before anything else. */
export function installHydration(hydration: THydrationRead): THydrationRead {
	installedHydration().hydration = hydration;
	return hydration;
}

/** Returns what the page holds of its hydration. Throws where the page's start, or a test's `setupShuTest`, didn't read it. */
export function pageHydration(): THydrationRead {
	const { hydration } = installedHydration();
	if (hydration === undefined) throw new Error("the page doesn't hold its hydration: the page's start reads it, and a test calls setupShuTest() first");
	return hydration;
}

const installedAuthority = () =>
	pagePinned(
		AUTHORITY_PORT_KEY,
		() => ({ authority: undefined, unfollow: undefined }),
		(installed) => installed.unfollow?.(),
	);

/** Holds actuality's steps anew, since what the page holds states which of them it may call, so each view that draws from them draws again. */
function holdStepsAnew(): void {
	const state = pageRegistry().state.get();
	if (state.status === REGISTRY_STATUS.READ) pageRegistry().dispatch({ type: REGISTRY_EVENT.READ_AGAIN, read: { ...state.read, list: { ...state.read.list } } });
}

/** Installs `authority` as the reader's authority on the page, and holds the steps anew each time it changes. The page's start, and a test's `setupShuTest`,
 *  install the authority area's (`page/authority/`). */
export function installAuthority(authority: TAuthority): TAuthority {
	const installed = installedAuthority();
	installed.unfollow?.();
	installed.authority = authority;
	installed.unfollow = authority.changed(holdStepsAnew);
	return authority;
}

/** Returns the reader's authority on the page. Throws where the page's start, or a test's `setupShuTest`, didn't install it. */
export function pageAuthorityPort(): TAuthority {
	const { authority } = installedAuthority();
	if (authority === undefined) throw new Error("the page doesn't hold the reader's authority: the page's start installs it, and a test calls setupShuTest() first");
	return authority;
}

const installedConduit = () => pagePinned(CONDUIT_KEY, () => ({}));

/** The last call that returned, which the site's gate allowed, or null before the first. */
export const callAnswered = (): ICell<TLink | null> => pagePinned(CALL_ANSWERED_KEY, () => new Cell<TLink | null>(null));

/** Returns `conduit`, each call of which that returns the page holds as answered (`callAnswered`). */
function answering(conduit: TConduit): TConduit {
	const stated = <T>(link: TLink, call: Promise<T>): Promise<T> => {
		void call.then(
			() => callAnswered().set({ ...link }),
			() => undefined,
		);
		return call;
	};
	return {
		follow: (link, why, schema, signal) => stated(link, conduit.follow(link, why, schema, signal)),
		followStream: (link, onChunk, opts) => stated(link, conduit.followStream(link, onChunk, opts)),
		group: (why, fn) => conduit.group(why, (g) => fn(answering(g))),
		sign: (link) => conduit.sign(link),
	};
}

/** Installs `conduit` as the page's conduit, in place of the conduit the page holds. A test installs its own. */
export function installConduit(conduit: TConduit): TConduit {
	const installed = answering(conduit);
	installedConduit().conduit = installed;
	return installed;
}

/** Installs the conduit that calls the site at `basePath`, signed with the page's authority under the action `required`
 *  returns for each method. A served page installs it. */
export function installServedConduit(basePath: string, required: (method: string) => string | undefined, ownRoot: () => readonly string[]): TConduit {
	const prove = (method: string): TProveRequest => pageAuthorityPort().prove(required(method), ownRoot());
	const forgetAuthority = (): void => pageAuthorityPort().forget();
	return installConduit(
		new LiveConduit(
			{ prove, actualityId: () => pageHydration().actualityId(), responseTimeoutMs: () => pageHydration().settings().responseTimeoutMs, forgetAuthority },
			conduitHeld(),
			basePath,
			undefined,
		),
	);
}

/** Installs the conduit of a page that carries a record of actuality, whose calls fail as calls to an unreachable site. */
export const installCarriedConduit = (): TConduit => installConduit(carriedConduit());

/** Installs the page's ports at its start, once it holds its hydration: the reader's authority, and the conduit and event
 *  stream of a page a site serves, whose calls are signed under the action `required` returns for each method and which the
 *  site serves under the prefix `servedUnder` returns (`page/domains/view-script.ts`), or of a page that carries a record of actuality. */
export function startPage(authority: TAuthority, required: (method: string) => string | undefined, ownRoot: () => readonly string[], servedUnder: () => string): void {
	installAuthority(authority);
	if (pageHydration().carried() !== undefined) {
		installCarriedConduit();
		installCarriedEventStream();
	} else {
		const routeBase = servedUnder();
		installServedConduit(routeBase, required, ownRoot);
		installServedEventStream(`${routeBase}${SSE_ROUTE}`);
	}
}

/** Whether the page holds a conduit. A page mounted without one, as a bundle under test, doesn't send its blips. */
export const hasConduit = (): boolean => installedConduit().conduit !== undefined;

/** The message of a page that holds no conduit, which names what installs one. */
export const NO_CONDUIT_REFUSAL = "the page doesn't hold a conduit: the page's start installs one, and a test calls setupShuTest() first";

/** Returns the page's conduit. Throws where the page's start, or a test's `setupShuTest`, didn't install one. */
export function pageConduit(): TConduit {
	const { conduit } = installedConduit();
	if (!conduit) throw new Error(NO_CONDUIT_REFUSAL);
	return conduit;
}

/** What the page holds of its calls, across its bundles. */
const conduitHeld = () => pagePinned(CONDUIT_HELD_KEY, initialConduitHeld);

/** Returns when the site last responded to the page, or undefined where it hasn't responded. */
export const lastResponseAt = (): number | undefined => conduitHeld().respondedAt;

/** Whether the page is a report that carries actuality's records, rather than a page a site serves. */
export const pageOffline = (): boolean => pageHydration().carried() !== undefined;

/** The lowest level a page reports to actuality: a report below it is written to the page's console only. */
const REPORTS_TO_RUN_AT: THaibunLogLevel = LOG_LEVEL_INFO;

/**
 * Reports a diagnostic to actuality: the page's diagnostic channel. A page reports a diagnostic to actuality through the monitor's client-log
 * step. A report below the level a page reports to actuality is written to the page's console only. A page doesn't report a
 * diagnostic without a server or a conduit to one. A report is such a page. A page writes the diagnostic to the browser
 * console where it doesn't hold the step's action or its authority fails verification. The call writes a warning to the
 * browser console and returns where the server isn't reachable. Any other failure is an RPC fault. It would hide every
 * later diagnostic, so it throws in development and is logged to the console otherwise.
 *
 * A view sends the occurrences it records at their own rate to the blip channel (client-blips.ts). This channel carries
 * the few diagnostics a reader of actuality reads beside actuality's own events.
 */
export function reportToRun(level: THaibunLogLevel, source: string, message: string, attributes?: Record<string, unknown>): void {
	// A report below the level a page reports to actuality isn't sent to actuality; it is written to the page's console only.
	if (HAIBUN_LOG_LEVELS.indexOf(level) < HAIBUN_LOG_LEVELS.indexOf(REPORTS_TO_RUN_AT)) return console.debug(`[${source}] ${message}`, attributes);
	if (pageOffline() || !hasConduit()) return;
	// A page that doesn't hold the report's action logs the diagnostic to the console, as before its key holds its delegated actions.
	if (!pageAuthorityPort().may(CLIENT_LOG_ACTION))
		return console.warn(`[${source}] not reported to actuality, since the page doesn't hold ${CLIENT_LOG_ACTION}: ${message}`, attributes);
	void pageConduit()
		.follow(acts(CLIENT_LOG_METHOD, { event: { level, source, message, attributes } }), `${source}: ${level}`, z.unknown())
		.catch((err: unknown) => {
			if (isServerUnreachable(err)) return console.warn(`[${source}] not reported to actuality: ${errorDetail(err)}`, { level, message });
			// The conduit discards a revoked or expired page authority (forgetPageAuthority), so this report and later reports are
			// written to the console.
			if (authorityFailed(refusalCarried(err))) {
				return console.warn(`[${source}] not reported to actuality, since the page's authority failed verification: ${errorDetail(err)}`, { level, message });
			}
			failFastOrLog(`[${source}] reporting to actuality failed: ${errorDetail(err)}`, err);
		});
}

/** Reports a failure the page caught, so the failure doesn't stop the page's other work. In development it also throws, so a
 *  test or a developer sees it at once. */
export function reportFailure(source: string, what: string, err: unknown): void {
	reportToRun("error", source, `${what}: ${errorDetail(err)}`);
	if (isDev()) throw err;
}

/** The page's diagnostic channel to actuality, as the pipelines that report take it. */
export const pageLog: TClientLog = { report: reportToRun, failure: reportFailure };

const artifactRead = loadedOnFirstUse(() => import("./adapters/artifact-read.js"));

/** Reads an artifact at `url` of actuality's artifact route under the page's delegation, and returns an object URL of its content.
 *  A page that doesn't show an artifact doesn't load the adapter that reads one. */
export const readArtifact = async (url: string): Promise<string> =>
	(await artifactRead()).fetchArtifact(runAddress(url), await pageAuthorityPort().readingHeaders(runAddress(url), READS_THE_RUNS_ARTIFACTS));
