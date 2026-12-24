/**
 * Shared base for every view that hosts a <shu-graph-scene> over the clustered-quad snapshot: the graph view and the
 * class browser today, and any other host of the same scene. It owns the one data pathway, fetch, live SSE merge,
 * type filter, cluster + neighborhood expansion, selection, and the one scene pathway: the light DOM the scene needs,
 * the model pushed to it, the cursor paint, and the scene outputs relayed as app events. A host declares what it is
 * (`rootConcern`) and what slice of the data its scene shows (`buildSceneModel`), and overrides a hook only where it
 * differs, so two hosts of one scene cannot drift apart.
 */
import { html, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { changesTaskStates } from "../../derivations/task-states.js";
import type { TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import type { TShuConcern } from "../../../domains/concern-targets.js";
import * as z from "zod";
import { ShuElement } from "../../components/shu-element.js";
import { subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import { SHU_EVENT, SHU_ATTR } from "../../../domains/elements.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TPageRefusal } from "../../domains/refusal.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { QuadSchema, type TCluster, type TQuad } from "@haibun/core/lib/quad-types.js";
import { getConcernCatalog, getRels, typeGroups, hasCatalog } from "../../controllers/catalog-controller.js";
import { typesAlong } from "../../derivations/catalog.js";
import { DEFAULT_PER_TYPE_LIMIT, MAX_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { GraphDataController, currentSnapshot, mergeStreamed, movedFromSnapshot } from "../controllers/graph-data-controller.js";
import { SubjectController } from "../../controllers/subject-controller.js";
import type { TRecord } from "../../domains/current-subject.js";
import { ShuGraphFilter } from "./shu-graph-filter.js";
import { consumeGraphScope, heldGraphScope, type TGraphScope } from "../controllers/graph-scope.js";
import "./scene.js";
import type { ShuGraphScene } from "./scene.js";
import type { GraphSceneModel } from "../domains/scene-model.js";
import {
	accessKeysOf,
	effectiveHiddenTypes,
	filterQuadsByAccess,
	parseRecencyPreset,
	RECENCY_ALL,
	subjectScopedOverrides,
	typesOfGroups,
	type TRecencyFilter,
} from "../derivations/graph-filter.js";
import { ACCESS_SCOPE } from "@haibun/core/lib/records/domains/access-ring.js";
import { ClockController } from "../../controllers/clock-controller.js";
import { LiveReadController } from "../../controllers/live-read-controller.js";
import { TimelineViewController } from "../../controllers/timeline-view-controller.js";
import type { TCopied } from "../../ports.js";

/** The name the trailing paint of a cursor burst is held under. */
const CURSOR_PAINT = "cursor-paint";

/** The source the clustered graph view reports under. */
const CLUSTERED_SOURCE = "clustered-graph-view";
const LOG_WARN = "warn";

const ClusterFieldSchema = z.object({
	type: z.string(),
	totalCount: z.number(),
	sampledCount: z.number(),
	omittedCount: z.number(),
	saturated: z.boolean().optional(),
	sampledSubjects: z.array(z.string()),
	omittedUnder: z.record(z.string(), z.number()).optional(),
	displayLabels: z.record(z.string(), z.string()),
	// Site principal per sampled subject served by a FEDERATED peer (omitting it makes the parse strip the federation stamp).
	sites: z.record(z.string(), z.string()).optional(),
});

/** The state fields every clustered-graph view shares; a subclass spreads this into its own `z.object({...})`. */
export const clusteredGraphStateShape = {
	quads: z.array(QuadSchema),
	clusters: z.array(ClusterFieldSchema),
	/** The responding instance's site principal: the serving site of every subject a cluster's `sites` doesn't override. */
	site: z.string().optional(),
	perTypeLimit: z.number().int().positive(),
	hiddenGraphs: z.array(z.string()),
	// The predicates whose edges are hidden (the filter's properties group). Node visibility is per type; edge
	// visibility is per predicate: the two travel together from the one filter.
	hiddenPredicates: z.array(z.string()),
	expandedGraphs: z.array(z.string()),
};

const ClusteredGraphStateSchema = z.object(clusteredGraphStateShape);
type TClusteredGraphState = z.infer<typeof ClusteredGraphStateSchema>;

/** The state every clustered-graph view opens with, before its first read (CA4D7); a subclass spreads it into its own. */
export const clusteredGraphInitialState = {
	quads: [],
	clusters: [],
	perTypeLimit: DEFAULT_PER_TYPE_LIMIT,
	hiddenGraphs: [],
	hiddenPredicates: [],
	expandedGraphs: [],
} satisfies z.input<typeof ClusteredGraphStateSchema>;

/** The graph view nearest above `el`, whose light DOM renders it. */
export const graphHostOf = (el: Element): Element | null => {
	for (let at = el.parentElement; at !== null; at = at.parentElement) if (at instanceof ShuClusteredGraphView) return at;
	return null;
};

export abstract class ShuClusteredGraphView<T extends z.ZodObject<typeof clusteredGraphStateShape>> extends ShuElement<T> {
	protected knownClusters = new Map<string, TCluster>();
	protected fetchedSubjects = new Set<string>();
	private connecting = false;
	// The user's explicit per-type visibility choices (from <shu-graph-filter>, persisted there). hiddenGraphs is DERIVED
	// from these + the hidden groups via effectiveHiddenTypes, never stored as the truth, so
	// a hidden group's default is re-applied every load and a toggle is the only thing that sticks. A host reads them
	// for a read of its own that hides what the reader hid.
	protected filterOverrides: Record<string, boolean> = {};
	/** The class expression of each type whose sample the filter narrows to the records it selects (from <shu-graph-filter>). */
	protected filterQueries: Record<string, string> = {};
	/** What the next model the view pushes does to what is drawn: a filter change lays its records out again and frames them
	 *  ("arrange"), or leaves the places and the camera where they are when the view holds them ("hold"). Every other change
	 *  (a live batch, a cursor move, a reconnect's re-read) pushes with neither, which keeps the streamed-data path. */
	private nextModelChange: "arrange" | "hold" | null = null;

	private recencyFilter: TRecencyFilter = { preset: RECENCY_ALL, scope: ACCESS_SCOPE.both };
	private activeAccessKeys: ReadonlySet<string> | null = null;

	/** Whether this view's reader keeps the places the layout holds and the camera the reader set when the filter changes.
	 *  Only a view whose head offers the choice changes it; every other view lays the records out again, the default. */
	protected get holdsPlacesThroughFilter(): boolean {
		return false;
	}

	/** The graph scope the host above it provides. */
	readonly #scope = consumeGraphScope(this);

	/** The view's graph scope: the store its filter choices persist under, and the snapshot it reads, as the host above it provides
	 *  them, else the main graph's. A view with its own snapshot fetches and holds it apart: its refetches (chip toggles, per-type
	 *  limit) never replace another scope's data, and another view's never replace its. Live SSE observations extend every scope.
	 *  A view that provides a scope to its children states its own, since a provider ignores a request from its own host. */
	protected graphScope(): TGraphScope {
		return heldGraphScope(this.#scope);
	}

	// The shared fields, typed by the constraint: every subclass schema includes clusteredGraphStateShape.
	/** The view's data: its scope's snapshot, a record's neighbourhood, and the count of the reads it started and settled.
	 *  A subclass states its scope as a constant through its getter, which the initialiser reads. */
	protected readonly data = new GraphDataController(() => this.graphScope().snapshot);

	protected get cgState(): TClusteredGraphState {
		return this.state;
	}
	protected setGraphState(partial: Partial<TClusteredGraphState>): void {
		this.setState(partial as Partial<z.infer<T>>);
	}

	/** External-data mode: the host that embeds the view gives it all its data and its selection, so the view doesn't
	 *  read from the store or follow the page selection. */
	protected get usesExternalData(): boolean {
		return false;
	}

	/** An external host's graph: its quads and clusters, drawn as given, with the types the reader hid kept hidden. */
	protected setExternalData(quads: TQuad[], clusters: TCluster[]): void {
		this.knownClusters = new Map(clusters.map((cluster) => [cluster.type, cluster]));
		this.setGraphState({ quads, clusters, hiddenGraphs: this.hiddenForSnapshot({ clusters, quads }) });
		this.onGraphData();
	}

	/** Light DOM: the scene resolves its A-Frame camera through the document, and its chrome positions against the host. */
	createRenderRoot(): HTMLElement {
		return this;
	}

	/** The page target a feature waits on before driving this host, which each host declares as its own. */
	protected abstract get rootConcern(): TShuConcern;

	/** How many times the view was put on the page. */
	#connections = 0;

	/** The scene a host draws in, another each time the host is put on the page, since a scene ends as it leaves the page. The host gives it
	 *  everything it draws from: its model and its selection here, and what a host adds in `onGraphConnected`. */
	protected sceneTpl(): TemplateResult {
		return html`<div class="graph-area">${keyed(this.#connections, html`<shu-graph-scene></shu-graph-scene>`)}</div>`;
	}

	/** The slice of the snapshot this host's scene shows: the whole graph, or the part of it that a scoped host shows. */
	protected abstract buildSceneModel(): GraphSceneModel;

	/** The scene is a child of the host, and on a host that hides it (a text tab) it is out of the DOM rather than
	 *  hidden, so its render loop never runs where it is not shown. */
	protected get scene(): ShuGraphScene | null {
		return this.ownElement<ShuGraphScene>("shu-graph-scene");
	}

	/** The element `tag` this host renders in its light DOM, never one a graph view nested in it renders, such as a presenter a view
	 *  in the host mounts to draw its own graph. */
	private ownElement<E extends Element>(tag: string): E | null {
		const held = [...this.querySelectorAll<E>(tag)].find((el) => graphHostOf(el) === this);
		return held === undefined ? null : held;
	}

	/** A copy takes the graph's JSON-LD as the scene states it. */
	override copied(): Promise<TCopied> {
		return Promise.resolve({ text: this.mountedScene.graphCopyText() });
	}

	protected override get copyable(): boolean {
		return super.copyable && this.scene !== null;
	}

	/** The mounted scene, which an action on the scene reads: a host renders its scene before it offers such an action. */
	protected get mountedScene(): ShuGraphScene {
		const scene = this.scene;
		if (!scene) throw new Error(`<${this.localName}> has no <shu-graph-scene> yet, so an action on the graph can't run. The view must render its scene first.`);
		return scene;
	}

	/** The queries a pane opened on the graph carries (a filter link's records): the filter narrows each type's sample to them. A pane
	 *  that carries a step's products instead leaves the queries as they are. */
	set products(data: Record<string, unknown>) {
		const { queries } = this.productsAs(z.looseObject({ queries: z.record(z.string(), z.string()).optional() }), data);
		if (queries === undefined) return; // the products of a step's end, which the graph reads from its carrier
		const filter = this.filterEl;
		if (filter) filter.setQueries(queries);
		else this.pendingQueries = queries; // a pane opens its view before the view renders its filter
	}
	private pendingQueries: Record<string, string> | undefined;

	protected get filterEl(): ShuGraphFilter | null {
		return this.ownElement<ShuGraphFilter>("shu-graph-filter");
	}

	/** Feed the scene the current data slice and refresh the filter's chip source (the filter is host-owned). A slice the
	 *  filter narrowed is laid out again and framed, so the records left don't stand among the space of the ones hidden. */
	protected pushSceneModel(): void {
		this.filterEl?.setSource(this.knownClusters, this.cgState.quads, this.activeAccessKeys, this.subjectType);
		const scene = this.scene;
		if (scene === null) return;
		const model = this.buildSceneModel();
		const change = this.nextModelChange;
		this.nextModelChange = null;
		if (change === "arrange") scene.arrangeModel(model);
		else scene.setModel(model, change === "hold");
	}

	/** Runs each time the view has rendered on the page, before it reads its snapshot: its scene and filter exist by then, so the scene
	 *  outputs every host takes the same way are listened to here. A host adds its own after this. */
	protected onGraphConnected(): void {
		if (this.pendingQueries) this.filterEl?.setQueries(this.pendingQueries);
		this.pendingQueries = undefined;
		// A graph a host embeds is found by the host's page target, so a page holding it beside the main graph finds one of each.
		if (!this.usesExternalData) this.dataset.concern = this.rootConcern;
		this.#showSubject(this.#subject.record);
		// Hovering a type chip previews its cluster: every other type dims while the pointer is on it.
		this.autoListen(this, SHU_EVENT.GRAPH_TYPE_PREVIEW, ((e: CustomEvent<{ type: string | null }>) => {
			const type = e.detail.type ?? null;
			this.scene?.setPreview(type === null ? null : { type });
		}) as EventListener);
	}
	/** What the view opens before it reads its snapshot, so its first read states it. */
	protected openScenes(): Promise<void> {
		return Promise.resolve();
	}
	/** Repaint after a data change: the scene takes the new slice. */
	protected onGraphData(): void {
		this.pushSceneModel();
	}
	/** What the reader is on, as the machine states it: the scene highlights it, and its neighborhood is fetched where
	 *  the graph does not hold it yet. */
	#subject = new SubjectController(this, (record) => {
		this.#showSubject(record);
		if (record && !this.usesExternalData) void this.fetchIfMissing(record.id, record.label);
	});
	#showSubject(record: TRecord | null): void {
		if (this.usesExternalData) return;
		this.filterEl?.setSelectedType(record?.label ?? null);
		this.onGraphSelection(record?.id ?? null, record?.label ?? null);
	}

	/** A selection (from any view): the scene highlights it; the base also fetches its neighborhood (below). */
	protected onGraphSelection(subject: string | null, _label: string | null): void {
		this.scene?.setSelectedSubject(subject);
	}

	/** The time-visible slice of the snapshot: quads at/before the global time cursor (all of them without a cursor).
	 * The ONE time pathway every clustered graph view renders from, never `state.quads` directly, so scrubbing
	 * the shared timeline hides/restores the same objects in every view. */
	protected get visibleQuads(): TQuad[] {
		return filterQuadsByAccess(this.timeline.shownBy(this.cgState.quads), this.activeAccessKeys);
	}

	private lastTimeSync = 0;
	/** The page's clock, which holds the trailing paint of a cursor burst and cancels it as the view leaves the page. */
	readonly #clock = new ClockController(this);
	/** Coalesce window for cursor moves during a continuous scrub/play. Overridable: an imperative view that re-styles
	 *  quickly on a cursor move uses a shorter window for a snappier scrub. */
	protected get timeSyncCoalesceMs(): number {
		return 500;
	}
	/** Imperative repaint for a cursor move. Default routes through the data path; an imperative view overrides to
	 *  re-STYLE promptly: a cursor move re-places depth without changing the model, so it need not wait on the
	 *  streamed-data coalesce (and must not stack a second debounce on top of this one). */
	protected onTimeCursorPaint(): void {
		this.pushSceneModel();
		this.scene?.setTimeCursorValue(this.timeline.cursor);
	}
	/** The instant this view shows, which is the page's time cursor or the moment `data-snapshot-time` states. The cursor
	 *  moves on each frame of a scrub or a play, so a move repaints the view at most once per `timeSyncCoalesceMs`: the
	 *  first move of a burst paints at once, and a later call paints the final position. */
	protected readonly timeline = new TimelineViewController(this, { onMove: () => this.#cursorMoved() });

	#cursorMoved(): void {
		const apply = () => {
			this.lastTimeSync = this.#clock.now();
			this.refresh(); // the reactive overview re-renders from visibleQuads
			this.onTimeCursorPaint(); // an imperative renderer re-styles from visibleQuads
		};
		if (this.#clock.now() - this.lastTimeSync >= this.timeSyncCoalesceMs) apply();
		else this.#clock.coalesce(CURSOR_PAINT, this.timeSyncCoalesceMs, apply);
	}
	protected override onConnected(): void {
		this.#connections++;
		this.requestUpdate();
		this.autoListen(this, SHU_EVENT.GRAPH_FILTER_CHANGE, ((
			e: CustomEvent<{ overrides: Record<string, boolean>; hiddenPredicates: string[]; perTypeLimit: number; queries: Record<string, string>; recency?: TRecencyFilter }>,
		) => {
			// The filter reports the user's explicit overrides; hidden = those combined with each cluster's declared default.
			this.filterOverrides = e.detail.overrides;
			this.filterQueries = e.detail.queries;
			if (e.detail.recency) this.recencyFilter = e.detail.recency;
			this.setGraphState({ hiddenPredicates: e.detail.hiddenPredicates, perTypeLimit: e.detail.perTypeLimit });
			if (this.connecting) return;
			this.nextModelChange = this.holdsPlacesThroughFilter ? "hold" : "arrange";
			this.commitOverrides(e.detail.perTypeLimit);
			void this.refreshRecentAccess();
		}) as EventListener);
		this.autoListen(this, SHU_EVENT.GRAPH_CLUSTER_EXPAND, (() => {
			// Raise the sample toward the SAME ceiling the filter slider expresses, never silently past it. The filter
			// owns the limit: raising it there persists the value and its dispatch drives the one refetch path a slider
			// change takes.
			const nextLimit = Math.min(MAX_PER_TYPE_LIMIT, Math.max(this.cgState.perTypeLimit * 2, this.cgState.perTypeLimit + 100));
			if (nextLimit === this.cgState.perTypeLimit) return;
			const filter = this.filterEl;
			if (!filter) throw new Error(`<${this.localName}> has no graph filter, so the sample limit can't be raised`);
			filter.raiseLimitTo(nextLimit);
		}) as EventListener);

		// One persistence source for the overrides + limit across every clustered view: the embedded <shu-graph-filter>,
		// read per the view's graph scope (graphScope) so a scoped host (a class browser, an embedded graph) never
		// shares the main graph's choices. hiddenGraphs is computed (defaults + overrides) as the data arrives.
		const initial = ShuGraphFilter.getPersistedFilter(this.graphScope().persist);
		this.filterOverrides = initial.overrides;
		this.filterQueries = initial.queries;
		this.recencyFilter = initial.recency;
		this.setGraphState({ hiddenPredicates: initial.hiddenPredicates, perTypeLimit: initial.perTypeLimit });
		this.connecting = !this.usesExternalData;
	}

	protected override async onRendered(left: AbortSignal): Promise<void> {
		this.onGraphConnected();
		if (this.usesExternalData) return this.onGraphData(); // what the host gave before the scene existed
		await this.openScenes();
		this.connecting = false;
		await this.refetchSnapshot({ perTypeLimit: this.cgState.perTypeLimit });
		if (this.recencyFilter.preset !== RECENCY_ALL) await this.refreshRecentAccess();

		if (left.aborted || this.hasAttribute(SHU_ATTR.SNAPSHOT_TIME)) return; // snapshot mode: one fetch, without live updates

		this.autoTeardown(
			subscribeBatchedEvents({
				onBatch: (events) => {
					const quads = extractQuadsFromEvents(events);
					if (quads.length === 0) return;
					mergeStreamed(quads);
					// Repaint on EVERY batch. Instrumentation graphs (SeqPath, observation/*, variables, facts) are ordinary
					// toggleable graph elements, not a special case: they must stream in and render like any other type. The
					// render→RPC→observe→render loop this once guarded against is gone: the overview now paints client-side
					// (graphToSvg), so a repaint doesn't issue an RPC to re-observe. Frequent batches are coalesced by the paint debounce.
					this.syncFromSnapshot();
					const restated = changesTaskStates(this.taskStatesRead, quads, hasCatalog() ? getConcernCatalog().persisted : {});
					if (restated || movedFromSnapshot(quads, this.graphScope().snapshot)) this.#snapshot.again();
					if (this.recencyFilter.preset !== RECENCY_ALL) this.#recentAccess.again();
				},
				// What was written while the stream was down didn't arrive in a batch.
				onReconnect: () => {
					this.#snapshot.again();
					if (this.recencyFilter.preset !== RECENCY_ALL) this.#recentAccess.again();
				},
			}),
		);
	}

	// Snapshot clusters plus types seen only in live quads.
	protected allKnownGraphs(): Set<string> {
		const all = new Set<string>(this.knownClusters.keys());
		for (const q of this.cgState.quads) all.add(q.namedGraph);
		return all;
	}

	/** The type an index states as the graph's subject, which scopes the graph to its records, or null for a graph of the whole store. */
	protected get subjectType(): string | null {
		return null;
	}

	/** The reader's choices of the types in `types`, after the choice that scopes the graph to its subject, which the reader's own choices outrank. */
	private overridesFor(types: Iterable<string>): Record<string, boolean> {
		return subjectScopedOverrides(types, this.subjectType, this.filterOverrides);
	}

	/** Each type the view holds, as shown or hidden as the view shows it: a read of its own that hides what the view hides states these. */
	protected get shownTypes(): Record<string, boolean> {
		const known = [...this.allKnownGraphs()];
		const hidden = new Set(this.hiddenGraphsFor(known));
		return Object.fromEntries(known.map((type) => [type, !hidden.has(type)]));
	}

	/** hiddenGraphs is DERIVED, never the stored truth: the types of the hidden groups combined with the user's
	 *  explicit overrides, applied to every known type (snapshot clusters AND types seen only in live quads, so a graph
	 *  that streams in mid-run, without a server cluster yet, is classified the moment it appears). */
	private hiddenGraphsFor(types: Iterable<string>): string[] {
		const known = [...types];
		return effectiveHiddenTypes(known, this.overridesFor(known), typesOfGroups(typeGroups()));
	}
	private computeHiddenGraphs(): string[] {
		return this.hiddenGraphsFor(this.allKnownGraphs());
	}
	/** The hidden set for a freshly-arrived snapshot: its clusters AND the named graphs of its quads (the latter catch a
	 *  type that exists only as streamed quads, without a cluster record yet). */
	private hiddenForSnapshot(snap: { clusters: ReadonlyArray<TCluster>; quads: ReadonlyArray<TQuad> }): string[] {
		const types = new Set<string>();
		for (const c of snap.clusters) types.add(c.type);
		for (const q of snap.quads) types.add(q.namedGraph);
		return this.hiddenGraphsFor(types);
	}

	/** Whether a visibility change narrows the refetch to the visible types (the main graph's limit optimization).
	 *  A small-scope view (the class browser) overrides to false: it always fetches the full set and applies visibility
	 *  client-side, so the served schema is always pruned against complete evidence. */
	protected get narrowsRefetchToVisible(): boolean {
		return true;
	}

	private commitHidden(hiddenGraphs: string[], visibleTypes: string[] | undefined, perTypeLimit: number): void {
		this.setGraphState({ hiddenGraphs });
		// An external host's graph is all there is: the view draws it again, and doesn't read from the store.
		if (this.usesExternalData) this.onGraphData();
		else void this.refetchSnapshot({ types: this.narrowsRefetchToVisible ? visibleTypes : undefined, perTypeLimit });
	}

	/** Commit the hidden set the current overrides state, read at `perTypeLimit`. */
	protected commitOverrides(perTypeLimit: number): void {
		const { hidden, visibleTypes } = this.#visibility();
		this.commitHidden(hidden, visibleTypes, perTypeLimit);
	}

	/** The hidden set the current overrides state, and the types a read of the visible ones names, or undefined where none is known. */
	#visibility(): { hidden: string[]; visibleTypes: string[] | undefined } {
		const hidden = this.computeHiddenGraphs();
		const shown = [...this.allKnownGraphs()].filter((t) => !hidden.includes(t));
		// What a shown record generated, such as a task's commits, and the schedule it repeats by are read with it: a calendar reads their times,
		// whether or not their types are shown.
		const readWith = [LinkRelations.GENERATED.rel, LinkRelations.EVENT_SCHEDULE.rel];
		const { persisted } = getConcernCatalog();
		const visibleTypes = [...new Set([...shown, ...shown.flatMap((type) => (persisted[type] === undefined ? [] : typesAlong(persisted[type], readWith)))])];
		return { hidden, visibleTypes: visibleTypes.length > 0 ? visibleTypes : undefined };
	}

	/** Refreshes the active `(label, id)` key set when a recency window or last-N filter is active. */
	private async refreshRecentAccess(): Promise<void> {
		if (this.usesExternalData) return;
		const bounds = parseRecencyPreset(this.recencyFilter.preset, this.timeline.cursor ?? Date.now());
		if (bounds === null) {
			if (this.activeAccessKeys !== null) {
				this.activeAccessKeys = null;
				this.onGraphData();
			}
			return;
		}
		this.#recentAccess.began();
		try {
			const entries = await this.data.readRecentAccess({ ...bounds, scope: this.recencyFilter.scope });
			this.activeAccessKeys = accessKeysOf(entries);
			this.onGraphData();
		} catch (err) {
			reportToRun(LOG_WARN, CLUSTERED_SOURCE, `recent store activity could not be read: ${errorDetail(err)}`);
		}
	}

	/** The task states the site read with the last snapshot this view read, or undefined where the page's held graph returned it. */
	protected taskStatesRead: TTaskStatesRead | undefined;

	/** The read of the snapshot, with its task states, after a batch changed what they derive from, or after a break of the stream. */
	readonly #snapshot = new LiveReadController(this, () =>
		this.refetchSnapshot({ types: this.narrowsRefetchToVisible ? this.#visibility().visibleTypes : undefined, perTypeLimit: this.cgState.perTypeLimit }),
	);
	/** The read of the store's recent activity after a batch, which a recency filter narrows the records by. */
	readonly #recentAccess = new LiveReadController(this, () => this.refreshRecentAccess());

	/** The refusal of the last read of the snapshot, such as a filter's query the site or the graph the page holds doesn't run; undefined
	 *  once a read returns. */
	protected snapshotRefusal: TPageRefusal | undefined;

	/** The reads of the snapshot this view has started, so the outcome of one that a later one overtook isn't drawn. */
	#snapshotReads = 0;

	/** Read the scope's snapshot again and draw it. A refused read keeps the snapshot the view holds and states its refusal. */
	protected async refetchSnapshot(opts: { perTypeLimit: number; types?: string[] }): Promise<void> {
		const read = ++this.#snapshotReads;
		this.#snapshot.began();
		try {
			const snap = await this.data.readSnapshot(opts.perTypeLimit, opts.types, this.filterQueries);
			if (read !== this.#snapshotReads) return;
			this.snapshotRefusal = undefined;
			this.taskStatesRead = snap.taskStates;
			for (const c of snap.clusters) this.knownClusters.set(c.type, c);
			// On-demand subjects are in the fresh snapshot now; clearing lets one re-load if a new limit sampled it out.
			this.fetchedSubjects.clear();
			this.setGraphState({ quads: snap.quads, clusters: snap.clusters, site: snap.site, perTypeLimit: opts.perTypeLimit, hiddenGraphs: this.hiddenForSnapshot(snap) });
			this.onGraphData();
		} catch (err) {
			if (read !== this.#snapshotReads) return;
			this.snapshotRefusal = refusalOf(err, () => void this.refetchSnapshot({ perTypeLimit: opts.perTypeLimit, types: opts.types }));
			this.requestUpdate();
			reportToRun(LOG_WARN, CLUSTERED_SOURCE, `the graph snapshot could not be read again, so the view still shows its previous snapshot: ${errorDetail(err)}`);
		}
	}

	/** Draw the scope's current snapshot, with the `extra` fields a caller sets beside it. */
	protected syncFromSnapshot(extra?: Partial<TClusteredGraphState>): void {
		const snap = currentSnapshot(this.graphScope().snapshot);
		for (const c of snap.clusters) this.knownClusters.set(c.type, c);
		// Recompute hiddenGraphs on every live SSE batch so a graph that FIRST appears mid-run (e.g. a new observation/*
		// type from a web interaction) is classified the moment it streams in, not left visible until the next refetch.
		// Safe to do every batch because an imperative renderer keys its repaint off the VISIBLE model, not this set: a
		// hidden-only change leaves the visible model untouched, so it never triggers a re-layout (it once did, which both
		// showed mid-run instrumentation and re-spread the graph off-frame).
		this.setGraphState({ quads: snap.quads, clusters: snap.clusters, site: snap.site, hiddenGraphs: this.hiddenForSnapshot(snap), ...extra });
		this.onGraphData();
	}

	/** Reveal a selected subject's bounded neighborhood (both directions, pinned), once per view lifetime. */
	protected async fetchIfMissing(subject: string, label: string): Promise<void> {
		if (this.fetchedSubjects.has(subject)) return;
		if (!getRels(label)) return; // non-individual graphs (facts, observation/*, variables) don't have a neighborhood
		this.fetchedSubjects.add(subject);
		try {
			const types = await this.data.expand(label, subject);
			if (types.size === 0) return;
			// Expand every touched type so revealed nodes render instead of staying inside a collapsed cluster.
			const expanded = [...new Set([...this.cgState.expandedGraphs, ...types])];
			this.syncFromSnapshot({ expandedGraphs: expanded });
		} catch (err) {
			// Removed from the fetched set, so a later selection of the subject reads its neighborhood again.
			this.fetchedSubjects.delete(subject);
			reportToRun(LOG_WARN, CLUSTERED_SOURCE, `the neighborhood of ${subject} could not be read: ${errorDetail(err)}`);
		}
	}
}
