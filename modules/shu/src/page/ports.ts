/**
 * The ports of a page's reads and writes. `page/root.ts` installs one adapter for each on the page, and every bundle on the
 * page reads the installed one.
 */
import type { THaibunLogLevel } from "@haibun/core/lib/domains/protocol.js";
import type { TAction, TDelegation, TRequirements } from "@haibun/core/lib/domains/actions.js";
import type { TLink, TStreamChunk } from "./domains/links.js";
import type { TLongFrame } from "./domains/long-frame.js";
import type { TFrameMessage } from "../domains/embedding.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TLinkedData } from "@haibun/core/lib/domains/hypermedia.js";
import type { z } from "zod";
import type { TActualityId, TRpcCall } from "@haibun/core/lib/rpc-wire.js";
import type { TProveRequest } from "@haibun/core/lib/transport/ports.js";
import type { TDelegations } from "@haibun/core/lib/domains/authority-types.js";
import type { TPageAuthority } from "./authority/pipelines/page-authority.js";
import type { TPanePlace, TPlaces } from "./domains/entry-places.js";
import type { TCachePayload, TCarriedLabelFont, TDeploymentSettings, TNamedByAddress } from "../domains/hydration.js";

/** An element's stored fields, by its tag and its instance's key. Each tag holds one record of its instances' fields. */
export type TPreferences = {
	/** Returns the fields stored for the instance `key` of `tag`, a held write's fields first, or undefined where it doesn't
	 *  hold any. */
	read(tag: string, key: string): Record<string, unknown> | undefined;
	/** Stores the fields `fields` returns for the instance `key` of `tag`. Each watcher of the instance receives them at once,
	 *  and the store writes them after a trailing pause, from a second call of `fields`, so a burst of changes writes once
	 *  with the latest values. */
	write(tag: string, key: string, fields: () => Record<string, unknown>): void;
	/** Removes the instance's stored fields and the write it holds for them, so the next instance opens with its initial
	 *  state. */
	forget(tag: string, key: string): void;
	/** Writes every held write now. */
	flush(): void;
	/** Calls `fn` with the instance's fields on each write or removal of them. Returns the call that stops it. */
	watch(tag: string, key: string, fn: (fields: Record<string, unknown> | undefined) => void): () => void;
};

/** The page's time: the instant now, a call after a delay, and a call on the next frame the browser draws. */
export type TClock = {
	/** Returns the instant now, in epoch milliseconds. */
	now(): number;
	/** Returns a monotonic reading in fractional milliseconds, for measuring how long something takes. */
	elapsed(): number;
	/** Calls `fn` after `ms` milliseconds. Returns the call that cancels it. */
	after(ms: number, fn: () => void): () => void;
	/** Calls `fn` before the browser draws its next frame. Returns the call that cancels it. */
	frame(fn: () => void): () => void;
};

/** A read of what a view shows, which the view holds as one function, so its changes ask for one read. It handles its own failure. */
export type TLiveRead = () => Promise<unknown>;

/** The page's live reads: what it reads again because the event stream reported a change of what it shows, one at a time. */
export type TLiveReads = {
	/** Makes `read` again in its turn. A change while it waits for its turn doesn't add a read, and a change while it is under way adds one after it. */
	again(read: TLiveRead): void;
	/** Withdraws `read` where it waits for its turn, as where a read that starts now reads the change. Returns whether it waited. */
	withdraw(read: TLiveRead): boolean;
};

/** The browser's address of the page and the history that holds it. */
export type TBrowserAddress = {
	/** Returns the origin of the site that served the page. */
	origin(): string;
	/** Returns the address as the browser states it. */
	at(): URL;
	/** Adds an entry to the history at `address`, resolved against the present one, which holds `held`. A browser that refuses to write the history of a
	 *  page opened from a file leaves the address and the entry as they are, here and in the two calls below. */
	push(address: string, held: unknown): void;
	/** Writes `address`, resolved against the present one, in place of the current entry's, which keeps what it holds. */
	replace(address: string): void;
	/** Has the current entry hold `held`, which a reload, Back and Forward return the page to. */
	hold(held: unknown): void;
	/** Returns what the current entry holds, or null for an entry a link or an edited address added. */
	held(): unknown;
	/** Calls `fn` once at each arrival at an entry the page didn't write: a link, an edited address, Back or Forward. Returns the call that stops it. */
	onArrival(fn: () => void): () => void;
	/** Calls `fn` as the page leaves its document, by a reload or for another document, while its entry can still hold what the page returns to. Returns the call that stops it. */
	onLeave(fn: () => void): () => void;
	/** Reloads the page. */
	reload(): void;
};

/** The channel between shu's frame and the page that embeds it. */
export type TEmbedderChannel = {
	/** Calls `fn` with each message the embedding window posts at the deployment's origin, and `refused` with the origin of
	 *  each message the embedding window posts at another. Returns the call that stops receiving. */
	receive(fn: (data: unknown) => void, refused: (origin: string) => void): () => void;
	/** Posts `message` to the embedding window, at the deployment's origin alone. */
	post(message: TFrameMessage): void;
};

/** A node a reader opened in a graph presenter, which the presenter reports to its host as `SHU_EVENT.GRAPH_NODE_CLICK`;
 *  the host opens the resource the node names. */
export type TPresenterNodeClick = { nodeId: string };

/** The calls a host makes on the graph presenter it embeds. */
export type TGraphPresenter = HTMLElement & {
	setQuads(quads: TQuad[], clusters?: TCluster[]): void;
	/** Marks the host's current node as active in the graph. `null` means the host isn't on a node. */
	selectNode(id: string | null): void;
	/** Highlights these nodes and dims the rest of the graph. `null` ends the preview. */
	previewNodes(ids: string[] | null): void;
	/** Returns a summary of what the presenter shows, in the form the chat context reads from each view. */
	summarizeForContext(): TLinkedData | null;
};

/** Where a view holds the graph presenter it embeds. */
export type TPresenterMount = {
	/** Returns the presenter `host` holds in `slot`, or undefined where it doesn't hold one. */
	presenterIn(host: HTMLElement, slot: string): TGraphPresenter | undefined;
	/** Mounts a presenter of `tag` in `host` at `slot`, and returns it. The presenter reads its graph scope from the host. */
	mount(host: HTMLElement, slot: string, tag: string): TGraphPresenter;
};

/** One occurrence a view recorded: its name, its value and attributes where it states them, and when it happened. */
export type TClientBlip = { name: string; value: number | undefined; attributes: Record<string, unknown> | undefined; at: number };

/** What a ring held: its occurrences, oldest first, and how many it dropped since it was last taken. */
export type TBlipBatch = { blips: TClientBlip[]; dropped: number };

/** The page's ring of the latest occurrences. */
export type TBlipRing = {
	/** Holds `blip`, in place of the oldest where the ring is full. */
	record(blip: TClientBlip): void;
	/** Returns what the ring holds and empties it. */
	take(): TBlipBatch;
};

/** The page's hydration element. */
export type THydrationElement = {
	/** Returns the element's text and empties the element, or undefined where the page doesn't hold the element or it is
	 *  empty. */
	take(): string | undefined;
};

/** The shared documents a page holds beside its own code, by the address each is served at. A report's file holds the
 *  documents its records refer to; a page a site serves holds none. */
export type THeldDocuments = {
	/** Returns the document the page holds for `address`, or undefined where it holds none, so the caller reads the address
	 *  itself. A file names the address of the site that wrote it, which a page opened from the file can't reach, so a held
	 *  document serves that address by its path alone. */
	holds(address: string): unknown | undefined;
};

/** The reader's authority on the page, which the page's start installs from the authority area (`page/authority/`). */
export type TAuthority = {
	/** Whether the page holds what `action` requires. */
	may(action: string): boolean;
	/** Returns each action the page holds. */
	holds(): TAction[];
	/** Returns what the page holds, or undefined until it read it. */
	held(): TPageAuthority | undefined;
	/** Returns the first action that a call of `step` lacks under each one delegation that allows the step's own action, or undefined where one holds each. */
	lacksUnderOne(step: TRequirements): TAction | undefined;
	/** Calls `listener` each time what the page holds changes. Returns the call that stops it. */
	changed(listener: () => void): () => void;
	/** Whether the page's key proves a delegation of this instance. */
	provesDelegation(): boolean;
	/** Returns the key that can delegate `action` to the page's key, as the page's own delegations state it, or undefined where they state none. */
	delegator(action: string): string | undefined;
	/** Returns what the page holds once the read the page started ends, or undefined where the page didn't start one. */
	ready(): Promise<TPageAuthority | undefined>;
	/** Returns who writes at the page: the person that paired it, or the page's key where no person did. */
	writer(): Promise<string>;
	/** Holds a delegation the embedding page gave the page's key, in place of `replacing`. */
	hold(delegation: TDelegation, replacing: TDelegation | undefined): void;
	/** Lets go of what the page holds, so it reads it again. */
	forget(): void;
	/** Returns how a call is proven, where the call requires `required`, and a key invokes the actions of `ownRoot` with its own root. */
	prove(required: TRequirements | undefined, ownRoot: readonly string[]): TProveRequest;
	/** Returns the headers of a GET of the absolute address `url` as `action`. */
	readingHeaders(url: string, action: string): Promise<Record<string, string>>;
	/** Reads what the page holds: its key, and what `read` returns as delegated to it, beside what `withoutDelegation` allows. */
	open(read: () => Promise<TDelegations>, withoutDelegation: string[]): Promise<TPageAuthority>;
	/** Reads again what the page holds, by the read `open` makes. Reads asked for while one is under way share it, and a read that fails leaves what the page held. */
	readAgain(open: () => Promise<TPageAuthority>): Promise<TPageAuthority>;
	/** Returns how a request is proven as `action` with the page key's own root, which a step that admits it (`admitsOwnRoot`)
	 *  verifies before the page holds a delegation. */
	proveOwnRoot(action: string): TProveRequest;
};

/** What the page holds of its hydration. */
export type THydrationRead = {
	/** Returns the actuality whose records the page reads. Throws where the page wasn't served with it. */
	actualityId(): TActualityId;
	/** Returns the record of actuality the page carries, or undefined for a page a site serves. */
	carried(): TCachePayload | undefined;
	/** Returns the address the page opens at for a reader who arrives without one, or undefined where it doesn't state one. */
	opensAt(): string | undefined;
	/** Returns what the address the page is served at names, or undefined for a page at an application's own address. */
	named(): TNamedByAddress | undefined;
	/** Returns what the page carries of a view's products, by the step that produces them, or undefined where it doesn't. */
	carriedProducts(method: string): unknown;
	/** Returns the font of the labels the page carries, or undefined for a page a site serves, which reads the site's font. */
	labelFont(): TCarriedLabelFont | undefined;
	/** Returns what the deployment set for the page it served, or undefined for a page no instance served, as the extension's panel isn't. */
	servedSettings(): TDeploymentSettings | undefined;
	/** Returns what the deployment set for the page it served. Throws for a page a site didn't serve with them. */
	settings(): TDeploymentSettings;
	/** Returns the rounds of tool calls an ask starts with, or undefined where the deployment doesn't set them or a site
	 *  didn't serve the page, as for a page that carries a record of actuality, whose ask doesn't send a turn. */
};

/** The page's clipboard. */
export type TClipboard = {
	/** Copies a copy's text, and its HTML where it states one, to the clipboard, and returns whether the clipboard holds them. */
	copy(copied: TCopied): Promise<boolean>;
};
/** What a copy puts on the clipboard: its text, and the HTML of the same content where a view renders one. `of` states what the text holds, where the view holds more than it. */
export type TCopied = { readonly text: string; readonly html?: string; readonly of?: string };

/** The page's custom elements. */
export type TElements = {
	/** Defines `element` under `tag`, where the page doesn't define the tag yet. */
	define(tag: string, element: CustomElementConstructor): void;
	/** Whether the page defines `tag`. */
	isDefined(tag: string): boolean;
	/** Imports `script`, and resolves once it defines `tag`. Throws where the import fails or the script doesn't define
	 *  the element. */
	load(tag: string, script: string): Promise<void>;
};

/** What one of the page's Content-Security-Policies refused, a script or a request, as the browser reports it. */
export type TPolicyRefusal = Pick<SecurityPolicyViolationEvent, "blockedURI" | "effectiveDirective" | "sourceFile" | "lineNumber">;

/** What the browser reports of the page. */
export type TPageObservers = {
	/** Calls `fn` with each script and each request the page's policies refuse. */
	policyRefusals(fn: (refused: TPolicyRefusal) => void): void;
	/** Calls `fn` with each long animation frame, including the frames before the call. Returns false where the browser
	 *  doesn't report long frames. */
	longFrames(fn: (frame: TLongFrame) => void): boolean;
	/** Calls `fn` each time `target`'s box changes size. Returns the call that stops it. */
	resizes(target: Element, fn: () => void): () => void;
	/** Calls `fn` each time an attribute `names` lists changes on `target`, or on an element under it where `subtree`
	 *  holds. Returns the call that stops it. */
	attributes(target: Element, names: readonly string[], subtree: boolean, fn: () => void): () => void;
	/** Calls `fn` each time whether the page matches the media query `query` changes. Returns the call that stops it. */
	mediaChanges(query: string, fn: () => void): () => void;
	/** Calls `fn` each time the page becomes visible again, as where a person returns to its tab. Returns the call that stops it. */
	shownAgain(fn: () => void): () => void;
};

/** An event actuality sends the page: a lifecycle, a log or a time-sync event. */
export type TEvent = Record<string, unknown>;
/** Selects the events a subscriber receives. */
export type TEventFilter = (event: TEvent) => boolean;

/** What an event stream reports of its connection: it opened (first or again), it broke, or it closed. */
export type TStreamReports = { opened(): void; refused(reason: string): void; broke(): void; closed(): void };

/** The events actuality sends the page. A live page reads them from actuality's stream, and a page that carries a record
 *  of actuality reads them from that record. */
export type TEventStream = {
	/** Calls `handler` with each event `filter` selects: first each event the stream holds, then each new one. Returns the
	 *  call that stops it. */
	subscribe(handler: (event: TEvent) => void, filter?: TEventFilter): () => void;
	/** Opens the stream. The page's start opens it before a view reads actuality, since actuality sends only the events after
	 *  a page connects, and the stream holds the events that arrive before a view subscribes. */
	connect(): void;
	/** Calls `fn` at each opening of the stream, and at once where it is open. Returns the call that stops it. */
	opened(fn: () => void): () => void;
	/** Calls `fn` when the stream opens again after a break. The events of the break don't reach a subscriber, so a view
	 *  that follows actuality reads again. Returns the call that stops it. */
	reconnected(fn: () => void): () => void;
	/** Calls `fn` when the stream breaks, and at once where it is broken. Returns the call that stops it. */
	disconnected(fn: () => void): () => void;
	/** Returns how many events the stream received, including those its buffer dropped. */
	totalRecorded(): number;
	/** Closes the stream and removes its subscriptions. */
	close(): void;
};

/** The page's calls of actuality's steps. A served page calls its site, and a test installs a conduit over a map of responses. */
export type TConduit = {
	/** Calls the step `link` names and returns its products, parsed by `schema`. `why` states the reader's intent. Throws where the
	 *  site doesn't respond, refuses the call, or returns products `schema` doesn't parse, naming the method and each field. `signal`,
	 *  where the reader states one, stops the call before its time limit, as a view that no longer shows the read stops it. */
	follow<S extends z.ZodType>(link: TLink, why: string, schema: S, signal?: AbortSignal): Promise<z.output<S>>;
	/** Calls the step `link` names and passes each chunk it streams to `onChunk`. `opts.onStart` is called as the stream starts,
	 *  before the first chunk, and `opts.signal` stops the stream. */
	followStream(link: TLink, onChunk: (chunk: TStreamChunk) => void, opts: { why: string; signal?: AbortSignal; onStart?: () => void }): Promise<void>;
	/** Calls `fn` with a conduit whose calls each act under one place in actuality's sequence, which `action.begin` allocates
	 *  for the group and records `why` against. Each group holds its own place. */
	group<T>(why: string, fn: (g: TConduit) => Promise<T>): Promise<T>;
	/** Builds the call of the step `link` names, signed as `follow` signs it, and doesn't send it. A call that holds only with the person's
	 *  verification of the whole signed request is signed here, held by the instance under a challenge, and sent once the person approves it. */
	sign(link: TLink): Promise<TRpcCall>;
};

/** A pane element of the strip, as the pane strip drives it. */
export type TPaneElement = HTMLElement & {
	readonly docked: boolean;
	/** States the wait for the load of the pane's view, `loading`, until the view stands, or the refusal of a load that failed. */
	awaitView(loading: Promise<unknown>): void;
	setMinimized(minimized: boolean): void;
	setMaximized(maximized: boolean): void;
	setDocked(docked: boolean): void;
	setPinned(pinned: boolean): void;
	close(): void;
	/** Where the reader is in the pane. */
	readonly place: TPanePlace;
};

/** The strip of panes, as the pane strip drives it. */
export type TStripElement = HTMLElement & {
	readonly panes: TPaneElement[];
	addPane(pane: TPaneElement): void;
	removePane(index: number): void;
	layoutColumns(): void;
	updateAccordion(): void;
	applyActive(): void;
};

/** The names a pane strip marks its panes with and follows their controls by: the pane element's tag, the attributes of a pane's column type, its pin and its
 *  close control, and the events of a pane's minimize, maximize, dock and expand. `followsActive` lists the tags of the views that follow the page's active
 *  record, whose panes a prune keeps open as it keeps a pinned pane. */
export type TPaneMarks = {
	paneTag: string;
	columnType: string;
	pinned: string;
	closable: string;
	followsActive: readonly string[];
	events: { minimize: string; maximize: string; dock: string; expand: string };
};

/** A pane element as the pane strip makes it: its id, label and column type, whether it closes, where it stands, and its view.
 *  `load` loads the view's module, and `seed` gives the view what it shows before it attaches. */
export type TPaneSpec = {
	id: string;
	label: string;
	columnType: string;
	closable: boolean;
	docked: boolean;
	minimized: boolean;
	viewTag: string;
	load(): Promise<void>;
	seed(view: HTMLElement): void;
};

/** A change a pane's own control makes: its flag, or where it stands. */
export type TPaneControl = { flag: "min" | "max" | undefined } | { docked: boolean };

/** The strip's pane elements, which the pane pipeline creates, updates and removes as the pane machine's state names them. */
export type TPaneStrip = {
	/** Each pane's id, in the strip's order. */
	ids(): string[];
	/** Returns where the reader is in each pane, by its id. */
	places(): TPlaces;
	/** Returns the view of the pane `id`, or undefined where the strip doesn't hold the pane. */
	view(id: string): HTMLElement | undefined;
	remove(id: string): void;
	/** Sets the label of the pane `id`, a pane the page renders, such as its index pane, among them. */
	label(id: string, label: string): void;
	/** Sets a pane's label, minimize and placement. Returns whether its placement changed. */
	update(id: string, label: string, minimized: boolean, docked: boolean): boolean;
	/** Makes a pane, which stands at once and states the wait for its view, then loads the view and resolves it once its element is defined. Resolves undefined where the strip
	 *  holds a pane of that id, where the load failed, which the pane states, or where the pane left the strip during the load. */
	open(spec: TPaneSpec): Promise<HTMLElement | undefined>;
	/** Lays the strip out once its panes match the machine: its columns' widths where a placement changed, then the pane
	 *  `maximized` maximized and the others not, then its accordion and its active pane. */
	settle(maximized: string | null, placementChanged: boolean): void;
	/** Returns the ids of the panes after the pane `source` is in that a prune closes: the panes that aren't pinned or
	 *  docked and whose view doesn't follow the page's active record. Undefined where `source` isn't in a pane of the strip. */
	after(source: Element | Event): string[] | undefined;
	/** Returns the id of the pane `source` is in, or undefined where it isn't in a pane of the strip. */
	paneOf(source: Element | Event): string | undefined;
	/** Unpins and closes the pane `id`, which returns to where the page declares it. */
	close(id: string): void;
	/** Calls `handler` with each change a pane's own control makes. */
	onControl(handler: (id: string, control: TPaneControl) => void): void;
};

/** The remedies the page performs itself: a reload of the page. */
export type TRemedies = { reloadPage(): void };

/** The page's diagnostic channel to actuality: a diagnostic it reports, and a failure it caught, which in development it also throws. */
export type TClientLog = {
	report(level: THaibunLogLevel, source: string, message: string, attributes?: Record<string, unknown>): void;
	failure(source: string, what: string, err: unknown): void;
};
