/**
 * Shared base for every view that hosts a <shu-graph-scene> over the clustered-quad snapshot: the graph view and the
 * class browser today, and any other host of the same scene. It owns the one data pathway, fetch, live SSE merge,
 * type filter, cluster + neighborhood expansion, selection, and the one scene pathway: the light DOM the scene needs,
 * the model pushed to it, the cursor paint, and the scene outputs relayed as app events. A host declares what it is
 * (`rootConcern`) and what slice of the data its scene shows (`buildSceneModel`), and overrides a hook only where it
 * differs, so two hosts of one scene cannot drift apart.
 */
import { pointedRecord } from "../../controllers/page-cell-controller.js";
import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { changesTaskStates, withTestEdges } from "../../derivations/task-states.js";
import type { TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { SHU_CONCERNS, type TShuConcern } from "../../../domains/concern-targets.js";
import * as z from "zod";
import { ShuElement } from "../../components/shu-element.js";
import { subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import { SHU_EVENT, SHU_ATTR } from "../../../domains/elements.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { catalog, hasCatalog } from "../../controllers/catalog-controller.js";
import { statesReads } from "../../controllers/registry-controller.js";
import { waitingTpl } from "../../components/empty-state.js";
import { DEFAULT_PER_TYPE_LIMIT, type TGraphSnapshot, type TReadSnapshot } from "../domains/snapshot.js";
import { joinedTaskStates, readSoFar, type TReadSoFar } from "../derivations/snapshot-parts.js";
import { graphDrawing } from "../controllers/drawing-controller.js";
import { GraphDataController, currentSnapshot, mergeIntoSnapshots } from "../controllers/graph-data-controller.js";
import { SubjectController } from "../../controllers/subject-controller.js";
import type { TRecord } from "../../domains/current-subject.js";
import { ShuGraphFilter, type TFilterReport } from "./shu-graph-filter.js";
import { consumeGraphScope, heldGraphScope, type TGraphScope } from "../controllers/graph-scope.js";
import "./scene.js";
import type { ShuGraphScene } from "./scene.js";
import type { GraphSceneModel } from "../domains/scene-model.js";
import { effectiveHiddenTypes, subjectScopedOverrides, typesOfGroups } from "../derivations/graph-filter.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import type { TPageWindow } from "../../domains/page-window.js";
import { pageWindow, pageWindowStated } from "../../controllers/page-window-controller.js";
import { ClockController } from "../../controllers/clock-controller.js";
import { LoadController } from "../../controllers/load-controller.js";
import { readOutcome } from "../../controllers/read-controller.js";
import { loadRefusalTpl, refusalTpl } from "../../components/load-renders.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TPageRefusal } from "../../domains/refusal.js";
import { TimelineViewController } from "../../controllers/timeline-view-controller.js";
import type { TShownRecords } from "../../controllers/record-controller.js";

/** The name the trailing paint of a cursor burst is held under. */
const CURSOR_PAINT = "cursor-paint";

/** The source the clustered graph view reports under. */
const CLUSTERED_SOURCE = "clustered-graph-view";
const LOG_WARN = "warn";
/** What a graph states where it draws a marked record without the edges that reach it. */
export const INCOMING_UNSERVED_SAID = "the edges that reach a marked record aren't drawn: this site doesn't offer the step that reads them";

// C-DECISION: the state doesn't parse the graph's records again. The page parsed them where it read them, and a parse at each change of any field would take as long as the graph is large.
/** The state fields every clustered-graph view shares; a subclass spreads this into its own `z.object({...})`. */
export const clusteredGraphStateShape = {
	quads: z.custom<TQuad[]>(Array.isArray),
	clusters: z.custom<TCluster[]>(Array.isArray),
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
	 *  ("arrange"), or leaves the places and the camera where they are when the view holds them ("hold"). A live batch of types the
	 *  view hides changes nothing drawn ("unshown"). Every other change (a live batch, a cursor move, a reconnect's re-read) pushes with none of them, which keeps the streamed-data path. */
	private nextModelChange: "arrange" | "hold" | "unshown" | null = null;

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
	/** The view's data: its scope's snapshot, a record's neighbourhood, and the store's recent activity. A subclass
	 *  states its scope as a constant through its getter, which the initialiser reads. */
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

	/** The wait for the first part of the graph's read, over the scene, which is empty until that part is drawn. */
	protected waitTpl(): TemplateResult | typeof nothing {
		if (this.usesExternalData || this.readInParts !== undefined || !(this.snapshot.pending || this.snapshot.running)) return nothing;
		return html`<div class="graph-wait">${waitingTpl(html`Reading the records this graph shows…`, this.snapshot.signal)}</div>`;
	}

	/** The scene a host draws in, another each time the host is put on the page, since a scene ends as it leaves the page. The host gives it
	 *  everything it draws from: its model and its selection here, and what a host adds in `onGraphConnected`. */
	protected sceneTpl(): TemplateResult {
		return html`<div class="graph-area">${this.waitTpl()}${keyed(this.#connections, html`<shu-graph-scene></shu-graph-scene>`)}</div>`;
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

	override shownRecords(): TShownRecords {
		return this.scene?.shownRecords() ?? super.shownRecords();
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

	protected get filterEl(): ShuGraphFilter | null {
		return this.ownElement<ShuGraphFilter>("shu-graph-filter");
	}

	/** Draws the parts of a read in progress that the scope's snapshot holds, with what arrived beside them, and resolves once the scene has drawn them. */
	#drawSoFar(extra?: Partial<TClusteredGraphState>): Promise<void> {
		this.#hold(currentSnapshot(this.graphScope().snapshot), extra);
		this.readInParts = readSoFar(this.cgState.clusters, this.cgState.perTypeLimit);
		this.requestUpdate();
		this.#feedFilter();
		// A browser that gives the graph nothing to draw with doesn't draw a part, and its view still states every record read.
		return this.scene !== null && graphDrawing().draws ? this.scene.drawPart(this.buildSceneModel()) : Promise.resolve();
	}

	/** How many records the read in progress has read of how many, or undefined where the view shows the whole of what it read. */
	protected readInParts: TReadSoFar | undefined;

	/** Gives the filter the records its chips count. */
	#feedFilter(): void {
		this.filterEl?.setSource(this.knownClusters, this.cgState.quads, this.subjectType, this.takesWindow);
	}

	/** Feed the scene the current data slice and refresh the filter's chip source (the filter is host-owned). A slice the
	 *  filter narrowed is laid out again and framed, so the records left don't stand among the space of the ones hidden. */
	protected pushSceneModel(): void {
		this.#feedFilter();
		const scene = this.scene;
		if (scene === null) return;
		const model = this.buildSceneModel();
		const change = this.nextModelChange;
		this.nextModelChange = null;
		if (change === "arrange") scene.arrangeModel(model);
		else scene.setModel(model, change);
	}

	/** Runs each time the view has rendered on the page, before it reads its snapshot: its scene and filter exist by then, so the scene
	 *  outputs every host takes the same way are listened to here. A host adds its own after this. */
	protected onGraphConnected(): void {
		// A graph a host embeds is found by the host's page target, so a page holding it beside the main graph finds one of each.
		if (!this.usesExternalData) this.dataset.concern = this.rootConcern;
		this.#showSubject(this.marked);
		// Hovering a type chip previews its cluster: every other type dims while the pointer is on it.
		this.autoListen(this, SHU_EVENT.GRAPH_TYPE_PREVIEW, ((e: CustomEvent<{ type: string | null }>) => {
			const type = e.detail.type ?? null;
			this.scene?.setPreview(type === null ? null : { type });
		}) as EventListener);
		// A link the reader points at, in any pane, hovers its record here.
		this.autoTeardown(pointedRecord.subscribe((record) => this.scene?.pointRecord(record)));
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
	#subject = new SubjectController(this, () => this.showMarked());

	/** The record the graph marks: the page's active record, which a view that states a record of its own overrides. */
	protected get marked(): TRecord | null {
		return this.#subject.record;
	}

	/** Marks the record the graph marks, and reads its neighbourhood where the graph doesn't hold it. */
	protected showMarked(): void {
		const record = this.marked;
		if (this.#markedUnread !== undefined && this.#markedUnread.subject !== record?.id) this.#statesMarkedUnread(undefined);
		this.#showSubject(record);
		if (record && !this.usesExternalData) void this.fetchIfMissing(record.id, record.label);
	}

	#showSubject(record: TRecord | null): void {
		if (this.usesExternalData) return;
		this.filterEl?.setSelectedType(record?.label ?? null);
		this.onGraphSelection(record?.id ?? null, record?.label ?? null);
	}

	/** A selection (from any view): the scene highlights it; the base also fetches its neighborhood (below). */
	protected onGraphSelection(subject: string | null, _label: string | null): void {
		this.scene?.setSelectedSubject(subject);
	}

	/** Whether the view reads the records in the page's window of time. A view opened at a moment of actuality shows that moment instead. */
	protected get takesWindow(): boolean {
		return !this.hasAttribute(SHU_ATTR.SNAPSHOT_TIME);
	}

	/** The page's window of time as this view takes it, undefined where it reads the records of every time. */
	get #pageWindow(): TPageWindow | undefined {
		return this.takesWindow ? pageWindowStated() : undefined;
	}

	/** The window a read of the view made now selects records by. */
	protected get window(): TTimeWindow | undefined {
		return this.takesWindow ? pageWindow() : undefined;
	}

	/** The time-visible slice of the snapshot: every quad where the view was read in a window of time, whose read selected them, else the quads at/before the
	 * global time cursor (all of them without a cursor).
	 * The ONE time pathway every clustered graph view renders from, never `state.quads` directly, so scrubbing
	 * the shared timeline hides/restores the same objects in every view. */
	protected get visibleQuads(): TQuad[] {
		return this.#pageWindow === undefined ? this.timeline.shownBy(this.cgState.quads) : this.cgState.quads;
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
		this.autoListen(this, SHU_EVENT.GRAPH_FILTER_CHANGE, ((e: CustomEvent<TFilterReport>) => {
			this.#follow(e.detail);
			if (this.connecting) return;
			this.nextModelChange = this.holdsPlacesThroughFilter ? "hold" : "arrange";
			this.commitOverrides();
		}) as EventListener);
		this.autoListen(this, SHU_EVENT.GRAPH_CLUSTER_EXPAND, (() => {
			const filter = this.filterEl;
			if (!filter) throw new Error(`<${this.localName}> has no graph filter, so the sample limit can't be raised`);
			filter.raiseLimit();
		}) as EventListener);

		// One persistence source for the overrides + limit across every clustered view: the embedded <shu-graph-filter>,
		// read per the view's graph scope (graphScope) so a scoped host (a class browser, an embedded graph) never
		// shares the main graph's choices. hiddenGraphs is computed (defaults + overrides) as the data arrives. A view that returns to
		// the page holds its filter, whose choices it follows, since they are a scene's where the view disclosed one.
		this.#follow(this.filterEl?.report ?? ShuGraphFilter.getPersistedFilter(this.graphScope().persist));
		this.connecting = !this.usesExternalData;
	}

	/** Takes what the filter reports: the reader's explicit choices, from which the hidden types follow by each type's declared default. */
	#follow({ overrides, queries, hiddenPredicates, perTypeLimit }: TFilterReport): void {
		this.filterOverrides = overrides;
		this.filterQueries = queries;
		this.setGraphState({ hiddenPredicates, perTypeLimit });
	}

	protected override async onRendered(left: AbortSignal): Promise<void> {
		this.onGraphConnected();
		if (this.usesExternalData) return this.onGraphData(); // what the host gave before the scene existed
		await this.openScenes();
		this.connecting = false;
		this.#readsEveryType = true;
		await this.readShown();

		if (left.aborted || this.hasAttribute(SHU_ATTR.SNAPSHOT_TIME)) return; // snapshot mode: one fetch, without live updates

		this.autoTeardown(
			subscribeBatchedEvents({
				onBatch: (events) => {
					const quads = extractQuadsFromEvents(events);
					if (quads.length === 0) return;
					const behind = mergeIntoSnapshots(quads);
					// Repaint on EVERY batch. Instrumentation graphs (SeqPath, observation/*, variables, facts) are ordinary
					// toggleable graph elements, not a special case: they must stream in and render like any other type. The
					// render→RPC→observe→render loop this once guarded against is gone: the overview now paints client-side
					// (graphToSvg), so a repaint doesn't issue an RPC to re-observe. Frequent batches are coalesced by the paint debounce.
					this.#drawBatch(new Set(quads.map(({ namedGraph }) => namedGraph)));
					const restated = changesTaskStates(this.taskStatesRead, quads, hasCatalog() ? catalog().concerns.persisted : {});
					if (restated || behind.has(this.graphScope().snapshot)) this.snapshot.reread();
				},
				// What was written while the stream was down didn't arrive in a batch.
				onReconnect: () => this.snapshot.reread(),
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
		return effectiveHiddenTypes(known, this.overridesFor(known), typesOfGroups(catalog().groups));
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

	/** Commit the hidden set the current overrides state, and read the snapshot they ask for. */
	protected commitOverrides(): void {
		this.setGraphState({ hiddenGraphs: this.computeHiddenGraphs() });
		// An external host's graph is all there is: the view draws it again, and doesn't read from the store.
		if (this.usesExternalData) this.onGraphData();
		else void this.readShown();
	}

	/** Reads what the reader chose to be shown, and states the graph as changing until the read has ended. */
	protected async readShown(): Promise<void> {
		this.scene?.readUnderWay(true);
		await this.snapshot.refresh();
	}

	/** The types a read of the visible ones names, or undefined where none is known. */
	#visibleTypes(): string[] | undefined {
		const hidden = this.computeHiddenGraphs();
		const shown = [...this.allKnownGraphs()].filter((t) => !hidden.includes(t));
		// What a shown record generated, such as a task's commits, and the schedule it repeats by are read with it: a calendar reads their times,
		// whether or not their types are shown.
		const readWith = [LinkRelations.GENERATED.rel, LinkRelations.EVENT_SCHEDULE.rel];
		const visibleTypes = [...new Set([...shown, ...shown.flatMap((type) => catalog().type(type)?.typesAlong(readWith) ?? [])])];
		return visibleTypes.length > 0 ? visibleTypes : undefined;
	}

	/** The task states the site read with the last snapshot this view read, or undefined where the page's held graph returned it. */
	protected taskStatesRead: TTaskStatesRead | undefined;

	/** Whether the next read of the snapshot names no type, so it finds each type the store holds: the first read as the view is put on the page. */
	#readsEveryType = true;

	/** The page's window the snapshot was last read in. */
	#readIn: TPageWindow | undefined;

	/** The read of the scope's snapshot, with its task states, of the types and the sample the view shows as the read starts. A refused read keeps
	 *  the snapshot the view holds. */
	protected readonly snapshot = new LoadController<TReadSnapshot>(
		this,
		(signal) => {
			const pageWindow = this.#pageWindow;
			// Another window holds other types, and other counts of each, so its first read finds them all.
			if (JSON.stringify(pageWindow) !== JSON.stringify(this.#readIn)) this.#readsEveryType = true;
			this.#readIn = pageWindow;
			const types = this.#readsEveryType || !this.narrowsRefetchToVisible ? undefined : this.#visibleTypes();
			statesReads(signal, (persisted) => types ?? Object.keys(persisted));
			return readOutcome(() =>
				this.data.readSnapshot(
					this.cgState.perTypeLimit,
					types,
					{ queries: this.filterQueries, pageWindow },
					{
						signal,
						drawn: (states) => {
							this.taskStatesRead = joinedTaskStates(this.taskStatesRead, states);
							return this.#drawSoFar();
						},
					},
				),
			);
		},
		(read) => {
			const partly = this.readInParts !== undefined;
			this.readInParts = undefined;
			if (!read.ok) {
				if (partly) this.onGraphData(); // the parts that were read before it failed are placed
			} else {
				if (this.#readsEveryType) this.knownClusters = new Map();
				this.#readsEveryType = false;
				this.taskStatesRead = read.value.taskStates;
				// The snapshot keeps the records a reader revealed. A later selection of one reads its neighborhood again, which can have changed since.
				this.fetchedSubjects.clear();
				this.#draw(read.value);
			}
			this.scene?.readUnderWay(false);
		},
		() => this.takesWindow,
	);

	/** Whether a record the reader revealed is drawn without the edges that reach it, which the site offers no step to read. */
	#incomingUnserved = false;

	/** The wait for the view's first read of its records, the refusals of its reads, each with its remedy, and what the site doesn't serve, which a host draws where it states how its graph stands. */
	protected readStatesTpl(): TemplateResult {
		const read = this.usesExternalData ? nothing : loadRefusalTpl(this.snapshot);
		const unread =
			this.#markedUnread === undefined || this.#states(this.#markedUnread.subject)
				? nothing
				: refusalTpl(this.#markedUnread.refusal, { target: SHU_CONCERNS["graph-marked-unread"] });
		return html`${read}${unread}${this.#incomingUnserved ? html`<span data-concern=${SHU_CONCERNS["graph-unserved"]}>${INCOMING_UNSERVED_SAID}</span>` : nothing}`;
	}

	/** Draw `snap` with the edges its task states derive, with the `extra` fields a caller sets beside it. */
	#draw(snap: TGraphSnapshot, extra?: Partial<TClusteredGraphState>): void {
		this.#hold(snap, extra);
		this.onGraphData();
	}

	/** Holds `snap` as what the view shows, as `#draw` states it. */
	#hold(snap: TGraphSnapshot, extra?: Partial<TClusteredGraphState>): void {
		for (const c of snap.clusters) this.knownClusters.set(c.type, c);
		// hiddenGraphs is derived again on every live SSE batch, so a graph that FIRST appears mid-run (e.g. a new observation/*
		// type from a web interaction) is classified the moment it streams in, not left visible until the next refetch.
		// Safe to do every batch because an imperative renderer keys its repaint off the VISIBLE model, not this set: a
		// hidden-only change leaves the visible model untouched, so it never triggers a re-layout.
		// The snapshot's lists grow with the stream, and what the view shows changes when it draws them.
		const quads = [...withTestEdges(snap.quads, this.taskStatesRead)];
		this.setGraphState({ quads, clusters: snap.clusters.map((cluster) => ({ ...cluster })), site: snap.site, hiddenGraphs: this.hiddenForSnapshot(snap), ...extra });
	}

	/** Draw the scope's current snapshot, with the `extra` fields a caller sets beside it. */
	protected syncFromSnapshot(extra?: Partial<TClusteredGraphState>): void {
		if (this.readInParts !== undefined && this.nextModelChange !== "unshown") void this.#drawSoFar(extra);
		else this.#draw(currentSnapshot(this.graphScope().snapshot), extra);
	}

	/** Draws the scope's snapshot after a live batch of `types`. What the filter reported last is for the read it asked for, so the batch leaves it in place. */
	#drawBatch(types: ReadonlySet<string>): void {
		const reported = this.nextModelChange;
		const hidden = new Set(this.hiddenGraphsFor(types));
		this.nextModelChange = [...types].every((type) => hidden.has(type)) ? "unshown" : null;
		this.syncFromSnapshot();
		this.nextModelChange = reported;
	}

	// X-DECISION: the view reads the record it marks as its own reader, by the page's signed call, and states the site's refusal as it stands. The site refuses a
	// record its reader doesn't read as it refuses one it doesn't hold, so the view states the same of both and draws nothing of either. The step that
	// returned the address read no record, so its caller's authority reads nothing for the page. The view draws the refusal only while it holds no statement
	// of the record: a record another refers to is drawn as a reference with its own statement, and a record that arrives later is drawn as itself.
	/** The refusal of the read of the record the view marks, with the record's id, where the read was refused. */
	#markedUnread: { subject: string; refusal: TPageRefusal } | undefined;

	/** Whether a statement the view holds names the record `id` as its subject or as what it refers to. */
	#states(id: string): boolean {
		return this.cgState.quads.some(({ subject, object }) => subject === id || object === id);
	}

	#statesMarkedUnread(unread: { subject: string; refusal: TPageRefusal } | undefined): void {
		this.#markedUnread = unread;
		this.requestUpdate();
	}

	/** Reveal a selected subject's bounded neighborhood (both directions, pinned), once per view lifetime. */
	protected async fetchIfMissing(subject: string, label: string): Promise<void> {
		if (this.fetchedSubjects.has(subject)) return;
		if (!catalog().type(label)?.properties) return; // non-individual graphs (facts, observation/*, variables) don't have a neighborhood
		this.fetchedSubjects.add(subject);
		try {
			const { types, incoming } = await this.data.expand(label, subject);
			if (this.#incomingUnserved === incoming) {
				this.#incomingUnserved = !incoming;
				this.requestUpdate();
			}
			if (types.size === 0) return;
			// Expand every touched type so revealed nodes render instead of staying inside a collapsed cluster.
			const expanded = [...new Set([...this.cgState.expandedGraphs, ...types])];
			this.syncFromSnapshot({ expandedGraphs: expanded });
		} catch (err) {
			// Removed from the fetched set, so a later selection of the subject reads its neighborhood again.
			this.fetchedSubjects.delete(subject);
			if (this.marked?.id === subject) this.#statesMarkedUnread({ subject, refusal: refusalOf(err) });
			reportToRun(LOG_WARN, CLUSTERED_SOURCE, `the neighborhood of ${subject} could not be read: ${errorDetail(err)}`);
		}
	}
}
