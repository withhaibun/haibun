import { AccessLevelSchema, moreRestricted } from "@haibun/core/lib/domains/resources.js";
import { pageConcern, SHU_CONCERNS, type TShuConcern } from "../../../domains/concern-targets.js";
import { SHOW_CONTROLS_FIELD } from "../../components/shu-element.js";
import { html, nothing, type TemplateResult } from "lit";
import * as z from "zod";
import { initialLayoutChoice, layoutChoiceOf, LAYOUT_CHOICE_SHAPE, LAYOUT_OPTION_KEYS, type TLayoutOptionKey } from "../domains/layout-options.js";
import { ShuClusteredGraphView, clusteredGraphInitialState, clusteredGraphStateShape } from "./shu-clustered-graph-view.js";
import { RECORD_REL, type TLinkedData } from "@haibun/core/lib/domains/hypermedia.js";
import { accessScope, quadsAccess, type TAccessScope } from "../../derivations/access.js";
import { levelsOf } from "../../client-cache/derivations/quads.js";
import { catalog, hasCatalog } from "../../controllers/catalog-controller.js";
import { getAvailableSteps } from "../../controllers/registry-controller.js";
import { LOGIC_VIEW, logicViewLabel, RPC_METHOD, SETTINGS_GROUP, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { SubjectController } from "../../controllers/subject-controller.js";
import { subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import type { TPresenterNodeClick } from "../../ports.js";
import { HISTORY, navigate, route, routeCell } from "../../controllers/route-controller.js";
import { ACTIVE_PARAM, GRAPH_FOLLOW, GRAPH_PARAM, ROUTE_PARAMS, SCENE_PARAM, type TRoutePatch, type TRouteState } from "../../domains/route.js";
import { patched, routeHash } from "../../derivations/address.js";
import { graphRoute, graphShownBy, NO_GRAPH_HINT, type TGraphShown } from "../../derivations/graph-shown.js";
import type { TRecord } from "../../domains/current-subject.js";
import { activeEntry } from "../../derivations/current-subject.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { FILTER_QUERIES, type TFilterReport } from "./shu-graph-filter.js";
import { applyScene, captureScene, checkedScene, readScene, savedScenes, sceneSave, shownState, type TSceneView } from "../controllers/scenes-controller.js";
import { sceneType, type TScene, type TSceneState } from "../derivations/scenes.js";

/** The time a reader is looking at, held in a scene beside the views' own options. It is not an element's option but the shared time signal, so it is recorded under its own key. */
const TIME_CURSOR_KEY = "time-cursor";

/** The hash of a route that states nothing of the graph beside its scene. */
const NOTHING_HINTED = routeHash({});
/** Returns what `route` states of the graph beside its scene, as a hash. */
const hintHash = (route: TRouteState): string => routeHash(graphRoute({ ...graphShownBy(route), scene: undefined }));

/** A step's end whose products hold a witness: a refused claim's, its own and those of `not that` and `unknown whether` over it, or the frames
 *  of the records a derivation's proof wrote. */
const WitnessCarrierSchema = z.object({
	products: z.union([z.object({ witness: z.union([ClaimWitnessSchema, DisjointnessWitnessSchema]) }), z.object({ frames: GraphAxiomsSchema.shape.frames })]),
});
const carriesWitness = (event: TEvent): boolean => isStepEnd(event) && WitnessCarrierSchema.safeParse(event).success;
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { VIEW, VIEW_TYPES } from "../domains/views.js";
import type { TPolymorphicOptionChange } from "./shu-polymorphic-settings.js";
import type { TGraphView, TViewAxioms } from "../../../domains/graph-view.js";
import type { TSymbol } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";
import { ClaimWitnessSchema, DisjointnessWitnessSchema, DL_SYMBOL, GraphAxiomsSchema, type TFrame } from "@haibun/core/lib/records/domains/axioms.js";
import { isStepEnd } from "@haibun/core/lib/domains/protocol.js";
import type { TEvent } from "../../ports.js";
import { LoadController } from "../../controllers/load-controller.js";
import { densityOf, readOutcome } from "../../controllers/read-controller.js";
import { reschedule } from "../controllers/reschedule-controller.js";
import { viewAxioms } from "../controllers/axioms-controller.js";
import { OfferedSteps, type OfferedStep } from "../../controllers/pane-access-controller.js";
import { CREATES_A_RECORD } from "../../domains/entity.js";
import { noteReadAgain, readAgain, type TPageRefusal } from "../../domains/refusal.js";
import { taskStatesShown } from "../../derivations/task-states.js";
import { statedCountParts, statedDrawing, type TLatestStep } from "../derivations/summary.js";
import { graphDrawing } from "../controllers/drawing-controller.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { AXIOMS_FORMAT } from "../domains/sources.js";
import type { TDrawn } from "../derivations/source-lines.js";
import { axiomOverlay, sameOverlay, type TAxiomOverlay, type TCarried, type TWitness } from "../derivations/axiom-overlay.js";
import { linkEndId, type TGraphEdgeChosen } from "../domains/graph-types.js";

/** Whether the node's chip label or the text its record states (its carried property values) holds `word`. */
const nodeHolds = (n: FGNode, word: string): boolean =>
	n.name.toLowerCase().includes(word) || Object.values(n.properties ?? {}).some((v) => typeof v === "string" && v.toLowerCase().includes(word));
import "./shu-graph-source.js";
import type { TGraphSourcePane } from "./shu-graph-source.js";
import { callRefusalTpl, loadRefusalTpl, refusalTpl } from "../../components/load-renders.js";
import { StepCallController } from "../../controllers/step-call-controller.js";
import { SPATIAL_DENSITY_PREFIX_LENGTH, type TCellCount, type TViewForces } from "../domains/scene-mode.js";
import { itemAt } from "@haibun/core/lib/util/item-at.js";
import { TIME_BASIS, WINDOW_BY, type TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { SPATIAL_CELL_FIELD } from "@haibun/core/lib/domains/query-surface.js";
import "./shu-polymorphic-settings.js";
import { viewHeadCss, viewActions, rotateControls, SETTINGS_GROUP_NAMES } from "./view-head.js";
import { settingsAreaTpl, settingsSummaryTpl } from "../../components/settings-area.js";
import { iconToggle, shuButtonCss } from "../../components/styles.js";
import { narrowedParts } from "../../components/sub-search-selects.js";
import { enterTopLayer, leaveTopLayer } from "../../components/top-layer.js";
import type { TGraphRoom } from "../controllers/graph-scope.js";
import { frameRole } from "../../components/accessible-attributes.js";
import type { TSettingsGroup } from "../../../domains/elements.js";
import { READERS_LEFT_OUT } from "../../../domains/guide.js";
import { waitingStagesTpl } from "../../components/empty-state.js";
import { LAYING_OUT } from "../domains/layout.js";

import type { ShuGraphScene } from "./scene.js";
import type { GraphSceneConfig, GraphSceneModel, GraphSceneChangedDetail, RescheduleUpdate } from "../domains/scene-model.js";
import { GRAPH_SCENE_EVENT, type FGNode } from "../domains/graph-types.js";
import { CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { DelegationsController } from "../controllers/delegations-controller.js";
import { NodeNotesController } from "../controllers/node-notes-controller.js";
import { PaneOpenSchema, addsToSelection, type TPaneOpen } from "../../derivations/pane-kinds.js";
import "./scene.js";
import { safeHTML, styleHtml } from "../../derivations/safe-html.js";

// A cursor move re-styles (depth re-place, positions pinned), fast, so it paints promptly. NOT the streamed-data
// window (which would stack to ~1s); the base coalesces continuous scrubbing to this before it reaches onTimeCursorPaint.
const CURSOR_COALESCE_MS = 100;
/** The page concern that states why a scene wasn't saved, or why the view didn't return to one. */
const SCENE_REFUSAL = pageConcern("polymorphic-scene-error");
/** The symbol of the logic view drawn in the graph: DL notation's own subsumption. */
const LOGIC_VIEW_SYMBOL: TSymbol = {
	glyph: DL_SYMBOL.subsumedBy,
	label: LOGIC_VIEW.name,
	title: `${LOGIC_VIEW.name} in the graph: each node and edge with the axioms the ontology has about it, entailed types marked ${DL_SYMBOL.entails}`,
};

// Composed statically and rendered through styleHtml: lit leaves bindings inside a <style> element uninterpolated,
// so the shared view-head rules cannot be interpolated in the template itself. The view is positioned, so the scene's canvas
// (absolute, inset 0) is bounded by it, since otherwise the nearest positioned ancestor is the column and the canvas covers the
// controls of the pane that holds the graph. What the graph states of itself, its counts and its latest step, is on a line of
// the head of its own under the icons, one line high whatever it states, so a change of it doesn't move a control under a
// press. The latest step is hidden where a SeqPath isn't visible. Each refusal is whole, across the head, above that line.
const FISHEYE_CSS = `
	shu-polymorphic-graph-view { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; background: var(--shu-bg); }
	shu-polymorphic-graph-view shu-graph-filter { flex: 0 0 auto; }
	${viewHeadCss("shu-polymorphic-graph-view")}
	shu-polymorphic-graph-view .view-root:popover-open { position: fixed; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: none; background: var(--shu-bg); color: inherit; }
	shu-polymorphic-graph-view .view-refusals { display: contents; }
	shu-polymorphic-graph-view .view-refusals > * { flex: 0 0 100%; }
	shu-polymorphic-graph-view .view-status { width: 100%; min-width: 0; display: flex; align-items: center; gap: var(--shu-space-2); min-height: calc(1lh + 2 * var(--shu-space-1)); white-space: nowrap; }
	shu-polymorphic-graph-view .view-status > * { overflow: hidden; text-overflow: ellipsis; }
	shu-polymorphic-graph-view #polymorphic-counts, shu-polymorphic-graph-view #polymorphic-no-adapter { flex: 1 1 0; min-width: 0; color: var(--shu-fg-muted); }
	shu-polymorphic-graph-view #polymorphic-counts { display: flex; gap: var(--shu-space-2); overflow: visible; }
	${shuButtonCss("shu-polymorphic-graph-view #polymorphic-counts > button")}
	shu-polymorphic-graph-view #polymorphic-counts > button { flex: 0 1 auto; min-width: 0; min-height: 0; overflow: hidden; text-overflow: ellipsis; }
	shu-polymorphic-graph-view #polymorphic-counts > details { flex: 1 1 0; min-width: 0; position: relative; }
	shu-polymorphic-graph-view #polymorphic-counts summary { overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
	shu-polymorphic-graph-view #polymorphic-counts .counts-rest {
		position: absolute; top: 100%; left: 0; z-index: 2; white-space: normal; background: var(--shu-bg); border: 1px solid var(--shu-border);
		border-radius: var(--shu-radius); padding: var(--shu-space-1) var(--shu-space-2);
	}
	shu-polymorphic-graph-view #polymorphic-step { flex: 0 0 auto; max-width: 100%; background: var(--shu-fg); color: var(--shu-bg); padding: var(--shu-space-1) var(--shu-space-3); border-radius: var(--shu-radius); font-weight: 600; }
`;
// U-DECISION: the latest-step chip keeps its whole text on the one status line and the counts give way to it, cut with an
// ellipsis and stated whole in their title, since a chip cut to "take a s…" doesn't name the step.

/** The most records of a way whose neighbourhoods one draw of the graph reads, each in a read of its own. */
const MAX_WAY_READS = 100;

/** The room of an embedded graph whose host names none: the whole window. */
const WINDOW_ROOM: TGraphRoom = { enter: enterTopLayer, leave: leaveTopLayer };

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
	...LAYOUT_CHOICE_SHAPE,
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
	/** Show what the layout states of itself: the span of its time or the places on its map, its counts, and the source of its map. */
	legend: z.boolean(),
	/** The DL view: the graph's nodes and edges with the axioms that the ontology states of them. */
	dl: z.boolean(),
	/** Which settings group's row is open under the head, exclusive; null keeps the head to one row. Transient
	 *  disclosure: not persisted, a reload starts with the head alone. */
	openSettings: z.enum(SETTINGS_GROUP_NAMES).nullable(),
	/** Whether an embedded graph is shown in the whole window. Transient: a reload shows it in its host. */
	expanded: z.boolean(),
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
	...initialLayoutChoice(),
	pins: {},
	follow: false,
	prune: false,
	hold: false,
	readAsDocument: false,
	legend: true,
	dl: false,
	openSettings: null,
	expanded: false,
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
		...LAYOUT_OPTION_KEYS,
		"pins",
		"follow",
		"prune",
		"hold",
		"readAsDocument",
		"legend",
		"dl",
		"showControls",
	] as const;

	// Control-bar inputs the scene derives from its data/layout (via graph-scene-changed): the axes that vary with the
	// data. type + role are always offered, so they seed the pre-data render, and the force view offers grouping.
	private groupByAxes: string[] = ["type", "role"];
	private forces: TViewForces = {};
	private offersGrouping = true;
	private offered: readonly TLayoutOptionKey[] = [];
	/** What the graph shows, as the scene last counted it, which the status line states. */
	private counts: GraphSceneChangedDetail["counts"] | null = null;
	/** Whether the layout states a legend, which its control then shows or hides. */
	#statesLegend = false;
	/** What this browser gives the scene to draw with, read once as the view is made: where it hands no WebGL2 adapter, nothing of the
	 *  graph reaches the screen, and the status line states the lack rather than the counts of a drawing it was never given. */
	readonly #drawing = graphDrawing();
	/** The access of the records the graph shows, against their types' declared levels, which the status line states once for the graph. */
	#access: TAccessScope = accessScope([]);
	/** The latest step the graph shows, which the status line states, or the refusal of a sample that holds it without its label. */
	private latestStep: TLatestStep = { label: null };
	private sceneConfig!: GraphSceneConfig;
	/** The axioms of what the graph shows, which the DL view maps onto the scene and the axioms control opens in a pane. */
	readonly #axioms = new LoadController<TViewAxioms>(
		this,
		(signal) => viewAxioms(this.shownView(), signal),
		() => this.mapAxioms(),
		() => this.takesWindow,
	);
	/** The store's count of each cell, which the globe's columns draw. Where the read is refused, the columns count what the page has loaded, as the globe's summary states, beside the refusal. */
	readonly #cells = new LoadController<TCellCount[]>(
		this,
		() => readOutcome(() => this.#countCells()),
		(outcome) => this.scene?.setCellCounts(outcome.ok ? outcome.value : undefined),
		() => this.takesWindow,
	);
	/** What the graph states on its nodes for its reader. */
	readonly #notes = new NodeNotesController(this, () => this.pushSceneModel());
	/** The delegations that allow reading the record the graph is about, where it is about that. */
	readonly #delegations = new DelegationsController(this, () => {
		for (const { delegation } of this.#delegations.allowing?.readers ?? []) void this.fetchIfMissing(delegation, CAPABILITY_LABEL);
		this.pushSceneModel();
	});
	/** The record the graph is about: the one marked over a scene, whose way alone the scene's prune keeps. Undefined for a graph of every record its scene shows. */
	#about: TRecordName | undefined;
	/** Whether the reader went on to another record from the one the graph is about. */
	#left = false;
	/** The axioms the DL view maps onto the nodes and edges the scene draws; null outside the DL view. */
	#overlay: TAxiomOverlay | null = null;
	/** The witness the latest step end named, which the DL view marks in place. */
	#witness: TWitness | undefined = undefined;
	/** The scenes saved here, read as a reader opens their controls, so a scene saved since by a step or another column is offered. */
	readonly #scenes = new LoadController<TScene[]>(this, () => savedScenes("polymorphic: offer the saved scenes"));
	/** The save of this view as the scene `#saving` names, whose end shows that scene and reads the saved scenes again. */
	readonly #save = new StepCallController(this, ({ ok }) => {
		if (!ok) return;
		this.#shows();
		this.#isAbout(undefined);
		this.#restates(NO_GRAPH_HINT);
		this.#showsScene({ id: this.#saving, state: this.captureScene() });
		void this.#scenes.refresh();
	});
	#saving = "";
	/** The scene currently applied, or empty when options were changed away from it. */
	private activeScene = "";
	/** The options of this view the active scene states, which a change moves the view away from the scene. */
	private sceneOptions: ReadonlySet<string> = new Set();
	/** The scene the view returns to, which its reader or its address named last, or which the type `declaredBy` declares its records open in. */
	#returnTo: { name: string; declaredBy?: string } = { name: "" };
	/** The return to that scene. Naming another scene replaces a return under way, so the view shows the scene named last. */
	readonly #return = new LoadController<TScene>(
		this,
		() => readScene(this.#returnTo.name, "polymorphic: return to a saved scene", ({ [TIME_CURSOR_KEY]: _, ...views }) => checkedScene(this.#sceneViews, views)),
		(read) => {
			if (!read.ok || !this.#returnStands) return;
			const { declaredBy } = this.#returnTo;
			const hint = declaredBy === undefined ? this.#routeHint : undefined;
			this.#shows(declaredBy);
			this.#isAbout(hint);
			if (hint === undefined) this.applyScene(read.value.state);
			else this.#showsHint(hint, { scene: read.value.state });
			this.#showsScene(read.value);
		},
	);
	/** The type whose declared scene the view opened, whichever options its reader changed since. Undefined where the view shows its reader's own
	 *  choices, which are the ones it stores. */
	#openedFor: string | undefined;
	/** What the route states of the graph beside its scene, as its hash, that the view last showed. Empty where it states nothing. */
	#hinted = NOTHING_HINTED;
	/** Whether the view is setting options itself, which aren't a reader's change of them. */
	#settingOptions = false;
	/** The refusal of the last reschedule a reader dragged, shown on the status line; null when the last one was written. */
	private rescheduleRefusal: TPageRefusal | null = null;
	/** What of the scene's drawing failed, as it states it. */
	private sceneRefusals: readonly TPageRefusal[] = [];
	/** How many records the scene places now. */
	#placing: number | undefined;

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
		return this.usesExternalData ? null : route().label;
	}

	/** The subject the graph's records were last scoped to, undefined before the first render. */
	#scopedTo: string | null | undefined = undefined;

	/** Reads the graph's records again where the index's subject changed: the hidden types follow the subject, and so does the read
	 *  that narrows to the visible types. The route is read here, so a change of the index's type renders the view again. */
	protected override willUpdate(): void {
		const subject = this.subjectType;
		const before = this.#scopedTo;
		this.#scopedTo = subject;
		if (before !== undefined && before !== subject) this.#leaveSubject();
		if (before !== subject && subject !== null) void this.#openDeclaredScene(subject);
	}

	/** Reads the new subject's records in the choices the view shows. Where the view opened the scene that the earlier subject declares, it leaves
	 *  the scene for its reader's own choices, whose filter reports them and so reads the records. */
	#leaveSubject(): void {
		if (this.#openedFor === undefined) return this.commitOverrides();
		this.#openedFor = undefined;
		this.#statesNoScene();
		for (const view of this.#sceneViews) view.returnToChoices();
		this.#drawOptions();
	}

	/** Opens the records of the index's type in the scene the type declares, where the route names no scene: a route names a scene its
	 *  reader chose alone. */
	async #openDeclaredScene(subject: string): Promise<void> {
		// A route can name its scene while the reads below run, so it is read again after them.
		const routed = () => this.#routeHint !== undefined;
		if (this.usesExternalData || route()[SCENE_PARAM] !== null || routed()) return;
		// The scene applies to the filter and the drawing, which exist once the view has rendered and the catalog is held.
		await Promise.all([getAvailableSteps(), this.updateComplete]);
		const declared = catalog().type(subject)?.scene;
		if (declared !== undefined && declared !== this.activeScene && this.subjectType === subject && !routed()) await this.applySavedScene(declared, subject);
	}

	/** What the reader is on: the main graph marks its node as the active one. An external host states its own selection
	 *  instead, and the machine's scopes reach here: when the scope a reader was on ends, the machine returns to the
	 *  record the page opened, and the graph marks that one again. */
	#subject = new SubjectController(this, (record, state) => {
		if (this.usesExternalData) return;
		// The reader went on to another record, so the address no longer states the one the graph opened on. A graph about a record stays about it, since a reader
		// follows its way from record to record, and marks the one the reader is on.
		// X-DECISION: a note of a conversation's turn isn't a record its reader went on to in the panes, so the graph stays on the record its address states
		// while a turn records its question and its response. A call of the turn that returns an address therefore still shows its record as the turn ends.
		const focus = this.#focus;
		const wentOn = record !== null && record.id !== focus?.id && activeEntry(state)?.turn === undefined;
		if (focus !== undefined && this.#hinted !== NOTHING_HINTED && wentOn && this.#about === undefined) this.#restates({ [GRAPH_PARAM.FOCUS]: null });
		this.#left = wentOn;
		this.selectNode(this.marked?.id ?? null);
	});

	/** The record the route states the graph opened on. */
	get #focus(): TRecordName | undefined {
		return this.usesExternalData ? undefined : graphShownBy(route()).focus;
	}

	/** The graph marks the record its address states, and the page's active record where it states none. */
	protected override get marked(): TRecord | null {
		return this.#about !== undefined && this.#left ? super.marked : (this.#focus ?? super.marked);
	}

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

	/** Ends following, as a fit and a head-on aim do. A pan or a zoom doesn't: a followed node that it takes out of the picture is marked at the edge. */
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
		const state = captureScene(this.#sceneViews);
		state[TIME_CURSOR_KEY] = { timeCursor: this.timeline.cursor };
		return state;
	}

	/** Return this view to a saved scene: every option through its own element's ordinary setState, then the time cursor. A scene states what it draws,
	 *  so a record revealed before it is drawn only where the scene selects it. */
	applyScene(state: TSceneState): void {
		const { [TIME_CURSOR_KEY]: cursor, ...views } = state;
		if (!this.usesExternalData && this.data.release()) void this.readShown();
		this.#settingOptions = true;
		try {
			applyScene(this.#sceneViews, views);
		} finally {
			this.#settingOptions = false;
		}
		if (cursor) this.setTimeCursor(typeof cursor.timeCursor === "number" ? cursor.timeCursor : null);
		this.#drawOptions();
	}

	/** Draws the graph in options that were set together, as a scene's are. */
	#drawOptions(): void {
		this.scene?.setUserPins(this.state.pins);
		this.configureScene();
		if (this.#readsCells) void this.#cells.refresh();
		this.readAxioms();
		this.pushSceneModel();
		// A scene records what the graph shows, not where the camera stood: what it shows is about to be laid out afresh,
		// so the view frames it. The fit is deferred until that layout has come to rest.
		this.scene?.fitGraph();
	}

	/** The steps the view's controls call. */
	readonly #offered = new OfferedSteps(this, () => this.pane);
	/** One task of each type the graph lets a reader reschedule, as the scene last stated them. */
	#reschedulable: GraphSceneChangedDetail["reschedulable"] = [];
	/** The write each of those types' reschedule calls, by the type, as the last render offered it, which the scene's controls draw the lock of. */
	#rescheduleOffers: ReadonlyMap<string, OfferedStep | undefined> = new Map();

	/** The settings report the reader's intent; the host does the saving and the returning, as it does for every option. */
	private onSaveScene = (name: string): void => void this.saveSceneAs(name);
	private onApplyScene = (name: string): void => {
		this.#restates(NO_GRAPH_HINT); // the scene the reader chooses is shown as it was saved
		void this.applySavedScene(name);
	};

	/** Saves this view as the scene `name`, taking the more restricted of the current view level and the centred record's level. */
	private async saveSceneAs(name: string): Promise<void> {
		if (this.#save.calling) return;
		const centred = this.scene?.activeNodeId();
		const centredQuads = centred === undefined || centred === null ? [] : this.cgState.quads.filter((q) => q.subject === centred);
		const levelValues = centredQuads.length === 0 ? [] : [...levelsOf(centredQuads).values()];
		const validLevels = levelValues.flatMap((l) => {
			const p = AccessLevelSchema.safeParse(l);
			return p.success ? [p.data] : [];
		});
		const centredLevel = validLevels.length === 0 ? undefined : validLevels.reduce((most, next) => moreRestricted(most, next));
		const call = await sceneSave(name, this.captureScene(), centredLevel);
		if (!call.ok) return this.#save.refuseInput(CREATES_A_RECORD, SCENE_REFUSAL, call.refusal);
		this.#saving = name;
		await this.#save.call(call.value.method, call.value.params, SCENE_REFUSAL);
	}

	/** The elements whose options a scene states: this view and its filter. */
	get #sceneViews(): TSceneView[] {
		return this.filterEl ? [this, this.filterEl] : [this];
	}

	/** States whose choice the options are that the view shows next: its reader's, or those of the scene the type `declaredBy` declares. */
	#shows(declaredBy?: string): void {
		this.#openedFor = declaredBy;
		for (const view of this.#sceneViews) view.showsChoices(declaredBy === undefined);
	}

	/** Whether the view still returns to the scene it named last: a scene a type declares is left with the type. */
	get #returnStands(): boolean {
		const { declaredBy } = this.#returnTo;
		return declaredBy === undefined || declaredBy === this.subjectType;
	}

	/** States that this view shows `scene`, on the element, and in the page's address where the reader chose it. The return holds the scene, which
	 *  ends a return under way, and a level the reader chooses later doesn't return the view to it. */
	#showsScene(scene: TScene): void {
		this.#return.hold(scene);
		this.activeScene = scene.id;
		this.sceneOptions = new Set(Object.keys(scene.state[this.localName] ?? {}));
		this.setAttribute(SHU_ATTR.SCENE, scene.id);
		if (!this.usesExternalData && this.#openedFor === undefined) navigate({ [SCENE_PARAM]: scene.id }, { history: HISTORY.replace });
	}

	/** What the route states of the graph beside its scene, or undefined where it states nothing. */
	get #routeHint(): TGraphShown | undefined {
		const { scene: _, ...hint } = graphShownBy(route());
		return this.usesExternalData || Object.keys(hint).length === 0 ? undefined : hint;
	}

	// C-DECISION: what an address states of the graph is shown as a declared scene is, without storing it, so opening another view's graph leaves the reader's own
	// choices as they were, and the graph returns to them where the address states nothing. A layout, a type or a query the reader then changes is written to the
	// address that states it, so the address stays a link to the graph shown. The marked record dims what it doesn't link to rather than hiding it.
	/** Shows what the route states of the graph: `hint`, over the options of a scene or the reader's choices. */
	#showsHint(hint: TGraphShown, over: { scene: TSceneState } | { saved: TSceneState }): void {
		for (const view of this.#sceneViews) view.showsChoices(false);
		this.applyScene(shownState(hint, over));
		this.showMarked();
	}

	/** Takes the record that `hint` marks over a scene as what the graph is about, and reads who may read it where the hint is about that. */
	#isAbout(hint: TGraphShown | undefined): void {
		this.#about = hint?.focus;
		this.#left = false;
		this.#delegations.about(hint?.about === undefined ? undefined : hint.focus);
	}

	/** Reads the neighbourhood of each record the graph about a record draws, where the graph's sample leaves records out, so the way to the record's root is whole. */
	#readWay(drawn: readonly FGNode[]): void {
		if (this.#about === undefined || !this.state.prune || this.counts === null || this.counts.omitted.total === 0) return;
		for (const { id, type } of drawn.slice(0, MAX_WAY_READS)) void this.fetchIfMissing(id, type);
	}

	/** Shows the scene and the rest of what the route states of the graph, where it states another than the view shows. */
	async #followRoute(): Promise<void> {
		const stated = hintHash(route());
		if (stated === this.#hinted) return this.#followSceneParam();
		this.#hinted = stated;
		const scene = route()[SCENE_PARAM];
		if (scene !== null) return this.applySavedScene(scene);
		// The options apply to the types the catalog declares.
		await getAvailableSteps();
		if (this.#hinted !== stated) return;
		this.#openedFor = undefined;
		this.#statesNoScene();
		this.#isAbout(undefined);
		const hint = this.#routeHint;
		if (hint !== undefined) return this.#showsHint(hint, { saved: Object.fromEntries(this.#sceneViews.map((view) => [view.localName, view.savedChoices()])) });
		for (const view of this.#sceneViews) view.returnToChoices();
		this.#drawOptions();
		if (this.subjectType !== null) await this.#openDeclaredScene(this.subjectType);
	}

	/** Changes what the route states of the graph to what the view shows already. */
	#restates(patch: TRoutePatch): void {
		if (this.usesExternalData) return;
		this.#hinted = hintHash(patched(route(), patch));
		navigate(patch, { history: HISTORY.replace });
	}

	/** Writes a reader's change of the types or the queries to an address that states either. */
	#restatesFilter({ overrides, queries }: TFilterReport): void {
		const { types: statedTypes, queries: statedQueries } = graphShownBy(route());
		if (this.#settingOptions || (statedTypes === undefined && statedQueries === undefined)) return;
		const { [GRAPH_PARAM.TYPES]: types, [GRAPH_PARAM.QUERIES]: selected } = graphRoute({ types: catalog().labels.filter((type) => overrides[type]), queries });
		this.#restates({ ...(statedTypes === undefined ? {} : { [GRAPH_PARAM.TYPES]: types }), [GRAPH_PARAM.QUERIES]: selected });
	}

	/** The scene the route names, which the view returns to unless it shows that scene as its reader's choice or is returning to it. */
	async #followSceneParam(): Promise<void> {
		const requested = route()[SCENE_PARAM];
		const chosen = this.#openedFor === undefined && requested === this.activeScene;
		if (requested === null || chosen || (this.#return.running && requested === this.#returnTo.name && this.#returnTo.declaredBy === undefined)) return;
		await this.applySavedScene(requested);
	}

	/** Return this view to the scene saved under a name, as its reader's choice or as the scene the type `declaredBy` declares. The view states which scene it shows once the return has landed, and
	 *  doesn't state one while the return is under way, so a reader (or a step) reads that the return landed. */
	private async applySavedScene(name: string, declaredBy?: string): Promise<void> {
		if (!name) return;
		this.#returnTo = { name, declaredBy };
		this.activeScene = "";
		this.removeAttribute(SHU_ATTR.SCENE);
		await this.#return.run();
	}

	/** Reads the saved scenes where their controls are open. A view whose caller feeds its graph doesn't read the store. */
	#readScenes(): void {
		if (this.state.openSettings === "scenes" && !this.usesExternalData) void this.#scenes.refresh();
	}

	/** The graph's counts on its status line: what it omits, as the control that opens the filter, whose limit and queries show those records; its nodes; and the
	 *  rest of its counts in a disclosure the reader opens, so the line stays one line high and leads with what a reader weighs a drawing by. */
	#countsTpl(drawing: string): TemplateResult {
		const counts = this.counts;
		if (counts === null) return html`<span id="polymorphic-counts" data-concern=${SHU_CONCERNS["polymorphic-counts"]}></span>`;
		const { omitted, lead, rest } = statedCountParts(counts, this.state.prune, this.#access, this.readInParts);
		return html`<span id="polymorphic-counts" data-concern=${SHU_CONCERNS["polymorphic-counts"]} title=${drawing}
			>${omitted === undefined ? nothing : html`<button type="button" class="link" data-concern=${SHU_CONCERNS["polymorphic-omitted"]} title="Raise the records per class or narrow the query in the filter" @click=${() => this.openGroup("filters")}>${omitted}</button>`}<details
				><summary>${lead}</summary><span class="counts-rest">${rest.join(" · ")}</span></details
			></span
		>`;
	}

	override render(): TemplateResult {
		this.#rescheduleOffers = new Map(this.#reschedulable.map((task) => [task.label, this.#rescheduleOffered([task])]));
		// A host's own graph doesn't have axioms the store states: only the main graph reads them.
		const axioms = this.usesExternalData ? undefined : this.#offered.named(AXIOMS_FORMAT.step);
		const leavesOut = this.#delegations.allowing?.leavesOut;
		const open = this.state.openSettings;
		const drawing = statedDrawing(this.#drawing, this.counts, this.state.prune, this.#access, this.readInParts);
		return html`
			${safeHTML(styleHtml(FISHEYE_CSS))}
			<div class="view-root" ${this.usesExternalData ? frameRole(this.state.expanded, "graph") : nothing}>
			<div class="view-head">
				<div class="view-controls">
					${viewActions({
						fitConcern: pageConcern("polymorphic-fit"),
						onFit: () => this.fitGraph(),
						toggles: [
							{
								concern: pageConcern("polymorphic-follow"),
								symbol: SHU_SYMBOLS.follow,
								label: SHU_SYMBOLS.follow.label,
								on: this.state.follow,
								onToggle: (on) => this.setOption({ follow: on }),
							},
							{
								concern: pageConcern("polymorphic-prune"),
								symbol: SHU_SYMBOLS.prune,
								label: SHU_SYMBOLS.prune.label,
								on: this.state.prune,
								onToggle: (on) => this.setOption({ prune: on }),
							},
							{
								concern: pageConcern("polymorphic-hold"),
								symbol: SHU_SYMBOLS.hold,
								label: SHU_SYMBOLS.hold.label,
								on: this.state.hold,
								onToggle: (on) => this.setOption({ hold: on }),
							},
							{ concern: pageConcern("polymorphic-read"), symbol: SHU_SYMBOLS.guide, on: this.state.readAsDocument, onToggle: (on) => this.setOption({ readAsDocument: on }) },
							...(this.#statesLegend
								? [
										{
											concern: pageConcern("polymorphic-legend"),
											symbol: SHU_SYMBOLS.legend,
											label: SHU_SYMBOLS.legend.label,
											on: this.state.legend,
											onToggle: (on: boolean) => this.setOption({ legend: on }),
										},
									]
								: []),
							...(axioms === undefined
								? []
								: [
										{
											concern: pageConcern("polymorphic-dl"),
											symbol: LOGIC_VIEW_SYMBOL,
											on: this.state.dl,
											offered: axioms,
											onToggle: (on: boolean) => this.setOption({ dl: on }),
										},
									]),
						],
						settings: { openGroup: open, concernFor: (group) => pageConcern("polymorphic-settings", group), onGroup: (group) => this.openGroup(group) },
					})}
					${
						// U-DECISION: the axioms control is the shared icon button, named by its operation, so its accessible name isn't its glyph.
						axioms === undefined
							? ""
							: iconToggle({
									concern: pageConcern("polymorphic-axioms"),
									symbol: SHU_SYMBOLS.axioms,
									offered: axioms,
									press: (e) => void this.openAxioms(undefined, addsToSelection(e)),
								})
					}
				</div>
				${
					this.usesExternalData
						? html`<div class="view-controls">${iconToggle({ concern: pageConcern("polymorphic-expand"), symbol: SHU_SYMBOLS.expand, on: this.state.expanded, press: () => this.showExpanded(!this.state.expanded) })}</div>`
						: nothing
				}
				<div class="view-refusals">
					${loadRefusalTpl(this.#axioms)}
					${this.#readsCells ? loadRefusalTpl(this.#cells) : nothing}
					${this.readStatesTpl()}
					${this.#about === undefined ? nothing : loadRefusalTpl(this.#delegations.readers)}
					${this.refusalShown(taskStatesShown(this.taskStatesRead).refusal)}
					${this.refusalShown(this.rescheduleRefusal === null ? undefined : this.rescheduleRefusal)}
					${this.sceneRefusals.map((refusal) => this.refusalShown(refusal))}
					${this.#returnStands ? loadRefusalTpl(this.#return, SHU_CONCERNS["polymorphic-scene-error"]) : nothing}
					${callRefusalTpl(this.#save, SHU_CONCERNS["polymorphic-scene-error"])}
					${"refused" in this.latestStep ? this.refusalShown({ error: causeSaid(this.latestStep.refused), remedy: readAgain({ method: RPC_METHOD.CLUSTERED_QUADS as TStepMethod, params: { perTypeLimit: this.cgState.perTypeLimit } }, () => void this.snapshot.refresh()) }) : nothing}
				</div>
				<div class="view-status">
					${this.#placing === undefined ? nothing : waitingStagesTpl(`${LAYING_OUT} ${this.#placing} records…`, [])}
					${this.#drawing.draws ? this.#countsTpl(drawing) : html`<span id="polymorphic-no-adapter" data-concern=${SHU_CONCERNS["polymorphic-no-adapter"]}>${drawing}</span>`}
					${leavesOut === undefined ? nothing : html`<span data-concern=${SHU_CONCERNS["graph-readers-left-out"]} title=${READERS_LEFT_OUT[leavesOut]}>${READERS_LEFT_OUT[leavesOut]}</span>`}
					<span id="polymorphic-step" data-concern=${SHU_CONCERNS["polymorphic-latest-step"]} ?hidden=${!("label" in this.latestStep && this.latestStep.label)}>${"label" in this.latestStep ? this.latestStep.label : ""}</span>
				</div>
			</div>
			${this.renderSettingsRow(open)}
			${this.#showsFilter ? nothing : this.#narrowedTpl()}
			<shu-graph-filter ?data-show-controls=${this.#showsFilter}></shu-graph-filter>
			${this.sceneTpl()}
			</div>
		`;
	}

	// C-DECISION: a press on the empty space of an embedded graph expands it, and its control or Escape returns it. A press on a node opens the node, as it does
	// in every graph, and returns the graph first, since the pane it opens is on the page that the expanded graph covers.
	/** Shows an embedded graph in the whole window, or returns it to its host. The graph's own root enters the top layer while the graph's element stays in the
	 *  host with the size it has, so nothing around it moves, and the scene keeps every node at its pixel. */
	private showExpanded(expanded: boolean): void {
		if (expanded === this.state.expanded) return;
		const root = this.querySelector<HTMLElement>(":scope > .view-root");
		if (root === null) throw new Error(`<${this.localName}> can't expand before it has rendered`);
		this.setState({ expanded });
		const { scene } = this;
		const { room = WINDOW_ROOM } = this.graphScope();
		if (expanded) scene === null ? room.enter(root) : scene.expandInPlace(() => room.enter(root));
		else scene === null ? room.leave(root) : scene.collapseInPlace(() => room.leave(root));
	}

	/** Escape returns an expanded graph to its host, before the column that holds the graph takes the key to close itself. */
	private onKeydown = (e: KeyboardEvent): void => {
		if (e.key !== "Escape" || !this.state.expanded) return;
		e.preventDefault();
		e.stopPropagation();
		this.showExpanded(false);
	};

	/** The open group's controls, on their own row under the head. Rendered only while open: what a reader can reach
	 *  and what a step can drive are the same thing. The filters group shows the filter element instead (see updated:
	 *  the filter stays mounted so its live chip feed and persistence run whether or not it is on screen). */
	private renderSettingsRow(open: TSettingsGroup | null): TemplateResult {
		if (!open || open === "filters") return html``;
		// The layout group opens with the two head-on aims, which are actions rather than options, so the host renders
		// them; the options beside them are the settings element's own.
		const fields = html`${open === "layout" ? rotateControls({ xyConcern: pageConcern("polymorphic-rotate-xy"), zConcern: pageConcern("polymorphic-rotate-z"), onRotate: (aim) => this.rotateTo(aim) }) : ""}
			<shu-polymorphic-settings
				.group=${open}
				.options=${this.sceneConfig}
				.choices=${VIEW_TYPES}
				.groupByAxes=${this.groupByAxes}
				.forces=${this.forces}
				.offersGrouping=${this.offersGrouping}
				.offered=${this.offered}
				.saved=${this.#scenes.page}
				.activeScene=${this.activeScene}
				.onChange=${this.onSettingsChange}
				.onSaveScene=${this.onSaveScene}
				.onApplyScene=${this.onApplyScene}
			></shu-polymorphic-settings>
			${open === "scenes" ? loadRefusalTpl(this.#scenes) : nothing}`;
		return settingsAreaTpl(`Graph ${open}`, fields);
	}

	/** What narrows the graph's records while the filter, which states it, is closed. Each part opens the filter. */
	#narrowedTpl(): TemplateResult | typeof nothing {
		const queries = this.filterEl?.report.queries ?? {};
		return settingsSummaryTpl(
			narrowedParts(Object.keys(queries), queries, FILTER_QUERIES, () => this.openGroup(SETTINGS_GROUP.filters)),
			pageConcern("settings-summary"),
		);
	}

	get #showsFilter(): boolean {
		return this.state.openSettings === SETTINGS_GROUP.filters || this.showControls;
	}

	/** Open a settings group's row (closing any other: the groups are exclusive), or close the open one. */
	private openGroup(group: TSettingsGroup | null): void {
		this.setState({ openSettings: group });
		this.#readScenes();
	}

	/** The ∇ group shows the filter: the element stays mounted (its live chip feed and persistence run regardless) and
	 *  gates its own visibility on `data-show-controls`, so opening the group is setting that one attribute. */
	protected updated(): void {
		this.scene?.setRescheduleOffers(this.#rescheduleOffers);
		if (!this.usesExternalData) this.setAttribute(SHU_ATTR.FOLLOWS, String(this.state.follow));
		const f = this.filterEl;
		if (!f) return;
		f.toggleAttribute(SHU_ATTR.SHOW_CONTROLS, this.#showsFilter);
	}

	/** The view's own root: every feature that drives the graph waits for it. */
	protected override get rootConcern(): TShuConcern {
		return SHU_CONCERNS["polymorphic-graph-view-root"];
	}

	protected override onGraphConnected(): void {
		super.onGraphConnected();
		const { layout } = this.graphScope();
		if (layout !== undefined) this.opensWith({ viewType: layout });
		// The scene outputs this view takes beyond the ones every host does.
		this.autoListen(this, GRAPH_SCENE_EVENT.RESCHEDULE_REQUEST, ((e: CustomEvent<{ updates: RescheduleUpdate[] }>) => {
			void this.applyReschedule(e.detail.updates);
		}) as EventListener);
		this.autoListen(this, GRAPH_SCENE_EVENT.REFUSED, ((e: CustomEvent<readonly TPageRefusal[]>) => {
			this.sceneRefusals = e.detail;
			this.requestUpdate();
		}) as EventListener);
		this.autoListen(this, GRAPH_SCENE_EVENT.PLACING, ((e: CustomEvent<number | undefined>) => {
			this.#placing = e.detail ?? undefined; // an event without a detail states null
			this.requestUpdate();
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
		this.#overlay = null; // the axioms drawn on a scene that ended, which the next mapping sets on this one
		// Seed the persisted layout choices; the base's first refetch (below onGraphConnected) then pushes the initial model.
		this.configureScene();
		// An edge opens its relation declaration, and in the DL view the frame that states its axioms.
		this.autoListen(this, GRAPH_SCENE_EVENT.EDGE_CHOSEN, ((e: CustomEvent<TGraphEdgeChosen>) =>
			this.openFrameOf(this.#overlay?.edges.get(e.detail.key), false, e.detail)) as EventListener);
		// A claim a step refuses names its witness in its products, and in the products of `not that` and `unknown whether` over it; a
		// derivation names the frames of its proof's records. The view marks the witness of a step as the step ends, so it doesn't mark one that
		// ended while the stream was down.
		if (!this.usesExternalData) this.autoTeardown(subscribeBatchedEvents({ onBatch: (events) => this.noteWitness(events), filter: carriesWitness, onReconnect: () => undefined }));
		// A proof the axioms pane read from a step's why is a witness as a derivation's step end is.
		if (!this.usesExternalData) this.autoListen(document, SHU_EVENT.PROOF_READ, ((e: CustomEvent<TFrame[]>) => this.markWitness({ proof: e.detail })) as EventListener);
		if (this.usesExternalData) {
			this.scene?.setSelectedSubject(this.hostSelection);
			this.previewNodes(this.hostPreview);
			this.autoListen(this, GRAPH_SCENE_EVENT.GROUND_PRESSED, () => this.showExpanded(true));
			this.autoListen(document, "keydown", this.onKeydown as EventListener, { capture: true });
			// Back, and any other arrival, changes the page that an expanded graph covers, so the graph returns and the reader sees where they arrived.
			const arrived = (now: TRouteState, before: TRouteState): void => {
				if (ROUTE_PARAMS.some((name) => name !== ACTIVE_PARAM && String(now[name]) !== String(before[name]))) this.showExpanded(false);
			};
			this.autoTeardown(routeCell().subscribe(arrived));
			// A graph taken off the page ends its scene, so it is drawn in its host where it is put on the page again.
			this.autoTeardown(() => this.showExpanded(false));
			// A node a reader opens is its host's to open: the host holds what its nodes name, where the main graph's are
			// records. Reported as the node's id, in place of the record the scene would open.
			this.autoListen(this, SHU_EVENT.PANE_OPEN, ((e: CustomEvent<TPaneOpen>) => {
				this.showExpanded(false);
				const { pane } = e.detail;
				if (pane.paneType !== "entity") return;
				e.stopPropagation();
				const detail: TPresenterNodeClick = { nodeId: pane.id };
				this.dispatchEvent(new CustomEvent(SHU_EVENT.GRAPH_NODE_CLICK, { detail, bubbles: true, composed: true }));
			}) as EventListener);
		}
		// A link to a record's layout names its scene in the route, so the graph returns to the scene a later route names too.
		const followScene = (now: TRouteState, before: TRouteState): void => {
			if (now[SCENE_PARAM] !== before[SCENE_PARAM] || hintHash(now) !== this.#hinted) void this.#followRoute();
		};
		if (this.usesExternalData) return;
		this.autoTeardown(routeCell().subscribe(followScene));
		this.autoListen(this, SHU_EVENT.GRAPH_FILTER_CHANGE, ((e: CustomEvent<TFilterReport>) => this.#restatesFilter(e.detail)) as EventListener);
	}

	/** Applies the scene the page's address names, and reads the saved scenes where their controls are open. */
	protected override async openScenes(): Promise<void> {
		await this.#followRoute();
		this.#readScenes();
	}

	/** Re-render the control bar from the scene's derived inputs (the group-by axes, whether grouping is suppressed, and the
	 *  counts / latest step). Called at each scene repaint end and on a config change. */
	private onSceneChanged(d: GraphSceneChangedDetail): void {
		// The scene rebuilds this array on every emit; keep the identity when the axes are the same, or the settings element
		// dirty-checks a new array each repaint and re-renders its controls without a change.
		if (d.groupByAxes.join("\0") !== this.groupByAxes.join("\0")) this.groupByAxes = d.groupByAxes;
		this.forces = d.forces;
		this.offersGrouping = d.offersGrouping;
		this.offered = d.options;
		this.counts = d.counts;
		this.#statesLegend = d.axisLegend !== null;
		this.#reschedulable = d.reschedulable;
		// U-DECISION: the graph states its records' access once, on the status line above both of its media, the canvas and the
		// guide, as the index states it above its records; a record's own level stays in its pane's Details.
		const hidden = new Set(this.cgState.hiddenGraphs);
		this.#access = accessScope(
			quadsAccess(
				this.visibleQuads.filter((q) => !hidden.has(q.namedGraph)),
				(label) => (hasCatalog() ? catalog().type(label)?.declared : undefined),
			),
		);
		this.latestStep = d.latestStep;
		// Persist the user's drag-pins (a page-wide layout choice) whenever they change: a dragged layout then survives a reload.
		if (JSON.stringify(d.pins) !== JSON.stringify(this.state.pins)) this.setState({ pins: d.pins });
		// What the scene draws changed: the DL view maps the axioms it holds onto it.
		this.mapAxioms();
		const drawn = this.usesExternalData || this.scene === null ? [] : [...this.scene.nodeMap.values()].filter(({ isCluster }) => isCluster !== true);
		this.#readWay(drawn);
		this.requestUpdate();
	}

	/** Assemble the scene's data slice from the base state (the time-filtered visibleQuads is the base's one time pathway). */
	protected override buildSceneModel(): GraphSceneModel {
		const allowing = this.#delegations.allowing;
		const visibleQuads = allowing === undefined ? this.visibleQuads : [...this.visibleQuads, ...allowing.quads];
		const about = this.#about;
		// A record of a type the graph doesn't show has no node to state a note on, so its arrival leaves the scene's inputs as they were.
		const hidden = new Set(this.cgState.hiddenGraphs);
		return {
			quads: this.cgState.quads,
			visibleQuads,
			clusters: this.cgState.clusters,
			knownClusters: this.knownClusters,
			hiddenGraphs: this.cgState.hiddenGraphs,
			hiddenPredicates: this.cgState.hiddenPredicates,
			site: this.cgState.site,
			perTypeLimit: this.cgState.perTypeLimit,
			timeCursor: this.timeline.cursor,
			window: this.window,
			taskStates: taskStatesShown(this.taskStatesRead).statesOf,
			references: taskStatesShown(this.taskStatesRead).unresolved,
			about: about === undefined ? undefined : { id: about.id, ...(allowing === undefined ? {} : { readers: allowing.readers.map(({ delegation }) => delegation) }) },
			edgeNotes: allowing?.notes ?? new Map(),
			nodeNotes: this.#notes.of(
				visibleQuads.filter(({ namedGraph }) => !hidden.has(namedGraph)),
				[...this.knownClusters.values()].filter(({ type }) => !hidden.has(type)),
			),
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
			...layoutChoiceOf(s),
			follow: s.follow,
			prune: s.prune,
			readAsDocument: s.readAsDocument,
			legend: s.legend,
		};
		return this.sceneConfig;
	}

	/** Passes the layout choices to the scene. */
	private configureScene(): void {
		this.scene?.setConfig(this.buildSceneConfig());
	}

	/** Whether the main graph shows a view that draws the store's count of each cell, such as the globe. */
	get #readsCells(): boolean {
		return !this.usesExternalData && this.scene?.countsStore === true;
	}

	/** The window of the records that the graph shows: the page's window, else the records written up to the moment it shows, and undefined at the live edge. */
	get #shownWindow(): TTimeWindow | undefined {
		const cursor = this.timeline.cursor;
		return this.window ?? (cursor === null ? undefined : { by: WINDOW_BY.written, basis: TIME_BASIS.generated, to: new Date(cursor).toISOString() });
	}

	/** Returns how many of the store's records lie in each cell, over the types the graph shows that state a place, narrowed as the graph's own read is: by the page's level, the reader's query of each type, and the time shown. */
	async #countCells(): Promise<TCellCount[]> {
		const placed = Object.entries(this.shownTypes).filter(([type, shown]) => shown && catalog().type(type)?.declared.queryable.includes(SPATIAL_CELL_FIELD) === true);
		const query = { accessLevel: appAccessLevel(), groupBy: SPATIAL_CELL_FIELD, prefixLength: SPATIAL_DENSITY_PREFIX_LENGTH, window: this.#shownWindow };
		const counted = await Promise.all(placed.map(([label]) => densityOf({ ...query, label, expression: this.filterQueries[label] })));
		const totals = new Map<string, number>();
		for (const { buckets } of counted) for (const [cell, count] of Object.entries(itemAt(buckets, 0))) if (cell !== "") totals.set(cell, (totals.get(cell) ?? 0) + count);
		return [...totals].map(([cell, count]) => ({ cell, count }));
	}

	protected override onGraphData(): void {
		this.pushSceneModel();
		if (this.#readsCells) this.#cells.reread();
		this.offerNewScenes();
		this.rereadAxioms();
	}

	/** A cursor move changes the axioms and the counts of what the graph shows, as a change of the data does. */
	protected override onTimeCursorPaint(): void {
		super.onTimeCursorPaint();
		if (this.#readsCells) this.#cells.reread();
		this.rereadAxioms();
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
	 *  choices, its prune, and its window of time, or its time cursor where it has none and isn't at the live edge. */
	private shownView(): TGraphView {
		const [window, cursor] = [this.window, this.timeline.cursor];
		return {
			perTypeLimit: this.cgState.perTypeLimit,
			accessLevel: appAccessLevel(),
			overrides: this.shownTypes,
			hiddenPredicates: this.cgState.hiddenPredicates,
			prune: this.state.prune,
			...(window === undefined ? (cursor === null ? {} : { timeCursor: cursor }) : { window }),
		};
	}

	/** Reads the axioms again at once where the DL view shows them, as a reader's own choice changes what they state, keeping what it shows
	 *  until the read completes. */
	private readAxioms(): void {
		if (this.readsAxioms) void this.#axioms.refresh();
	}

	/** Reads the axioms again in their turn among the page's live reads where the DL view shows them, for a change of what the graph shows that a
	 *  stream or a scrub repeats. */
	private rereadAxioms(): void {
		if (this.readsAxioms) this.#axioms.reread();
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

	/** Reads the saved scenes again where their controls are open and the graph holds a scene they don't offer, which a step, another column or
	 *  another session saved. The step reads the scene, since the graph's sample shortens long values. */
	private offerNewScenes(): void {
		const saved = this.state.openSettings === "scenes" ? this.#scenes.page : undefined;
		if (saved === undefined) return;
		const offered = new Set(saved.map(({ id }) => id));
		if (this.cgState.quads.some(({ namedGraph, subject }) => namedGraph === sceneType() && !offered.has(subject))) this.#scenes.reread();
	}

	/** A cursor move re-styles quickly (depth re-place; positions pinned): paint promptly through the scene's cursor path,
	 *  not the streamed-data window. The fresh time-filtered slice goes down first, then the prompt re-style fires. */
	protected override get timeSyncCoalesceMs(): number {
		return CURSOR_COALESCE_MS;
	}

	/** The refusal `refusal`, or nothing where there isn't one. */
	private refusalShown(refusal: TPageRefusal | undefined): TemplateResult | typeof nothing {
		return refusal === undefined ? nothing : refusalTpl(refusal);
	}

	/** The writes a reschedule of `tasks` calls, as the view offers them; undefined where no task's type states one. */
	#rescheduleOffered(tasks: GraphSceneChangedDetail["reschedulable"]): OfferedStep | undefined {
		const [write, ...others] = new Set(tasks.flatMap(({ label, id }) => catalog().type(label)?.callOf(id, RECORD_REL.edit)?.method ?? []));
		return write === undefined ? undefined : this.#offered.named(write, ...others);
	}

	/** Writes each record a gantt-bar drag reschedules, through the call the record states under `edit`, then reads the graph
	 *  again and repaints. A record that doesn't state the call, or a refused write, ends the reschedule and the head shows
	 *  its refusal, so a bar that moved without a write doesn't pass as written. */
	// U-DECISION: a drag whose write the page lacks opens the pane's access, and the graph is read again as after a write, so the bar returns to its place.
	// U-DECISION: a reschedule resolves its write through the dragged record's declared `edit` link, which the record's read states
	// where the reader holds the write, rather than naming an application's step. A record without the link is refused by name.
	private async applyReschedule(updates: RescheduleUpdate[]): Promise<void> {
		let written: ReturnType<typeof reschedule> | undefined;
		const write = (): void => void (written = reschedule(updates));
		const offered = this.#rescheduleOffered(updates);
		if (offered === undefined) write();
		else offered.press(write);
		const outcome = await written;
		this.rescheduleRefusal = outcome === undefined || outcome.ok ? null : noteReadAgain(outcome.refusal, () => void this.applyReschedule(updates));
		await this.readShown();
		this.scene?.flushRepaint();
		this.requestUpdate();
	}

	/** ONE path for every layout/view option: the settings element's changes and the head toggles alike: the host holds
	 *  the (persisted) state and pushes the whole config to the scene. */
	private setOption(change: Partial<z.infer<typeof PolymorphicStateSchema>>): void {
		const [readBefore, countedBefore] = [this.readsAxioms, this.#readsCells];
		// A reader who changes an option the scene of its last return states moves the view away from the scene; an option the scene doesn't
		// state, such as showing the reading beside a built-in scene, keeps the view at the scene, until a return sets the option to its initial value.
		if (Object.keys(change).some((option) => this.sceneOptions.has(option))) this.leaveScene();
		if (change.viewType !== undefined && !this.usesExternalData && route()[GRAPH_PARAM.LAYOUT] !== null) this.#restates({ [GRAPH_PARAM.LAYOUT]: change.viewType });
		if (change.follow !== undefined && !this.usesExternalData && route()[GRAPH_PARAM.FOLLOW] !== null)
			this.#restates({ [GRAPH_PARAM.FOLLOW]: GRAPH_FOLLOW[change.follow ? "on" : "off"] });
		this.setState(change);
		this.configureScene();
		if (this.#readsCells && !countedBefore) void this.#cells.refresh();
		if (countedBefore && !this.#readsCells) this.#cells.stop();
		// The DL view reads its axioms at once as it starts, and again where prune changes what they state; leaving it draws the
		// scene without them.
		const readsNow = this.readsAxioms;
		if (readsNow && (!readBefore || "prune" in change)) this.readAxioms();
		if (readBefore && !readsNow) {
			this.#axioms.stop();
			this.mapAxioms();
		}
	}

	/** Moves the view away from the scene of its last return: it no longer states one, here or in the page's address. */
	private leaveScene(): void {
		this.#statesNoScene();
		if (!this.usesExternalData) navigate({ [SCENE_PARAM]: null }, { history: HISTORY.replace });
	}

	#statesNoScene(): void {
		this.activeScene = "";
		this.sceneOptions = new Set();
		this.removeAttribute(SHU_ATTR.SCENE);
	}

	/** The settings element reports which option the reader touched. */
	private onSettingsChange = (change: TPolymorphicOptionChange): void => {
		this.setOption(change as Partial<z.infer<typeof PolymorphicStateSchema>>);
	};
}

defineElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, ShuPolymorphicGraphView);
