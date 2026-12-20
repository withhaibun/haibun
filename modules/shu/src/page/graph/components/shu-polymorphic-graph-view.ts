import { pageConcern, SHU_CONCERNS, type TShuConcern } from "../../../domains/concern-targets.js";
import { SHOW_CONTROLS_FIELD } from "../../components/shu-element.js";
import { html, nothing, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuClusteredGraphView, clusteredGraphInitialState, clusteredGraphStateShape } from "./shu-clustered-graph-view.js";
import type { TLinkedData } from "@haibun/core/lib/domains/hypermedia.js";
import { accessScope, quadsAccess, type TAccessScope } from "../../derivations/access.js";
import { declaredSceneOf, getConcernCatalog, hasCatalog } from "../../controllers/catalog-controller.js";
import { getAvailableSteps } from "../../controllers/registry-controller.js";
import { LOGIC_VIEW, logicViewLabel, RPC_METHOD, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { SubjectController } from "../../controllers/subject-controller.js";
import { subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import type { TPresenterNodeClick } from "../../ports.js";
import { HASH_WRITE, hashParam, mergeHashParams, onHashChanged } from "../../controllers/hash-controller.js";
import { SCENE_PARAM } from "../../derivations/address.js";
import { applyScene, captureScene, listScenes, readScene, saveScene, sceneUnoffered } from "../controllers/scenes-controller.js";
import { sceneType, type TSceneState } from "../derivations/scenes.js";

/** The time a reader is looking at, held in a scene beside the views' own options. It is not an element's option but the shared time signal, so it is recorded under its own key. */
const TIME_CURSOR_KEY = "time-cursor";

/** A step's end whose products hold a witness: a refused claim's, its own and those of `not that` and `unknown whether` over it, or the frames
 *  of the records a derivation's proof wrote. */
const WitnessCarrierSchema = z.object({
	products: z.union([z.object({ witness: z.union([ClaimWitnessSchema, DisjointnessWitnessSchema]) }), z.object({ frames: GraphAxiomsSchema.shape.frames })]),
});
const carriesWitness = (event: TEvent): boolean => isStepEnd(event) && WitnessCarrierSchema.safeParse(event).success;
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { VIEW, VIEW_TYPES } from "../domains/views.js";
import type { TPolymorphicOptionChange } from "./shu-polymorphic-settings.js";
import { ViewAxiomsProductsSchema, type TGraphView, type TViewAxioms } from "../../../domains/graph-view.js";
import { ClaimWitnessSchema, DisjointnessWitnessSchema, DL_SYMBOL, GraphAxiomsSchema, type TFrame } from "@haibun/core/lib/records/domains/axioms.js";
import { isStepEnd } from "@haibun/core/lib/domains/protocol.js";
import type { TEvent } from "../../ports.js";
import { LoadController } from "../../controllers/load-controller.js";
import { callStep } from "../../controllers/read-controller.js";
import { reschedule } from "../controllers/reschedule-controller.js";
import { noteReadAgain, readAgain, readAgainFor, type TPageRefusal } from "../../domains/refusal.js";
import { taskStatesShown } from "../../derivations/task-states.js";
import { statedCountParts, statedDrawing, type TLatestStep } from "../derivations/summary.js";
import { graphDrawing } from "../controllers/drawing-controller.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { appAccessLevel, viewQuery } from "../../controllers/view-query-controller.js";
import { ClockController } from "../../controllers/clock-controller.js";
import { SOURCE_FORMATS } from "../domains/sources.js";
import type { TDrawn } from "../derivations/source-lines.js";
import { axiomOverlay, sameOverlay, type TAxiomOverlay, type TCarried, type TWitness } from "../derivations/axiom-overlay.js";
import { linkEndId, type FGNode, type TGraphEdgeChosen } from "../domains/graph-types.js";

/** Whether the node's chip label or the text its record states (its carried property values) holds `word`. */
const nodeHolds = (n: FGNode, word: string): boolean =>
	n.name.toLowerCase().includes(word) || Object.values(n.properties ?? {}).some((v) => typeof v === "string" && v.toLowerCase().includes(word));
import "./shu-graph-source.js";
import type { TGraphSourcePane } from "./shu-graph-source.js";
import "../../components/shu-refusal.js";
import type { TViewForces } from "./render-type.js";
import "./shu-polymorphic-settings.js";
import { viewHeadCss, viewActions, rotateControls, SETTINGS_GROUP_NAMES } from "./view-head.js";
import { iconToggle } from "../../components/styles.js";
import type { TSettingsGroup } from "../../../domains/elements.js";

import type { ShuGraphScene } from "./scene.js";
import type { GraphSceneConfig, GraphSceneModel, GraphSceneChangedDetail, RescheduleUpdate } from "../domains/scene-model.js";
import { GRAPH_SCENE_EVENT } from "../domains/graph-types.js";
import { PaneOpenSchema, addsToSelection, type TPaneOpen } from "../../derivations/pane-kinds.js";
import "./scene.js";
import { safeHTML, styleHtml } from "../../derivations/safe-html.js";
import "./shu-graph-filter.js";

// A cursor move re-styles (depth re-place, positions pinned), fast, so it paints promptly. NOT the streamed-data
// window (which would stack to ~1s); the base coalesces continuous scrubbing to this before it reaches onTimeCursorPaint.
const CURSOR_COALESCE_MS = 100;
/** A change of what the graph shows reads its axioms again once per this window, so a stream of batches or a scrub reads them
 *  once rather than once a batch. A reader's own choice reads them at once. */
const AXIOMS_COALESCE_MS = 500;
/** The name the coalesced read of the axioms is held under. */
const AXIOMS_READ = "axioms-read";
/** The format the DL view and the axioms pane read the graph's axioms in first. */
const [AXIOMS_FORMAT] = SOURCE_FORMATS;

// Composed statically and rendered through styleHtml: lit leaves bindings inside a <style> element uninterpolated,
// so the shared view-head rules cannot be interpolated in the template itself. The view is positioned, so the scene's canvas
// (absolute, inset 0) is bounded by it, since otherwise the nearest positioned ancestor is the column and the canvas covers the
// controls of the pane that holds the graph. What the graph states of itself, its counts and its latest step, is on a line of
// the head of its own under the icons, one line high whatever it states, so a change of it doesn't move a control under a
// press. The latest step is hidden where a SeqPath isn't visible.
const FISHEYE_CSS = `
	shu-polymorphic-graph-view { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; background: var(--shu-bg); }
	shu-polymorphic-graph-view shu-graph-filter { flex: 0 0 auto; }
	${viewHeadCss("shu-polymorphic-graph-view")}
	shu-polymorphic-graph-view .view-status { width: 100%; min-width: 0; display: flex; align-items: center; gap: var(--shu-space-2); min-height: calc(1lh + 2 * var(--shu-space-1)); white-space: nowrap; }
	shu-polymorphic-graph-view .view-status > * { overflow: hidden; text-overflow: ellipsis; }
	shu-polymorphic-graph-view #polymorphic-counts, shu-polymorphic-graph-view #polymorphic-no-adapter { flex: 1 1 0; min-width: 0; color: var(--shu-fg-muted); }
	shu-polymorphic-graph-view details#polymorphic-counts { position: relative; overflow: visible; }
	shu-polymorphic-graph-view details#polymorphic-counts > summary { overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
	shu-polymorphic-graph-view details#polymorphic-counts > .counts-rest {
		position: absolute; top: 100%; left: 0; z-index: 2; white-space: normal; background: var(--shu-bg); border: 1px solid var(--shu-border);
		border-radius: var(--shu-radius); padding: var(--shu-space-1) var(--shu-space-2);
	}
	shu-polymorphic-graph-view #polymorphic-step { flex: 0 0 auto; max-width: 100%; background: var(--shu-fg); color: var(--shu-bg); padding: var(--shu-space-1) var(--shu-space-3); border-radius: var(--shu-radius); font-weight: 600; }
`;
// U-DECISION: the latest-step chip keeps its whole text on the one status line and the counts give way to it, cut with an
// ellipsis and stated whole in their title, since a chip cut to "take a s…" doesn't name the step.

const PolymorphicStateSchema = z.object({
	...clusteredGraphStateShape,
	viewType: z.enum(VIEW_TYPES),
	flatten: z.boolean(),
	grouped: z.boolean(),
	groupBy: z.string(), // axis: "type" (@type), "role" (highest-priority actor), or an actor predicate (a rel)
	/** What places depth (z): the object's valid time (the catalog's validTimeField), its indexed time (generatedAtTime), or its number of connections. */
	zBasis: z.enum(["valid", "indexed", "connections"]),
	/** Label chips with each node's z factor (the date under a time basis, the connection count under connections) instead of its usual name/subject, to read the depth value straight off the graph. */
	labelAsZ: z.boolean(),
	/** Draw node text labels (false collapses chips and tokens to compact coloured markers). */
	nodeLabels: z.boolean(),
	/** Draw edge predicate labels along links. */
	edgeLabels: z.boolean(),
	/** Draw in the theme's foreground and background alone, so labels read in any layout. */
	monochrome: z.boolean(),
	/** Positions the user pinned by dragging, id → [x,y]. Persisted so a dragged layout survives a reload (a page-wide layout choice). */
	pins: z.record(z.string(), z.tuple([z.number(), z.number()])),
	/** Keep the active (selected) node centred and readable through selection changes and re-layouts. */
	follow: z.boolean(),
	/** Prune nodes without a visible edge. */
	prune: z.boolean(),
	/** Keep the places the layout holds and the camera the reader set when the filter changes, instead of laying the records the filter selects out again and framing them. */
	hold: z.boolean(),
	/** Hold the accessible reading of the graph open beside the scene. */
	readAsDocument: z.boolean(),
	/** The DL view: the graph's nodes and edges with the axioms that the ontology states of them. */
	dl: z.boolean(),
	/** Which settings group's row is open under the head, exclusive; null keeps the head to one row. Transient
	 *  disclosure: not persisted, a reload starts with the head alone. */
	openSettings: z.enum(SETTINGS_GROUP_NAMES).nullable(),
	showControls: z.boolean(),
});

/** The graph view before a reader chooses an option: the force view, ungrouped and unflattened, depth by valid time, without pins, with the head alone (CA4D7). */
const POLYMORPHIC_INITIAL_STATE: z.input<typeof PolymorphicStateSchema> = {
	...clusteredGraphInitialState,
	viewType: VIEW.force,
	flatten: false,
	grouped: false,
	groupBy: "type",
	zBasis: "valid",
	labelAsZ: false,
	nodeLabels: true,
	edgeLabels: true,
	monochrome: false,
	pins: {},
	follow: false,
	prune: false,
	hold: false,
	readAsDocument: false,
	dl: false,
	openSettings: null,
	showControls: false,
};

/**
 * shu-polymorphic-graph-view: the data-feeding host for the extracted <shu-graph-scene>. It owns the ONE data pathway
 * (fetch, live SSE merge, type filter, cluster/neighborhood expansion, selection, time cursor) inherited from
 * ShuClusteredGraphView, plus the persisted layout choices and the view head (the fixed view tabs + controls shared
 * with the class browser, and the embedded shu-graph-filter). It builds a GraphSceneModel from the base state and pushes it to the scene, forwards the persisted
 * config, relays the scene's neutral outputs to the app's SHU_EVENTs, and re-renders its control bar from the scene's
 * graph-scene-changed. The scene owns the WebGL scene, camera, render loop, focus, drag, enclosures, and axes.
 *
 * Light DOM (createRenderRoot returns this): the scene resolves its A-Frame camera through document.querySelector, and
 * the child scene chrome is positioned against this host; a shadow root would hide both.
 */
class ShuPolymorphicGraphView extends ShuClusteredGraphView<typeof PolymorphicStateSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** Layout choices persist across reloads (ShuElement.persistFields; singleton key). */
	static persistFields = [
		"viewType",
		"flatten",
		"grouped",
		"groupBy",
		"zBasis",
		"labelAsZ",
		"nodeLabels",
		"edgeLabels",
		"monochrome",
		"pins",
		"follow",
		"prune",
		"hold",
		"readAsDocument",
		"dl",
		"showControls",
	] as const;

	// Control-bar inputs the scene derives from its data/layout (via graph-scene-changed): the axes that vary with the
	// data. type + role are always offered, so they seed the pre-data render; suppressesGrouping is false in the force view.
	private groupByAxes: string[] = ["type", "role"];
	private forces: TViewForces = {};
	private offersGrouping = true;
	/** What the graph shows, as the scene last counted it, which the status line states. */
	private counts: GraphSceneChangedDetail["counts"] | null = null;
	/** What this browser gives the scene to draw with, read once as the view is made: where it hands no WebGL2 adapter, nothing of the
	 *  graph reaches the screen, and the status line states the lack rather than the counts of a drawing it was never given. */
	readonly #drawing = graphDrawing();
	/** The access of the records the graph shows, against their types' declared levels, which the status line states once for the graph. */
	#access: TAccessScope = accessScope([]);
	/** The latest step the graph shows, which the status line states, or the refusal of a sample that holds it without its label. */
	private latestStep: TLatestStep = { label: null };
	private sceneConfig!: GraphSceneConfig;
	/** The page's clock, which holds the coalesced read of the axioms and cancels it as the view leaves the page. */
	readonly #clock = new ClockController(this);
	/** The axioms of what the graph shows, which the DL view maps onto the scene and the ¶ control opens in a pane. */
	readonly #axioms = new LoadController<TViewAxioms>(this, async (signal) => {
		return await callStep(AXIOMS_FORMAT.step, { view: this.shownView() }, `the graph as ${AXIOMS_FORMAT.label}`, ViewAxiomsProductsSchema, signal);
	});
	/** The axioms the DL view maps onto the nodes and edges the scene draws; null outside the DL view. */
	#overlay: TAxiomOverlay | null = null;
	/** The witness the latest step end named, which the DL view marks in place. */
	#witness: TWitness | undefined = undefined;
	/** The saved scenes offered in the settings, fetched by this host (the settings element doesn't call an RPC of its own). */
	private sceneNames: string[] = [];
	/** The scene currently applied, or empty when options were changed away from it. */
	private activeScene = "";
	/** The options of this view the active scene states, which a change moves the view away from the scene. */
	private sceneOptions: ReadonlySet<string> = new Set();
	/** What went wrong with the last scene a reader asked to save or return to, shown beside the controls; null when the last one succeeded. */
	private sceneError: TPageRefusal | null = null;
	/** The refusal of the last reschedule a reader dragged, shown on the status line; null when the last one was written. */
	private rescheduleRefusal: TPageRefusal | null = null;

	constructor() {
		super(PolymorphicStateSchema, POLYMORPHIC_INITIAL_STATE);
		this.buildSceneConfig();
	}

	/** External-data mode (`data-external` attribute): the embedding host gives the quads (setQuads) and the selection
	 *  (selectNode); the view doesn't read from the store. */
	protected override get usesExternalData(): boolean {
		return this.hasAttribute("data-external");
	}

	/** The type the page's index states as its subject, which scopes the main graph to its records. A host's own graph states its
	 *  records itself, so it has no subject. */
	protected override get subjectType(): string | null {
		return this.usesExternalData ? null : viewQuery.signals.label.get();
	}

	/** The subject the graph's records were last scoped to, undefined before the first render. */
	#scopedTo: string | null | undefined = undefined;

	/** Reads the graph's records again where the index's subject changed: the hidden types follow the subject, and so does the read
	 *  that narrows to the visible types. The signal is read here, so a change of the index's type renders the view again. */
	protected override willUpdate(): void {
		const subject = this.subjectType;
		const before = this.#scopedTo;
		this.#scopedTo = subject;
		if (before !== undefined && before !== subject) this.commitOverrides(this.cgState.perTypeLimit);
		if (before !== subject && subject !== null) void this.#openDeclaredScene(subject);
	}

	/** Opens the records of the index's type in the scene the type declares, where the address names no scene: an address that names one
	 *  is the reader's choice. */
	async #openDeclaredScene(subject: string): Promise<void> {
		if (this.usesExternalData || hashParam(SCENE_PARAM) !== undefined) return;
		// The scene applies to the filter and the drawing, which exist once the view has rendered and the catalog is held.
		await Promise.all([getAvailableSteps(), this.updateComplete]);
		const declared = declaredSceneOf(subject);
		if (declared !== undefined && declared !== this.activeScene && this.subjectType === subject) await this.applySavedScene(declared);
	}

	/** What the reader is on: the main graph marks its node as the active one. An external host states its own selection
	 *  instead, and the machine's scopes reach here: when the scope a reader was on ends, the machine returns to the
	 *  record the page opened, and the graph marks that one again. */
	#subject = new SubjectController(this, (record) => {
		if (this.usesExternalData) return;
		this.selectNode(record?.id ?? null);
	});

	/** The scope that holds its settings and filter choices: its host's graph scope, apart from the main graph's, or the main
	 *  graph's own. */
	protected override get persistKey(): string {
		return this.graphScope().persist;
	}

	/** Draw a host's complete graph. A host without cluster records for its types gives its quads alone, and each type
	 *  is then drawn from its quads. */
	setQuads(quads: TQuad[], clusters?: TCluster[]): void {
		this.setExternalData(quads, clusters === undefined ? [] : clusters);
	}

	/** `hold` keeps the graph where it stands: a filter change lays nothing out again and frames nothing. */
	protected override get holdsPlacesThroughFilter(): boolean {
		return this.state.hold;
	}

	/** The node the host marks as active, held so a scene mounted later marks it too. */
	private hostSelection: string | null = null;
	/** The nodes the host lights, held so a scene mounted later lights them too. */
	private hostPreview: string[] | null = null;

	/** Mark the node its host is on as the active node: an external host's selection, as the page's is the main graph's. */
	selectNode(id: string | null): void {
		this.hostSelection = id;
		this.scene?.setSelectedSubject(id);
	}

	/** A search's words: match them against each drawn node's label and stated text, draw the node that links the found ones,
	 *  frame the camera on them, and report the count. */
	onSearch(words: readonly string[]): void {
		const matched = words.length === 0 ? [] : [...(this.scene?.drawnNodes() ?? [])].filter((n) => words.every((w) => nodeHolds(n, w))).map((n) => n.id);
		this.scene?.setSearch(words.length === 0 ? null : { words, ids: matched });
		this.filterEl?.setSearchCount(matched.length);
	}

	/** Light these nodes and dim the rest, as a type chip under the pointer lights its type. */
	previewNodes(ids: string[] | null): void {
		this.hostPreview = ids;
		this.scene?.setPreview(ids === null ? null : { subjects: new Set(ids) });
	}

	/** What a reader is looking at, as the scene states it. A copy keeps the whole graph in draw order,
	 *  which is what a person saves to a file. */
	summarizeForContext(): TLinkedData | null {
		return this.scene?.summarizeForContext() ?? null;
	}

	/** Fit ends following: the two state opposite framings (the whole graph vs the active node's context), and a fit
	 *  under an active follow would be undone at the next settle. A request for the whole graph is a request to stop following. */
	private fitGraph(): void {
		this.endFollow();
		this.scene?.fitGraph();
	}

	/** A head-on aim ends following too: `xy` faces the layout plane, `z` faces the depth axis. */
	private rotateTo(aim: "xy" | "z"): void {
		this.endFollow();
		this.scene?.rotateTo(aim);
	}

	/** A request for a framing IS a request for the camera to stop chasing: every deliberate re-frame a reader can take
	 *  ends following, so the rule is stated once rather than at whichever button happened to be built first. */
	private endFollow(): void {
		if (this.state.follow) this.setOption({ follow: false });
	}

	/** Scrub the shared time cursor (the same global signal the timeline drives): nodes recorded after `ms` are hidden;
	 * null means live/now (all shown). */
	private setTimeCursor(ms: number | null): void {
		this.timeline.movePage(ms);
	}

	/**
	 * This view as a scene records it: the layout options and the filter's own, each read through the element that owns
	 * them, plus the time the reader is viewing. The cursor is not a persisted option (it is the shared time signal),
	 * so it is read from the signal and restored through the same interface a scrub uses.
	 */
	captureScene(): TSceneState {
		const state = captureScene([this, ...(this.filterEl ? [this.filterEl] : [])]);
		state[TIME_CURSOR_KEY] = { timeCursor: this.timeline.cursor };
		return state;
	}

	/** Return this view to a saved scene: every option through its own element's ordinary setState, then the time cursor. */
	applyScene(state: TSceneState): void {
		const { [TIME_CURSOR_KEY]: cursor, ...views } = state;
		applyScene([this, ...(this.filterEl ? [this.filterEl] : [])], views);
		this.scene?.setUserPins(this.state.pins);
		this.configureScene();
		if (cursor) this.setTimeCursor(typeof cursor.timeCursor === "number" ? cursor.timeCursor : null);
		this.readAxioms();
		this.pushSceneModel();
		// A scene records what the graph shows, not where the camera stood: what it shows is about to be laid out afresh,
		// so the view frames it. The fit is deferred until that layout has come to rest.
		this.scene?.fitGraph();
	}

	/** The settings report the reader's intent; the host does the saving and the returning, as it does for every option. */
	private onSaveScene = (name: string): void => void this.saveSceneAs(name);
	private onApplyScene = (name: string): void => void this.applySavedScene(name);

	/** Save this view under a name, through the same step RPC that carries every write, then re-offer the saved scenes.
	 *  A write that does not land is shown beside the control that requested it: a save that quietly didn't write looks
	 *  exactly like a save that worked until the reader comes back for the scene. */
	private async saveSceneAs(name: string): Promise<void> {
		const written = await saveScene(name, this.captureScene(), "polymorphic: save this view as a scene");
		this.sceneError = written.ok === false ? { error: `could not save "${name}": ${written.refusal.error}` } : null;
		if (written.ok !== false) {
			this.activeScene = name;
			this.sceneOptions = new Set(Object.keys(this.captureSceneState()));
			this.setAttribute(SHU_ATTR.SCENE, name);
			if (!this.usesExternalData) mergeHashParams({ [SCENE_PARAM]: name }, HASH_WRITE.replacement);
			await this.loadScenes();
		}
		this.requestUpdate();
	}

	/** The scene the address names, which the view returns to unless it shows that scene or is returning to it. */
	#followSceneParam(): void {
		const requested = hashParam(SCENE_PARAM);
		if (requested === undefined || requested === this.activeScene || requested === this.#returningTo) return;
		this.#returningTo = requested;
		void this.applySavedScene(requested).finally(() => {
			this.#returningTo = undefined;
		});
	}
	#returningTo: string | undefined;

	/** Return this view to the scene saved under a name. The view states which scene it shows once the return has landed, and
	 *  doesn't state one while the return is under way, so a reader (or a step) reads that the return landed. */
	private async applySavedScene(name: string): Promise<void> {
		if (!name) return;
		this.activeScene = "";
		this.removeAttribute(SHU_ATTR.SCENE);
		const scene = await readScene(name, "polymorphic: return to a saved scene");
		if (!scene) {
			this.sceneError = sceneUnoffered(name);
			this.requestUpdate();
			return;
		}
		this.sceneError = null;
		this.applyScene(scene.state);
		this.activeScene = name;
		this.sceneOptions = new Set(Object.keys(scene.state[this.localName] ?? {}));
		this.setAttribute(SHU_ATTR.SCENE, name);
		if (!this.usesExternalData) mergeHashParams({ [SCENE_PARAM]: name }, HASH_WRITE.replacement);
	}

	/** The saved scenes a reader can return to, fetched by the host and handed down to the settings; a control never reaches the RPC. */
	private async loadScenes(): Promise<void> {
		if (this.usesExternalData) return; // fed by its caller: this view doesn't have an RPC of its own
		this.sceneNames = (await listScenes("polymorphic: offer the saved scenes")).map((scene) => scene.id);
		this.requestUpdate();
	}

	/** The graph's counts on its status line: what it omits, or its nodes where it omits nothing, and the rest of its counts in a disclosure
	 *  the reader opens, so the line stays one line high and leads with what a reader weighs a drawing by. */
	#countsTpl(drawing: string): TemplateResult {
		const counts = this.counts;
		if (counts === null) return html`<span id="polymorphic-counts" data-concern=${SHU_CONCERNS["polymorphic-counts"]}></span>`;
		const { lead, rest } = statedCountParts(counts, this.state.prune, this.#access);
		return html`<details id="polymorphic-counts" data-concern=${SHU_CONCERNS["polymorphic-counts"]} title=${drawing}
			><summary>${lead}</summary><span class="counts-rest">${rest.join(" · ")}</span></details
		>`;
	}

	override render(): TemplateResult {
		const open = this.state.openSettings;
		const drawing = statedDrawing(this.#drawing, this.counts, this.state.prune, this.#access);
		return html`
			${safeHTML(styleHtml(FISHEYE_CSS))}
			<div class="view-root">
			<div class="view-head">
				<div class="view-controls">
					${viewActions({
						fitConcern: pageConcern("polymorphic-fit"),
						onFit: () => this.fitGraph(),
						toggles: [
							{
								concern: pageConcern("polymorphic-follow"),
								glyph: "◎",
								label: "follow",
								title: "keep the active node centred and readable",
								on: this.state.follow,
								onToggle: (on) => this.setOption({ follow: on }),
							},
							{
								concern: pageConcern("polymorphic-prune"),
								glyph: "⊘",
								label: "prune",
								title: "prune nodes without an edge",
								on: this.state.prune,
								onToggle: (on) => this.setOption({ prune: on }),
							},
							{
								concern: pageConcern("polymorphic-hold"),
								glyph: "≡",
								label: "hold",
								title: "keep each record's place and the camera when the filter changes",
								on: this.state.hold,
								onToggle: (on) => this.setOption({ hold: on }),
							},
							{
								concern: pageConcern("polymorphic-read"),
								glyph: "🧭",
								title: "guide: every node and what it links to, as a list to read and navigate by",
								on: this.state.readAsDocument,
								onToggle: (on) => this.setOption({ readAsDocument: on }),
							},
							// A host's own graph doesn't have axioms the store states: only the main graph reads them.
							...(this.usesExternalData
								? []
								: [
										{
											concern: pageConcern("polymorphic-dl"),
											glyph: DL_SYMBOL.subsumedBy,
											title: `${LOGIC_VIEW.name} in the graph: each node and edge with the axioms the ontology has about it, entailed types marked ${DL_SYMBOL.entails}`,
											on: this.state.dl,
											onToggle: (on: boolean) => this.setOption({ dl: on }),
										},
									]),
						],
						settings: { openGroup: open, concernFor: (group) => pageConcern("polymorphic-settings", group), onGroup: (group) => this.openGroup(group) },
					})}
				</div>
				${
					// U-DECISION: the ¶ control is the shared icon button, named by its operation, so its accessible name isn't its glyph.
					this.usesExternalData
						? ""
						: iconToggle({
								concern: pageConcern("polymorphic-axioms"),
								glyph: "¶",
								title: `${LOGIC_VIEW.explain} the graph: the axioms of what it shows, in a pane of their own, in the ${LOGIC_VIEW.name}`,
								press: (e) => void this.openAxioms(undefined, addsToSelection(e)),
							})
				}
				<div class="view-status">
					${this.#axioms.render<TemplateResult | string>({ pending: () => "", running: () => "", completed: () => "", failed: (refusal) => html`<shu-refusal .refusal=${refusal}></shu-refusal>` })}
					${this.refusalShown(this.snapshotRefusal)}
					${this.refusalShown(taskStatesShown(this.taskStatesRead).refusal)}
					${this.refusalShown(this.rescheduleRefusal === null ? undefined : this.rescheduleRefusal)}
					${this.#drawing.draws ? this.#countsTpl(drawing) : html`<span id="polymorphic-no-adapter" data-concern=${SHU_CONCERNS["polymorphic-no-adapter"]}>${drawing}</span>`}
					${"refused" in this.latestStep ? this.refusalShown({ error: causeSaid(this.latestStep.refused), remedy: readAgain({ method: RPC_METHOD.CLUSTERED_QUADS as TStepMethod, params: { perTypeLimit: this.cgState.perTypeLimit } }, () => void this.refetchSnapshot({ perTypeLimit: this.cgState.perTypeLimit })) }) : nothing}
					<span id="polymorphic-step" data-concern=${SHU_CONCERNS["polymorphic-latest-step"]} ?hidden=${!("label" in this.latestStep && this.latestStep.label)}>${"label" in this.latestStep ? this.latestStep.label : ""}</span>
				</div>
			</div>
			${this.renderSettingsRow(open)}
			<shu-graph-filter ?data-show-controls=${this.state.openSettings === "filters" || this.showControls}></shu-graph-filter>
			<div class="graph-area"><shu-graph-scene></shu-graph-scene></div>
			</div>
		`;
	}

	/** The open group's controls, on their own row under the head. Rendered only while open: what a reader can reach
	 *  and what a step can drive are the same thing. The filters group shows the filter element instead (see updated:
	 *  the filter stays mounted so its live chip feed and persistence run whether or not it is on screen). */
	private renderSettingsRow(open: TSettingsGroup | null): TemplateResult {
		if (!open || open === "filters") return html``;
		// The layout group opens with the two head-on aims, which are actions rather than options, so the host renders
		// them; the options beside them are the settings element's own.
		return html`<div class="settings-row">
			${open === "layout" ? rotateControls({ xyConcern: pageConcern("polymorphic-rotate-xy"), zConcern: pageConcern("polymorphic-rotate-z"), onRotate: (aim) => this.rotateTo(aim) }) : ""}
			<shu-polymorphic-settings
				.group=${open}
				.options=${this.sceneConfig}
				.choices=${VIEW_TYPES}
				.groupByAxes=${this.groupByAxes}
				.forces=${this.forces}
				.offersGrouping=${this.offersGrouping}
				.scenes=${this.sceneNames}
				.activeScene=${this.activeScene}
				.sceneError=${this.sceneError}
				.onChange=${this.onSettingsChange}
				.onSaveScene=${this.onSaveScene}
				.onApplyScene=${this.onApplyScene}
			></shu-polymorphic-settings>
		</div>`;
	}

	/** Open a settings group's row (closing any other: the groups are exclusive), or close the open one. */
	private openGroup(group: TSettingsGroup | null): void {
		this.setState({ openSettings: group });
		// The scenes on offer are read when a reader OPENS the group, which is when they look at them. Reading them once
		// at load offered whatever existed then, so a scene saved since (by a step, another column, another session) was
		// missing until the page was reloaded.
		if (group === "scenes") void this.loadScenes();
	}

	/** The ∇ group shows the filter: the element stays mounted (its live chip feed and persistence run regardless) and
	 *  gates its own visibility on `data-show-controls`, so opening the group is setting that one attribute. */
	protected updated(): void {
		const f = this.filterEl;
		if (!f) return;
		if (this.state.openSettings === "filters" || this.showControls) f.setAttribute("data-show-controls", "");
		else f.removeAttribute("data-show-controls");
	}

	/** The view's own root: every feature that drives the graph waits for it. */
	protected override get rootConcern(): TShuConcern {
		return SHU_CONCERNS["polymorphic-graph-view-root"];
	}

	protected override async onGraphConnected(): Promise<void> {
		await super.onGraphConnected();
		// The scene outputs this view takes beyond the ones every host does.
		this.autoListen(this, GRAPH_SCENE_EVENT.RESCHEDULE_REQUEST, ((e: CustomEvent<{ updates: RescheduleUpdate[] }>) => {
			void this.applyReschedule(e.detail.updates);
		}) as EventListener);
		this.autoListen(this, GRAPH_SCENE_EVENT.SCENE_CHANGED, ((e: CustomEvent<GraphSceneChangedDetail>) => this.onSceneChanged(e.detail)) as EventListener);
		this.autoListen(this, SHU_EVENT.GRAPH_SEARCH, ((e: CustomEvent<{ words: readonly string[] }>) => this.onSearch(e.detail.words)) as EventListener);
		// A view that needs its actors reveals them through the filter, so the chips report what the graph shows and the
		// reader can put them away again.
		this.autoListen(this, GRAPH_SCENE_EVENT.SCOPE_REVEALED, ((e: CustomEvent<{ types: string[] }>) => this.filterEl?.setTypeVisibility(e.detail.types, true)) as EventListener);
		// Seed the persisted drag-pins BEFORE setConfig: setConfig emits a scene-changed carrying the scene's current
		// pins, so if userPins were still empty that empty set would round-trip through onSceneChanged and clobber the
		// just-restored state.pins (and persist the clobber). Seeding first makes that emit carry the restored pins.
		this.scene?.setUserPins(this.state.pins);
		// Seed the persisted layout choices; the base's first refetch (below onGraphConnected) then pushes the initial model.
		this.configureScene();
		// An edge opens its relation declaration, and in the DL view the frame that states its axioms.
		this.autoListen(this, GRAPH_SCENE_EVENT.EDGE_CHOSEN, ((e: CustomEvent<TGraphEdgeChosen>) =>
			this.openFrameOf(this.#overlay?.edges.get(e.detail.key), false, e.detail)) as EventListener);
		// A claim a step refuses names its witness in its products, and in the products of `not that` and `unknown whether` over it; a
		// derivation names the frames of its proof's records.
		if (!this.usesExternalData) this.autoTeardown(subscribeBatchedEvents({ onBatch: (events) => this.noteWitness(events), filter: carriesWitness }));
		// A proof the axioms pane read from a step's why is a witness as a derivation's step end is.
		if (!this.usesExternalData) this.autoListen(document, SHU_EVENT.PROOF_READ, ((e: CustomEvent<TFrame[]>) => this.markWitness({ proof: e.detail })) as EventListener);
		if (this.usesExternalData) {
			this.scene?.setSelectedSubject(this.hostSelection);
			this.previewNodes(this.hostPreview);
			// A node a reader opens is its host's to open: the host holds what its nodes name, where the main graph's are
			// records. Reported as the node's id, in place of the record the scene would open.
			this.autoListen(this, SHU_EVENT.PANE_OPEN, ((e: CustomEvent<TPaneOpen>) => {
				const { pane } = e.detail;
				if (pane.paneType !== "entity") return;
				e.stopPropagation();
				const detail: TPresenterNodeClick = { nodeId: pane.id };
				this.dispatchEvent(new CustomEvent(SHU_EVENT.GRAPH_NODE_CLICK, { detail, bubbles: true, composed: true }));
			}) as EventListener);
		}
		if (!this.usesExternalData) {
			const requestedScene = hashParam(SCENE_PARAM);
			if (requestedScene !== undefined) await this.applySavedScene(requestedScene);
			// A link to a record's layout names its scene in the address, so the graph returns to the scene a later address names too.
			this.autoTeardown(onHashChanged(() => this.#followSceneParam()));
			void this.loadScenes();
		}
	}

	/** Re-render the control bar from the scene's derived inputs (the group-by axes, whether grouping is suppressed, and the
	 *  counts / latest step). Called at each scene repaint end and on a config change. */
	private onSceneChanged(d: GraphSceneChangedDetail): void {
		// The scene rebuilds this array on every emit; keep the identity when the axes are the same, or the settings element
		// dirty-checks a new array each repaint and re-renders its controls without a change.
		if (d.groupByAxes.join("\0") !== this.groupByAxes.join("\0")) this.groupByAxes = d.groupByAxes;
		this.forces = d.forces;
		this.offersGrouping = d.offersGrouping;
		this.counts = d.counts;
		// U-DECISION: the graph states its records' access once, on the status line above both of its media, the canvas and the
		// guide, as the index states it above its records; a record's own level stays in its pane's Details.
		const hidden = new Set(this.cgState.hiddenGraphs);
		this.#access = accessScope(
			quadsAccess(
				this.visibleQuads.filter((q) => !hidden.has(q.namedGraph)),
				(label) => (hasCatalog() ? getConcernCatalog().persisted[label] : undefined),
			),
		);
		this.latestStep = d.latestStep;
		// Persist the user's drag-pins (a page-wide layout choice) whenever they change: a dragged layout then survives a reload.
		if (JSON.stringify(d.pins) !== JSON.stringify(this.state.pins)) this.setState({ pins: d.pins });
		// What the scene draws changed: the DL view maps the axioms it holds onto it.
		this.mapAxioms();
		this.requestUpdate();
	}

	/** Assemble the scene's data slice from the base state (the time-filtered visibleQuads is the base's one time pathway). */
	protected override buildSceneModel(): GraphSceneModel {
		return {
			quads: this.cgState.quads,
			visibleQuads: this.visibleQuads,
			clusters: this.cgState.clusters,
			knownClusters: this.knownClusters,
			hiddenGraphs: this.cgState.hiddenGraphs,
			hiddenPredicates: this.cgState.hiddenPredicates,
			site: this.cgState.site,
			perTypeLimit: this.cgState.perTypeLimit,
			timeCursor: this.timeline.cursor,
			taskStates: taskStatesShown(this.taskStatesRead).statesOf,
			references: taskStatesShown(this.taskStatesRead).unresolved,
		};
	}

	/**
	 * The layout choices as the scene takes them, rebuilt ONLY when one of them changes. The settings element holds this
	 * same object and dirty-checks it by identity, so a fresh literal per render would re-render every control on every
	 * scene repaint, ten times a second under a time-cursor scrub, re-committing selects the reader may have open.
	 */
	private buildSceneConfig(): GraphSceneConfig {
		const s = this.state;
		this.sceneConfig = {
			viewType: s.viewType,
			flatten: s.flatten,
			grouped: s.grouped,
			groupBy: s.groupBy,
			zBasis: s.zBasis,
			labelAsZ: s.labelAsZ,
			nodeLabels: s.nodeLabels,
			edgeLabels: s.edgeLabels,
			monochrome: s.monochrome,
			follow: s.follow,
			prune: s.prune,
			readAsDocument: s.readAsDocument,
		};
		return this.sceneConfig;
	}

	/** Passes the layout choices to the scene. */
	private configureScene(): void {
		this.scene?.setConfig(this.buildSceneConfig());
	}

	protected override onGraphData(): void {
		this.pushSceneModel();
		this.offerNewScenes();
		this.scheduleAxiomsRead();
	}

	/** A cursor move changes the axioms of what the graph shows, as a change of the data does. */
	protected override onTimeCursorPaint(): void {
		super.onTimeCursorPaint();
		this.scheduleAxiomsRead();
	}

	/** Whether the main graph shows its DL view, which reads its axioms. */
	private get readsAxioms(): boolean {
		return !this.usesExternalData && this.state.dl;
	}

	/** What the scene draws, by its ids. */
	private drawnBy(scene: ShuGraphScene): TDrawn {
		return { nodes: [...scene.nodeMap.keys()], edges: scene.links.map((l) => ({ from: linkEndId(l.source), predicate: l.predicate, to: linkEndId(l.target) })) };
	}

	/** What this graph view shows, as its source's read takes it: the records of each type it reads, the reader's filter
	 *  choices, its prune, and its time cursor where it isn't at the live edge. */
	private shownView(): TGraphView {
		const cursor = this.timeline.cursor;
		return {
			perTypeLimit: this.cgState.perTypeLimit,
			accessLevel: appAccessLevel(),
			overrides: this.shownTypes,
			hiddenPredicates: this.cgState.hiddenPredicates,
			prune: this.state.prune,
			...(cursor === null ? {} : { timeCursor: cursor }),
		};
	}

	/** Reads the axioms again where the DL view shows them, keeping what it shows until the read completes, and maps the new
	 *  read onto the nodes and edges the scene draws. */
	private readAxioms(): void {
		if (this.readsAxioms) void this.#axioms.refresh().then(() => this.mapAxioms());
	}

	/** Reads the axioms again once per window, for a change of what the graph shows that a stream or a scrub repeats. A change during
	 *  a read under way is followed by one read, since a read that each batch stopped would never end while actuality writes. */
	private scheduleAxiomsRead(): void {
		if (!this.readsAxioms) return;
		this.#clock.coalesce(AXIOMS_READ, AXIOMS_COALESCE_MS, () => {
			if (this.readsAxioms) void this.#axioms.reread().then(() => this.mapAxioms());
		});
	}

	/** Maps the axioms read onto the nodes and edges the scene draws, in the DL view; outside it, the scene draws them without. The
	 *  scene redraws only where the mapping changed, so a redraw's own report of what it draws doesn't redraw it again. */
	private mapAxioms(): void {
		const [axioms, scene] = [this.#axioms.page, this.scene];
		const overlay = this.readsAxioms && axioms !== undefined && scene !== null ? axiomOverlay(this.drawnBy(scene), axioms, this.#witness) : null;
		if (sameOverlay(overlay, this.#overlay)) return;
		this.#overlay = overlay;
		scene?.setAxioms(overlay);
		// A refused claim's witness lights in place: its records and its class, with the rest dimmed, as a preview lights its nodes.
		if (overlay !== null && overlay.witnessed.size > 0) scene?.setPreview({ subjects: overlay.witnessed });
	}

	/** Holds the witness the latest step end named, which the DL view marks in place. */
	private noteWitness(events: TEvent[]): void {
		const carrier = WitnessCarrierSchema.safeParse(events.at(-1));
		if (!carrier.success) return;
		const { products } = carrier.data;
		if (!("witness" in products)) this.markWitness({ proof: products.frames });
		else this.markWitness("disjoint" in products.witness ? { disjointness: products.witness } : { claim: products.witness });
	}

	/** Holds a witness, which the DL view marks in place. */
	private markWitness(witness: TWitness): void {
		this.#witness = witness;
		this.mapAxioms();
	}

	/** Opens the axioms of what the graph shows in a pane of their own, at the frame `line` names, read afresh. This bundle's panes
	 *  aren't the page's, so the request is an event, as the scene's is. */
	private async openAxioms(line: string | undefined, addToSelection: boolean, selection?: TGraphEdgeChosen): Promise<void> {
		await this.#axioms.refresh();
		const axioms = this.#axioms.page;
		if (axioms === undefined) return;
		const data: TGraphSourcePane = { ...axioms, ...(line === undefined ? {} : { line }), ...(selection === undefined ? {} : { selection }) };
		const detail: TPaneOpen = PaneOpenSchema.parse({
			pane: { paneType: "component", tag: SHU_TAG.GRAPH_SOURCE, label: logicViewLabel(`the graph (${AXIOMS_FORMAT.label})`), data },
			addToSelection,
		});
		this.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_OPEN, { detail, bubbles: true, composed: true }));
	}

	/** Opens the frame that states what a reader chose in the DL view, as the axioms pane shows it. */
	private openFrameOf(carried: TCarried | undefined, addToSelection: boolean, selection: TGraphEdgeChosen): void {
		void this.openAxioms(carried?.frame, addToSelection, selection);
	}

	/**
	 * A scene saved anywhere (this view, another column, a step, another session) arrives here as live data, so the
	 * offer is refreshed the moment one appears rather than only when the settings are next opened. The names come from
	 * the live quads; the scene itself is still read through the step RPC, since an observation truncates long values.
	 */
	private offerNewScenes(): void {
		const live = this.cgState.quads.filter((q) => q.namedGraph === sceneType()).map((q) => q.subject);
		if (live.some((name) => !this.sceneNames.includes(name))) void this.loadScenes();
	}

	/** A cursor move re-styles quickly (depth re-place; positions pinned): paint promptly through the scene's cursor path,
	 *  not the streamed-data window. The fresh time-filtered slice goes down first, then the prompt re-style fires. */
	protected override get timeSyncCoalesceMs(): number {
		return CURSOR_COALESCE_MS;
	}

	/** The refusal `refusal`, or nothing where there isn't one. */
	private refusalShown(refusal: TPageRefusal | undefined): TemplateResult | typeof nothing {
		if (refusal === undefined) return nothing;
		const noted = readAgainFor(refusal) === undefined ? noteReadAgain(refusal, () => void this.refetchSnapshot({ perTypeLimit: this.cgState.perTypeLimit })) : refusal;
		return html`<shu-refusal .refusal=${noted}></shu-refusal>`;
	}

	/** Writes each record a gantt-bar drag reschedules, through the call the record states under `edit`, then reads the graph
	 *  again and repaints. A record that doesn't state the call, or a refused write, ends the reschedule and the status line shows
	 *  its refusal, so a bar that moved without a write doesn't pass as written. */
	// U-DECISION: a reschedule resolves its write through the dragged record's declared `edit` link, which the record's read states
	// where the reader holds the write, rather than naming an application's step. A record without the link is refused by name.
	private async applyReschedule(updates: RescheduleUpdate[]): Promise<void> {
		const written = await reschedule(updates);
		this.rescheduleRefusal = written.ok ? null : written.refusal;
		await this.refetchSnapshot({ perTypeLimit: this.cgState.perTypeLimit });
		this.scene?.flushRepaint();
		this.requestUpdate();
	}

	/** ONE path for every layout/view option: the settings element's changes and the head toggles alike: the host holds
	 *  the (persisted) state and pushes the whole config to the scene. */
	private setOption(change: Partial<z.infer<typeof PolymorphicStateSchema>>): void {
		const readBefore = this.readsAxioms;
		// A reader who changes an option the scene of its last return states moves the view away from the scene; an option the scene doesn't
		// state, such as showing the reading beside a built-in scene, keeps the view at the scene, until a return sets the option to its initial value.
		if (Object.keys(change).some((option) => this.sceneOptions.has(option))) this.leaveScene();
		this.setState(change);
		this.configureScene();
		// The DL view reads its axioms at once as it starts, and again where prune changes what they state; leaving it draws the
		// scene without them.
		const readsNow = this.readsAxioms;
		if (readsNow && (!readBefore || "prune" in change)) this.readAxioms();
		if (readBefore && !readsNow) this.mapAxioms();
	}

	/** Moves the view away from the scene of its last return: it no longer states one, here or in the page's address. */
	private leaveScene(): void {
		this.activeScene = "";
		this.sceneOptions = new Set();
		this.removeAttribute(SHU_ATTR.SCENE);
		if (!this.usesExternalData && hashParam(SCENE_PARAM) !== undefined) mergeHashParams({ [SCENE_PARAM]: undefined }, HASH_WRITE.replacement);
	}

	/** The settings element reports which option the reader touched. */
	private onSettingsChange = (change: TPolymorphicOptionChange): void => {
		this.setOption(change as Partial<z.infer<typeof PolymorphicStateSchema>>);
	};
}

defineElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, ShuPolymorphicGraphView);
