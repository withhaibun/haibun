/// <reference path="./three-controls.d.ts" />
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE } from "@haibun/core/lib/domains/domain-definition.js";
import "aframe";
import ForceGraphVR from "3d-force-graph-vr";
import { html, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { REDUCED_MOTION_QUERY } from "../../components/styles.js";
import { SITE_KEY, type GraphModel } from "../../../domains/graph-model.js";
import { omittedOf } from "../../../derivations/graph-model.js";
import { latestStep, readsEveryStatement, statedAboutFirst, visibleGraphLd, type TLatestStep, type TVisibleGraphLd } from "../derivations/summary.js";
import { DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { SCOPE, entryOf } from "../../domains/current-subject.js";
import { formatInstant, readerZone } from "../../derivations/time-format.js";
import type { TGraphFrameLoop, TGraphFrameTime, TGraphRenderer, TSceneCamera } from "../ports.js";
import type { FGInstance, TForcegraphElement, TSceneElement, TSceneRenderer } from "../adapters/force-graph.js";
import { configureLabelFonts, makeTroikaChip, makeTroikaText, spriteVisual, type ChipThree } from "./troika-label.js";
import { FULL_BURN, BREATH_MS } from "../derivations/highlight.js";
import { typeAvatar } from "../derivations/type-avatar.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { PAGE_TERMS, type TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { type GroupKeyMode, groupKeyOf, groupTitles } from "../derivations/grouping.js";
import { linkKey, type KindTiers, type TGraphPreview } from "../derivations/focus-policy.js";
import { withAxioms, type TAxiomOverlay } from "../derivations/axiom-overlay.js";
import { quadsToGanttModel, cascadeReschedule, type TGanttTask, type TStatesOf } from "../derivations/gantt-model.js";
import { availablePaints } from "../derivations/paint-select.js";
import { ganttBarSpan, ganttExtentOf, type GanttTarget } from "../derivations/gantt-layout.js";
import type { Adornment } from "../derivations/graph-layout.js";
import { CameraController } from "../controllers/camera-controller.js";
import { PickController, type TPickThree } from "../controllers/pick-controller.js";
import { GanttOverlay, type GanttThree } from "./gantt-overlay.js";
import { EgoOverlay, type EgoThree } from "./ego-overlay.js";
import { sceneDataHash, visibleGraph, type TSceneData } from "../derivations/scene-data.js";
import { DEFAULT_SPINE_RELATIONS, spineRelationsFrom } from "../derivations/spine-layout.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { RenderContext } from "./render-context.js";
import { SceneController } from "../controllers/scene-controller.js";
import { type RenderType, type TViewForces, buildRenderTypeRegistry } from "./render-type.js";
import { type ViewType, FRAME, VIEW, isLaneView, viewChangeRebuildsNodes } from "../domains/views.js";
import { holdsSchema, isSchemaType, schemaHoverText, schemaTypes } from "../../../derivations/ontology-projection.js";
import {
	actorTypesFor,
	fromActorEdgeLabels,
	ganttTimeFieldsFor,
	getEdgeRelMap,
	hasCatalog,
	relationOfPredicate,
	roleEdgeLabels,
	roleNounFor,
	toActorEdgeLabels,
	validTimeFieldOf,
} from "../../controllers/catalog-controller.js";
import { compositeRenderer, threeRenderer } from "./renderer.js";
import { A11yRenderer, holdRecordSteps } from "./a11y-renderer.js";
import type { TFenceGl } from "../adapters/frame-time.js";
import { ObserverController } from "../../controllers/observer-controller.js";
import { pageAddress } from "../../controllers/hash-controller.js";
import { carriedLabelFont } from "../../controllers/hydration-controller.js";
import { recordViewBlip } from "../../controllers/blip-controller.js";
import { LABEL_FONT_FALLBACKS_RELATIVE, LABEL_FONT_RELATIVE } from "../../../domains/serving.js";
import { resolvePageAsset } from "../../domains/view-script.js";
import { DEFAULT_REGULATION_THRESHOLDS, evaluateRegulation, newRegulationState, recordFrameTime } from "../derivations/regulation.js";
import { GRAPH_DRAWING_BLIP, GRAPH_FRAME_BLIP, GRAPH_REGULATION_BLIP, type TDrawingReason, type TWakeCause } from "../../../domains/graph-blips.js";
import { actorBars, seqLabelOf, seqNodesOf, sequenceExtentOf, type SeqNode } from "../derivations/sequence-model.js";
import { type FGNode, type FGLink, type XYZ, GRAPH_SCENE_EVENT, linkEndId, isPlaced, type TGraphEdgeChosen } from "../domains/graph-types.js";
import { forceLayout, type IGraphLayout } from "../derivations/polymorphic-layout.js";
import { chipTextHeight } from "../derivations/layout-forces.js";
import { paintMarkScene, type ShapeThree } from "./node-shapes.js";
import { PolymorphicFocus, NODE_RENDER_ORDER } from "../controllers/focus-controller.js";
import { EnclosureController, type EnclosureThree, ENCLOSURE_FILL_OPACITY, ENCLOSURE_EDGE_OPACITY, type Obj3D } from "./enclosure.js";
import { presentationForType } from "../derivations/type-presentation.js";
import { EVERY_FRAME, type NodeMark } from "../domains/graph-scene.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { PaneOpenSchema, addsToSelection, type DesiredPane, type TPaneOpen } from "../../derivations/pane-kinds.js";
import { drawCompass } from "./compass.js";
import { INITIAL_PALETTE, scenePalette, type TScenePalette } from "./scene-theme.js";
import { nodeOpens } from "../derivations/node-pane.js";

/**
 * shu-graph-scene: the A-Frame / ForceGraphVR rendering surface, extracted from shu-polymorphic-graph-view so the scene is
 * reusable independent of the data feed and the control bar. It owns the WebGL scene, camera, render loop, node objects,
 * focus/highlight, drag, enclosures, and the gantt/sequence axes, and is driven entirely by inputs pushed from a host:
 *
 *   setModel(model): the quads/clusters to render (the host's time-filtered slice)
 *   setConfig(patch): the layout choices (view type, flatten, grouping, z basis, label-as-z)
 *   setAxioms(overlay): the DL view's axioms on the nodes and edges it draws, or null without them
 *   setTimeCursorValue(ms): the depth-basis cursor (a re-style, not a data change)
 *   setSelectedSubject(id): the highlighted node (pins it, dims the rest)
 *   setPreview(preview): a type hovered in a legend, or nodes a host points at (dims the rest)
 *   scopeToType(type): an embedded schema view: fit around one type's node
 *
 * It emits (bubbles, composed) the constants in GRAPH_SCENE_EVENT. The host (a data-feeding wrapper such as
 * shu-polymorphic-graph-view, or an embedding column) owns fetch/SSE/selection publication and the controls, and forwards
 * those events to the app.
 *
 * Light DOM (createRenderRoot returns this): A-Frame resolves its scene/camera through document.querySelector, which a
 * shadow root would hide: a shadow-mounted scene boots but never attaches its graph.
 */

/** The data the scene renders: the host's time-filtered slice plus the cluster metadata the layout and filter need. */
export interface GraphSceneModel {
	quads: TQuad[];
	visibleQuads: TQuad[];
	clusters: TCluster[];
	knownClusters: Map<string, TCluster>;
	hiddenGraphs: string[];
	/** The predicates whose edges are hidden (the filter's properties group), dropped from the visible model, so every
	 *  medium (WebGL, sequence, still, JSON-LD, the accessible document) reads the same edge set. */
	hiddenPredicates: string[];
	site?: string;
	perTypeLimit: number;
	timeCursor: number | null;
	/** The task states of each subject the host's read of the snapshot states, which a node's mark and a gantt task read. */
	taskStates: TStatesOf;
}

/** The layout choices, owned and persisted by the host, pushed down as a plain object so the scene doesn't hold persisted state. */
export interface GraphSceneConfig {
	viewType: ViewType;
	flatten: boolean;
	grouped: boolean;
	groupBy: GroupKeyMode;
	zBasis: "valid" | "indexed" | "connections";
	labelAsZ: boolean;
	/** Draw text labels on node marks; false collapses chips and tokens to compact coloured markers. */
	nodeLabels: boolean;
	/** Draw predicate labels along edges; false hides them from the canvas. */
	edgeLabels: boolean;
	/** Keep the active (selected) node centred and readable: every selection change and every settle re-frames its
	 *  local context (the node + its 1-hop neighbours), keeping the user's orbit. */
	follow: boolean;
	/** Prune nodes without a visible edge: a visible-model adjustment, so every medium (WebGL, sequence, still,
	 *  JSON-LD, the accessible document) reads the same pruned graph. */
	prune: boolean;
	/** Hold the accessible document open beside the scene. It is always there and always current: a keyboard reader
	 *  tabs into it, and this shows it to everyone else too. */
	readAsDocument: boolean;
}

/** One vertex the host must persist for a gantt-bar reschedule: the vertex to rewrite and its new start and end. */
export interface RescheduleUpdate {
	label: string;
	id: string;
	data: Record<string, string>;
}

/** The graph-scene-changed payload: the control-bar inputs the host renders. */
export interface GraphSceneChangedDetail {
	groupByAxes: string[];
	/** The options the active view forces, so a host offers only the ones this view honours. */
	forces: TViewForces;
	paintOptions: Array<{ id: string; label: string }>;
	counts: { nodes: number; edges: number; relTypes: number; omitted: TCounted; pruned: number };
	latestStep: TLatestStep;
	axisLegend: { from: string; to: string; count: number } | null;
	/** The user's drag-pins (id → [x,y]) so the host can persist them across reloads. */
	pins: Record<string, [number, number]>;
}

/** Empty state schema: the scene doesn't hold persisted state: all inputs are pushed via setModel/setConfig. */
const SceneStateSchema = z.object({});

// The glow the ACTIVE node carries: the node whose column is open, the one being read. Drawn behind the mark, so it
// surrounds a chip and a lane bar alike; its colour cycles through the theme's warm ramp (see polymorphic-highlight).

// three-forcegraph forces link objects to renderOrder 10; draw nodes above that (edges draw behind), labels between.
// The focus subsystem declares NODE_RENDER_ORDER / FOCUS_RENDER_ORDER (it drives the chip pop).
const EDGE_LABEL_RENDER_ORDER = 15;
const EDGE_LABEL_TEXT_HEIGHT = 2; // edge labels' world text height
// A persistent arrowhead on every edge so its direction (source → target) is always clear, not just during a
// transient particle burst. Sized to the chip scale (~3) and placed past the link's midpoint toward the target.
const ARROW_LENGTH = 3.5;
const ARROW_REL_POS = 0.68;
const LINK_OPACITY = 0.55; // resting edge opacity; focus raises incident edges to full and dims the rest (the focus subsystem reads it via the injected line tiers)

// Two debounce tiers, by intent. A data arrival (new/removed nodes streaming in) coalesces into ~half-second clumps:
// one repaint per window, so a steady trickle arrives as occasional batches that settle against the (pinned) existing
// layout: rather than a per-node reheat that keeps the whole graph wiggling. A layout change (flatten / dag / group /
// type-filter) coalesces longer so rapid toggles collapse into ONE transition, then animates as a controlled tween.
const DATA_DEBOUNCE_MS = 500;
const WAKE_LABEL: TWakeCause = "label";
// The scene renders on demand: a discrete change (data, selection, resize, theme) is drawn on the next frame, and then
// the scene idles. A change made between gate ticks is seen by the next tick, which starts the renderer's loop, and the
// renderer draws before the tick after it stops the loop: two ticks draw one frame. A motion (layout settle, tween,
// drag, magnify ease, camera damping) keeps the scene drawing for as long as it moves, and no longer.
const DIRTY_GRACE_FRAMES = 2;
/** How long the ego overlay stays after the pointer leaves its node, chips and spokes. */
const EGO_GRACE_MS = 500;
// The library moves a particle a hundredth of its link each drawn frame, so a particle takes this many frames to cross.
const PARTICLE_CROSSING_FRAMES = 100;
// Cadence for the canvas-geometry wake detector (mouse-pick bounds + viewport aspect watchdog), sampled even when idle.
const CANVAS_GEOMETRY_EVERY = 15;
const LAYOUT_DEBOUNCE_MS = 450;

// The enclosure subsystem declares the enclosure fill/edge/label render orders + heights (it draws the boxes); they're
// re-used here by the gantt axis ruler + the gantt drag ghost (same render layer) and the focus tier consts.
// The slice of A-Frame's bundled THREE that the group enclosures + the gantt overlays drive. Constructed at runtime via the scene's OWN
// THREE instance (AFRAME.THREE), never a separately imported `three`, which would be a second copy whose objects
// the scene can't render. Typed structurally so this view doesn't depend on a three .d.ts.
/** The slices of THREE that the enclosures, a chip, a painted shape, the gantt overlays and a pick construct. */
type ThreeNs = GanttThree & ChipThree & ShapeThree & TPickThree;
const aframeThree = (): ThreeNs | undefined => (globalThis as { AFRAME?: { THREE?: ThreeNs } }).AFRAME?.THREE;

/** The slice of A-Frame's component registry where the scene replaces a component. */
type TAframeComponents = { components: Record<string, { schema: unknown } | undefined>; registerComponent(name: string, definition: { schema: unknown }): void };

/** A-Frame's text component reads its font from a CDN when it draws. Its one user here is the graph library's hover
 *  tooltip, which repeats the name every chip draws, and troika draws every label (SH28), so the component keeps its schema,
 *  which the tooltip's attributes parse against, and doesn't draw. */
function silenceAframeText(): void {
	const aframe = (globalThis as { AFRAME?: TAframeComponents }).AFRAME;
	if (aframe === undefined) throw new Error("shu-graph-scene: A-Frame isn't loaded, so its text component can't be replaced");
	const text = aframe.components.text;
	if (text === undefined) throw new Error("shu-graph-scene: A-Frame doesn't register a text component to replace");
	delete aframe.components.text;
	aframe.registerComponent("text", { schema: text.schema });
}
silenceAframeText();

/** The object the library's A-Frame component sets on its entity each time the library laid out its data. */
const FORCEGRAPH_OBJECT = "forcegraphGroup";

const FOCUS_DIM = 0.25; // dimmed-but-readable: a focused node de-emphasises its surroundings without making them vanish

// Per-kind opacity for each focus tier (see @haibun/shu/graph/focus-policy.ts). Only the line rests below full (LINK_OPACITY); the
// enclosure fill dims to 30% of its own faint resting value rather than to FOCUS_DIM.
const NODE_TIERS: KindTiers = { full: 1, dimmed: FOCUS_DIM, resting: 1 };
const LINE_TIERS: KindTiers = { full: 1, dimmed: FOCUS_DIM, resting: LINK_OPACITY };
const EDGE_LABEL_TIERS: KindTiers = { full: 1, dimmed: FOCUS_DIM, resting: 1 };
const ENCLOSURE_FILL_TIERS: KindTiers = { full: ENCLOSURE_FILL_OPACITY, dimmed: ENCLOSURE_FILL_OPACITY * 0.3, resting: ENCLOSURE_FILL_OPACITY };
const ENCLOSURE_EDGE_TIERS: KindTiers = { full: ENCLOSURE_EDGE_OPACITY, dimmed: FOCUS_DIM, resting: ENCLOSURE_EDGE_OPACITY };
const ENCLOSURE_LABEL_TIERS: KindTiers = { full: 1, dimmed: FOCUS_DIM, resting: 1 };

const DEFAULT_MODEL: GraphSceneModel = {
	quads: [],
	visibleQuads: [],
	clusters: [],
	knownClusters: new Map(),
	hiddenGraphs: [],
	hiddenPredicates: [],
	perTypeLimit: DEFAULT_PER_TYPE_LIMIT,
	timeCursor: null,
	taskStates: new Map(),
};
const DEFAULT_CONFIG: GraphSceneConfig = {
	viewType: VIEW.force,
	flatten: false,
	grouped: false,
	groupBy: "type",
	zBasis: "valid",
	labelAsZ: false,
	nodeLabels: true,
	edgeLabels: true,
	follow: false,
	prune: false,
	readAsDocument: false,
};

export class ShuGraphScene extends ShuElement<typeof SceneStateSchema> {
	readonly #observers = new ObserverController(this);
	readonly #motion = window.matchMedia(REDUCED_MOTION_QUERY);
	/** The scene's engine, frame jobs, layout tween and data pipeline, and the page's clock and frame timing. */
	readonly #parts = new SceneController(() => this.#motion.matches);
	/** The graph as an accessible document, which states what the picture shows of each node. */
	#reading?: A11yRenderer;
	/** The host's time-filtered data slice; replaced whole via setModel. */
	private model: GraphSceneModel = DEFAULT_MODEL;
	/** The host's layout choices; patched via setConfig. */
	private config: GraphSceneConfig = DEFAULT_CONFIG;

	/** How this scene is drawn. The library-backed renderer is built at mount; a caller that shows the graph in
	 *  another medium, a report, a still, a test that reads what was drawn, sets its own before mounting. */
	renderer?: TGraphRenderer;

	/** The ForceGraphVR instance, public so the host can delegate its `graph` accessor 1:1. The renderer displays the graph;
	 *  what remains here is the camera, the controls, and the force simulation (see the plan doc). */
	graph?: FGInstance;
	// Render-on-demand bookkeeping: a monotonic frame counter, the frame up to which a discrete change keeps the scene
	// drawing, and whether the A-Frame render loop is currently paused because motion has ended.
	private rafFrame = 0;
	private dirtyUntilFrame = 0;
	private dirtyCause: TWakeCause = "data"; // what set dirtyUntilFrame, named while its grace lasts
	/** The library's entity once the scene loaded. The library sets its object on the entity once it laid out its first
	 *  data, and until then its engine doesn't hold a layout to tick, so the scene doesn't feed or pace it: a reheat before
	 *  then makes the library's next frame read a layout that doesn't exist. */
	private forcegraphEl?: TForcegraphElement;

	/** Whether the library laid out its first data. */
	private get libraryLaidOut(): boolean {
		return this.forcegraphEl?.getObject3D(FORCEGRAPH_OBJECT) !== undefined;
	}
	private lastBreathAt = 0; // when the active node's glow was last redrawn; the breath runs on BREATH_MS, not on frames
	private regulation = newRegulationState(); // the scene's own regulator of decorative motion, on what a frame takes
	/** Why the scene draws now, since when and which frame, and how many changes woke it since, so each change of reason
	 *  records how long the last one drew. */
	private drawingFor: { reason: TDrawingReason; since: number; frame: number; wakes: number } = { reason: "rest", since: 0, frame: 0, wakes: 0 };

	// Set when the focus (selection/hover) changes or a settle rebuilt the visuals: the render loop keeps drawing until it
	// applies the focus at rest, then clears it. Distinct from dirtyUntilFrame (a fixed grace): a focus may take longer.
	private focusDirty = false;
	private get viewType(): ViewType {
		return this.config.viewType;
	}
	/** THE layout options in force: the reader's choices with the active view's own settled values over them. Every
	 *  consumer reads this rather than `config`, so a view that forces a value settles it once for all of them. */
	private get effective(): GraphSceneConfig {
		return { ...this.config, ...this.renderType.forces };
	}
	private get flatten(): boolean {
		return this.effective.flatten;
	}
	private get labelAsZ(): boolean {
		return this.effective.labelAsZ;
	}
	private get nodeLabels(): boolean {
		return this.effective.nodeLabels;
	}
	private get edgeLabels(): boolean {
		return this.effective.edgeLabels;
	}
	private get groupBy(): GroupKeyMode {
		return this.config.groupBy;
	}

	/** The group-by axes offered: `@type` and the highest-priority actor always, plus each actor predicate that
	 *  appears on a visible node, plus the serving site once the view holds data from MORE than one site (a single-site
	 *  graph doesn't have sites to separate): all derived from the data, so an axis the graph does not carry never shows. */
	private get groupByAxes(): string[] {
		const roleLabels = roleEdgeLabels();
		const present = new Set<string>();
		const sites = new Set<unknown>();
		for (const n of this.visibleModel().nodes)
			if (n.properties) {
				for (const rel of roleLabels) if (n.properties[rel] !== undefined) present.add(rel);
				if (n.properties[SITE_KEY] !== undefined) sites.add(n.properties[SITE_KEY]);
			}
		return ["type", "role", ...roleLabels.filter((rel) => present.has(rel)), ...(sites.size > 1 ? [SITE_KEY] : [])];
	}
	/** Grouping/enclosures only apply when the user turned grouping on AND the active view is NOT a lane view (a lane view
	 *  IS its own grouping: its lanes are the axis; role/type enclosure boxes would overlap the lanes). The
	 *  enclosure controller and the settle-time geometry pass both read this so a lane view never draws boxes. */
	private groupingActive(): boolean {
		return this.effective.grouped;
	}
	/** The colours and the focus text size the scene draws with, as the live theme states them. */
	private palette: TScenePalette = INITIAL_PALETTE;
	/** The DL view's axioms on the nodes and edges the scene draws; null outside the DL view. */
	private axioms: TAxiomOverlay | null = null;
	// The single interface to the live render world, late-bound three.js leaf refs + the shared mutable graph-state
	// collections, behind typed getters read at call time. The component still OWNS the refs/maps (DataPipeline mutates
	// nodeMap); subsystems extracted next read this ONE injected context instead of scattered private-field touches.
	private ctx: RenderContext<FGNode, FGLink> = new RenderContext<FGNode, FGLink>({
		camera: () => this.fgCamera,
		controls: () => this.cameraCtl.controls,
		container: () => this.fgContainer,
		renderer: () => this.fgRenderer,
		canvas: () => this.fgCanvas,
		sceneEl: () => this.fgSceneEl,
		nodeMap: () => this.nodeMap,
		currentLinks: () => this.currentLinks,
		linkMap: () => this.linkMap,
	});
	// The camera controller: the orbit controls, the frame's fit to the column, following, framing and the nudges. Its
	// camera machine owns the arithmetic of every move; both read the render world and the layout through call-time accessors.
	private cameraCtl: CameraController = new CameraController({
		world: this.ctx,
		fitMove: () => this.renderType.fitMove(),
		reframeMode: () => this.renderType.reframeMode(),
		ganttExtent: () => ganttExtentOf(this.ganttTargets.values()),
		sequenceExtent: () => {
			const layout = this.renderType.seqLayout?.();
			return layout === undefined ? null : sequenceExtentOf(layout);
		},
		layoutRests: () => this.#parts.engine.mode === "frozen",
		activeId: () => this.activeSubject,
		follows: () => this.config.follow,
		reducedMotion: this.#parts.reducedMotion,
		project: (id) => this.pick.project(id),
		guide: () => this.querySelector<HTMLElement>("#polymorphic-a11y"),
		sizeRenderer: (w, h) => this.renderer?.size(w, h),
		refreshPickBounds: () => this.pick.refreshBounds(),
		markDirty: (cause, grace) => this.markDirty(cause, grace),
		teardown: (end) => this.autoTeardown(end),
	});
	// The data-flow subsystem: owns the per-id node/link maps + parked positions + the sqrt-age depth scale, and turns
	// the quad model into {nodes, links, freshLinks}. Wired like the camera, constructor-injected accessors read at
	// call time, so a per-repaint-refreshed component field (group anchors, the layout-target caches) is always current.
	// Public so the host delegates its `pipeline` accessor 1:1 (unit tests write pipeline.nodeMap= to feed a node set).
	pipeline = this.#parts.pipeline({
		viewType: () => this.viewType,
		flatten: () => this.flatten,
		// The ONE grouping predicate every consumer reads: a lane view's bars ARE its grouping, so a remembered "grouped"
		// choice must not place its nodes in container cells: that overrides the lane placement and the diagram is lost.
		grouped: () => this.groupingActive(),
		groupBy: () => this.groupBy,
		quads: () => this.model.quads,
		visibleQuads: () => this.model.visibleQuads,
		hiddenGraphs: () => this.model.hiddenGraphs,
		visibleModel: () => this.visibleModel(),
		lastModelHash: () => this.lastModelHash,
		timeCursor: () => this.model.timeCursor, // the pinning-aware cursor the host resolved (a snapshot-pinned view reads its frozen instant)
		zBasis: () => this.config.zBasis,
		relationOf: relationOfPredicate,
		taskStates: () => this.model.taskStates,
		validTimeFieldFor: (type) => validTimeFieldOf(type),
		groupAnchors: () => this.enclosureCtl.anchors,
		groupSizes: () => this.enclosureCtl.sizes,
		setGanttTargets: (t) => {
			this.ganttTargets = t;
		},
		setGanttScale: (s) => {
			this.ganttScale = s;
		},
		setGanttAdornment: (a) => {
			this.ganttAdornment = a;
		},
		setGanttShapeSig: (sig) => this.setGanttShapeSig(sig),
		zFactor: () => this.renderType.zFactor,
		// THE crux: node-z reads the SAME RenderType.lanePlacement the force lane-y reads (layoutForFeed), so the
		// force target and the data-assigned z come from one source and can't diverge mid-settle.
		laneZ: (id) => this.renderType.lanePlacement(id)?.z,
		lanePinXY: (id) => {
			const lp = this.renderType.lanePlacement(id);
			if (!lp) return undefined;
			// A view that lays out in one plane doesn't carry an x in its placement and names the plane it draws on instead.
			const x = lp.x ?? this.renderType.lanePlaneX;
			return x !== undefined ? { x, y: lp.y } : undefined;
		},
		userPinXY: (id) => this.userPins.get(id),
		startNewcomerPop: (n) => this.focusCtl.seedNewcomerPop(n),
	});
	// The focus subsystem: the whole purely-visual dim/highlight + the focus-chip MAGNIFY pop. Wired like the camera:
	// constructor-injected accessors read at call time, so a late-bound graph, a per-repaint nodeMap, or a theme-recoloured
	// colour field is always current; it OWNS the magnify animation state, the component delegates and doesn't read state back.
	// (Named focusCtl, not focus, HTMLElement.focus() is a method on the element.)
	private focusCtl = new PolymorphicFocus({
		decorates: () => this.decorates(),
		focusId: () => this.focusId,
		selectedId: () => this.activeSubject,
		preview: () => this.preview,
		groupOf: (n) => groupKeyOf(n, this.config.groupBy),
		nodeMap: () => this.nodeMap,
		currentLinks: () => this.currentLinks,
		enclosures: () => this.enclosureCtl.enclosures,
		graph: () => this.graph,
		engineFrozen: () => this.#parts.engine.mode === "frozen",
		pinNode: (n) => this.dataPinnedIds.push(n.id),
		worldPerPxAt: (pos) => this.cameraCtl.camera.worldPerPxAt(pos),
		focusEdgeColor: () => this.palette.focusEdge,
		disjointEdgeColor: () => this.palette.disjointEdge,
		edgeLineColor: () => this.palette.edgeLine,
		edgeLabelColor: () => this.palette.edgeLabel,
		edgeLabels: () => this.edgeLabels,
		focusTextPx: () => this.palette.focusTextPx,
		glowRamp: () => this.palette.glowRamp,
		nodeTiers: NODE_TIERS,
		lineTiers: LINE_TIERS,
		edgeLabelTiers: EDGE_LABEL_TIERS,
		enclosureFillTiers: ENCLOSURE_FILL_TIERS,
		enclosureEdgeTiers: ENCLOSURE_EDGE_TIERS,
		enclosureLabelTiers: ENCLOSURE_LABEL_TIERS,
	});
	// The group-enclosure subsystem: the box/border/title meshes + the per-group ring anchors + footprint radii that drive
	// the cohesion force. Wired like the camera, accessors read at call time, so a per-repaint nodeMap or a recoloured
	// label colour is always current; it OWNS the enclosure maps + the shared unit geometries, the component delegates.
	private enclosureCtl = new EnclosureController({
		three: () => aframeThree() as EnclosureThree | undefined,
		nodeMap: () => this.nodeMap,
		groupBy: () => this.groupBy,
		grouped: () => this.groupingActive(), // a lane/2D view (gantt/sequence) suppresses enclosures: its lanes/actors ARE the grouping
		edgeLabelColor: () => this.palette.edgeLabel,
		enclosureParent: () => this.enclosureParent(),
		applyEnclosureFocus: () => this.focusCtl.applyEnclosureFocus(),
	});
	// The render-type subsystem: one RenderType per layout (force, td/lr layered, gantt, sequence), each owning BOTH sides
	// of every layout dispatch (the shared pin placement, mark time, drag mode, z included in the model hash) so the force config and the
	// node placement can't diverge. The registry shares one injected deps (the live gantt target cache) plus the visible
	// model deps (nodes + edges + label resolvers) the sequence and the layered flow read. `renderType` resolves the
	// active one from state.viewType, so switching the view-type select swaps it.
	private renderTypes = buildRenderTypeRegistry(
		{ ganttTarget: (id) => this.ganttTargets.get(id), ganttPlacement: () => ({ scale: this.ganttScale, count: this.ganttTargets.size }) },
		{
			seqNodes: () => this.seqNodes(),
			seqEdges: () => this.visibleModel().edges.map((e) => ({ from: e.from, to: e.to, predicate: e.predicate })),
			seqOptions: () => ({
				labelOf: (participantId) => seqLabelOf(participantId, this.nodeMap.get(participantId), roleNounFor),
				actorEdges: { from: fromActorEdgeLabels(), to: toActorEdgeLabels() },
			}),
			spineRelations: () => (hasCatalog() ? spineRelationsFrom(getEdgeRelMap()) : DEFAULT_SPINE_RELATIONS),
		},
	);
	private get renderType(): RenderType {
		const rt = this.renderTypes.get(this.viewType) ?? this.renderTypes.get(VIEW.force);
		if (!rt) throw new Error("shu-graph-scene: render-type registry is missing the force fallback");
		return rt;
	}
	// Nodes pinned only for the duration of a streamed-data settle so the feed's engine reheat can't move them
	// (visible jitter); released at the next engine stop. Proven in polymorphic-forces.test.ts.
	private dataPinnedIds: string[] = [];
	/** Positions the user pinned by dragging, id → {x,y}. Applied by the data pipeline (userPinXY) so a dragged node returns
	 *  to where it was left after a reload; the host persists these across reloads (a page-wide layout choice). */
	private userPins = new Map<string, { x: number; y: number }>();
	// The per-id node/link maps and parked positions are OWNED by the DataPipeline (its repaint-stable bookkeeping);
	// these getters delegate so the rest of the component reads one source. The pipeline reassigns nodeMap/linkMap
	// each toGraphData, so a getter (not a captured reference) is required.
	private get parkedPositions(): Map<string, { x: number; y: number }> {
		return this.pipeline.parkedPositions;
	}
	/** The nodes the scene draws, by id, by which a host names what the scene draws. */
	get nodeMap(): Map<string, FGNode> {
		return this.pipeline.nodeMap;
	}
	private get linkMap(): Map<string, FGLink> {
		return this.pipeline.linkMap;
	}
	private compassEl: HTMLCanvasElement | null = null;
	private infoEl: HTMLElement | null = null; // hover overlay above the controls: label · type · its time with units
	private currentLinks: FGLink[] = [];
	private repaintTimer?: () => void;
	private layoutTimer?: () => void;
	private lastModelHash?: number;
	/** The hash of the scene's inputs at the last repaint, compared before a model is built (PF31). */
	private lastInputHash?: number;
	// Per-repaint memo of the visible model and its sequence-node projection. The layered/sequence render types cache
	// their layout on the seqNodes() array reference and expect a fresh array only per repaint; seqNodes() built a new
	// array every call, so those caches never hit and the layout was recomputed ~once per node per feed. Cleared at each
	// repaint entry (invalidateModelCache), so the reference is stable within a repaint and fresh across repaints.
	private modelCache?: GraphModel;
	/** The nodes prune took out of the visible model last built. */
	private prunedCount = 0;
	private seqNodesCache?: SeqNode[];
	// The ghost tween of a layout change: each frame the node pins ease from where they were toward where they land.
	// Picking and dragging: which node a press, a click or a projection names, and a node's drag, whose machine holds the
	// pin geometry. After release the dragged node's pin persists until the next layout change re-solves and releases it.
	private pick = new PickController({
		world: this.ctx,
		three: () => aframeThree(),
		drag: {
			hold: () => this.#parts.engine.hold(),
			freeze: () => this.#parts.engine.freeze(),
			dragReschedules: () => this.renderType.dragReschedules,
			updateGhost: (n) => {
				const target = this.ganttTargets.get(n.id);
				if (target !== undefined && this.ganttScale !== undefined) this.ganttOverlay.drawGhost(n, target, this.ganttScale);
			},
			clearGhost: () => this.ganttOverlay.clearGhost(),
			commit: (n) => this.commitGanttDrag(n),
			selectedId: () => this.activeSubject,
			dropDataPin: (id) => {
				this.dataPinnedIds = this.dataPinnedIds.filter((x) => x !== id);
				// Record where the user left it, so a reload can pin it back here (persisted by the host). The pin is read
				// from the drag's own fx/fy, where the pointer left the node, not from x/y, which the engine writes on its
				// next tick and which therefore still holds the pre-drag place when the drop lands between ticks.
				const n = this.nodeMap.get(id);
				const x = n?.fx ?? n?.x;
				const y = n?.fy ?? n?.y;
				if (n && x != null && y != null) {
					this.userPins.set(id, { x, y });
					n.x = x;
					n.y = y;
					this.markShown();
				}
				// Emit at drop so the host persists the pin now: the sole carrier of the pin set to the host.
				this.emitSceneChanged();
			},
		},
		tweening: () => this.#parts.tween.running,
		clicked: (node, e) => {
			this.clearEgoGrace();
			if (this.egoOverlay.isVisible && this.fgCanvas) {
				const rect = this.fgCanvas.getBoundingClientRect();
				const egoNode = this.egoOverlay.pickNeighbour({ x: e.clientX, y: e.clientY }, rect);
				if (egoNode) {
					this.onNodeClick(egoNode, e);
					return;
				}
			}
			if (node) {
				this.onNodeClick(node, e);
			} else if (this.selectedSubject) {
				this.egoOverlay.hide();
				dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([], appAccessLevel()) });
			} else {
				this.egoOverlay.hide();
			}
		},
		hovered: (node, e) => {
			if (this.#parts.engine.mode === "settling") return;
			// A node under the pointer comes before the ego overlay's chips and spokes, which reach off-screen neighbours.
			if (node && isPlaced(node)) {
				if (this.hoverSubject === node.id) return;
				this.clearEgoGrace();
				this.hoverSubject = node.id;
				this.updateHoverInfo(node);
				this.applyFocus();
				this.showEgo(node);
				return;
			}
			const hit = e && this.fgCanvas ? this.egoOverlay.testPointer({ x: e.clientX, y: e.clientY }, this.fgCanvas.getBoundingClientRect()) : undefined;
			if (hit === undefined || hit.kind === "miss") return this.scheduleEgoGrace();
			this.clearEgoGrace();
			// A neighbour's chip or spoke focuses that neighbour through the focus controller, as a hover on it would.
			const neighbour = hit.kind === "center" ? undefined : this.nodeMap.get(hit.neighbourId);
			if (neighbour === undefined || this.hoverSubject === neighbour.id) return;
			this.hoverSubject = neighbour.id;
			this.updateHoverInfo(neighbour);
			this.applyFocus();
		},
		left: () => {
			this.clearEgoGrace();
			this.updateHoverInfo(null);
			this.egoOverlay.hide();
			if (this.hoverSubject) {
				this.hoverSubject = null;
				this.applyFocus();
			}
		},
		markDirty: (cause) => this.markDirty(cause),
		teardown: (end) => this.autoTeardown(end),
	});
	private egoGraceTimer?: () => void;

	private clearEgoGrace(): void {
		if (this.egoGraceTimer !== undefined) {
			this.egoGraceTimer();
			this.egoGraceTimer = undefined;
		}
	}

	/** Shows the ego overlay for `node` on the canvas. */
	private showEgo(node: FGNode & XYZ): void {
		if (this.fgCanvas) this.egoOverlay.show(node, this.nodeMap, this.currentLinks, this.fgCanvas.getBoundingClientRect());
	}

	private scheduleEgoGrace(): void {
		if (this.egoGraceTimer !== undefined) return;
		this.egoGraceTimer = this.#parts.clock.after(EGO_GRACE_MS, () => {
			this.egoGraceTimer = undefined;
			this.egoOverlay.hide();
			if (this.hoverSubject) {
				this.hoverSubject = null;
				this.updateHoverInfo(null);
				this.applyFocus();
			}
		});
	}
	private selectedSubject: string | null = null; // sticky: the current column-view node (via the shared selection system)
	private hoverSubject: string | null = null; // transient: the hovered node
	private preview: TGraphPreview | null = null; // what a preview lights: a type hovered in the filter legend, or nodes a host points at
	// Ontology (T-Box) mode: the view shows the SCHEMA that drives it: the Class + Property hierarchy from
	// getOntologyQuads: instead of the live instance data. While on, the live feeders (refetch/SSE) are suspended so a
	// streamed batch can't clobber the fixed ontology snapshot; toggling off refetches the live graph.
	private fgRenderer?: TSceneRenderer;
	// Public so the host delegates its `fgCamera` accessor 1:1 (tests project through it and wait for it before driving).
	fgCamera?: TSceneCamera;
	private fgCanvas?: HTMLCanvasElement;
	private fgContainer?: HTMLElement;
	private fgSceneEl?: HTMLElement & { emit(name: string, detail?: unknown, bubbles?: boolean): void };
	// Gantt layout: per-node calendar-grid target (subject id → world x/y of the bar CENTRE, plus the bar width = its
	// duration), recomputed in toGraphData when viewType is "gantt". The groupX/groupY forces pull each task to its
	// slot; the node object is a duration bar of width `w`. Non-task nodes don't have an entry.
	// Gantt layout target per task: y = lane (one row each, force-pulled), z = the bar's CENTRE on the linear time
	// axis (data-assigned in toGraphData), zLen = its duration as a z-span (the box depth). Time is the z axis; the
	// camera pivots so z lies flat/horizontal on screen.
	private ganttTargets = new Map<string, GanttTarget>();
	// Calendar scale for the gantt layout: drag maps a node's new x back to a time through this (inverse of timeX).
	private ganttScale: { min: number; span: number } | undefined;
	// The calendar ruler the layout pass produced (baseline z-range + tick marks + baseline y); null off-gantt.
	private ganttAdornment: Adornment = null;
	// three-forcegraph caches each node's 3D object and only rebuilds when the nodeThreeObject accessor reference
	// changes. A node's SHAPE can change without its identity, chip↔gantt-box on a view switch, and a gantt span/
	// duration change resizes every bar (zLen is global, built into the box geometry). recomputeGanttTargets flags the
	// next feed (via setGanttShapeSig, the bar-width fingerprint) to re-bind the accessor: a full node rebuild.
	private nodeRebuildPending = false;
	private ganttShapeSig = "";
	// The gantt calendar ruler and a dragged bar's ghost, parented like the enclosures.
	private ganttOverlay = new GanttOverlay({
		three: () => aframeThree(),
		parent: () => this.enclosureParent(),
		unitEdges: (T) => {
			this.enclosureCtl.ensureUnitBox(T);
			return this.enclosureCtl.unitEdges;
		},
		colors: () => ({ text: this.palette.compass.fg, accent: this.palette.compass.accent }),
	});

	// The virtual ego-neighborhood hover overlay in 3D (WebGL / WebXR).
	private egoOverlay = new EgoOverlay({
		three: () => aframeThree() as EgoThree | undefined,
		parent: () => this.enclosureParent(),
		camera: () => this.fgCamera,
		worldPerPxAt: (pos) => this.cameraCtl.camera.worldPerPxAt(pos),
		shownChanged: () => this.markShown(),
		colors: () => ({ text: this.palette.chipText, accent: this.palette.compass.accent, highlight: this.activeHighlightColor, badge: this.palette.badge }),
		markFor: (n) => this.markFor(n),
		chipLabelOf: (n, m) => this.chipLabelOf(n, m),
		markDirty: (cause) => this.markDirty(cause),
		clock: this.#parts.clock,
	});

	constructor() {
		super(SceneStateSchema, {});
	}

	/** Light DOM: A-Frame element scanners can't reach shadow DOM. */
	createRenderRoot(): HTMLElement {
		return this;
	}

	/** Replace the whole data slice and repaint via the streamed-data path (a trailing coalesce, positions preserved). */
	setModel(model: GraphSceneModel): void {
		this.model = model;
		this.revealEmbedScope();
		this.scheduleData();
	}

	/** The user's drag-pins as a plain record (id → [x,y]) for the host to persist across reloads. */
	getUserPins(): Record<string, [number, number]> {
		const out: Record<string, [number, number]> = {};
		for (const [id, p] of this.userPins) out[id] = [p.x, p.y];
		return out;
	}

	/** Restore the user's drag-pins from a persisted record; the data pipeline applies them (userPinXY) as nodes arrive. */
	setUserPins(pins: Record<string, readonly unknown[]>): void {
		const m = new Map<string, { x: number; y: number }>();
		for (const [id, [x, y]] of Object.entries(pins)) if (typeof x === "number" && typeof y === "number") m.set(id, { x, y });
		this.userPins = m;
		if (this.graph) this.scheduleData();
	}

	/** Patch the layout choices. Owns the reframe + node-rebuild + label decisions a config change entails, then repaints:
	 *  node/depth-label changes rebuild visuals via the data path, edge-label changes re-style in place, and layout changes
	 *  trigger a tweened relayout. */
	setConfig(patch: Partial<GraphSceneConfig>): void {
		const prev = this.config;
		this.config = { ...prev, ...patch };
		// Config seeded before the library laid out its first data: stored only; the first repaint reads it.
		if (!this.libraryLaidOut) {
			this.emitSceneChanged();
			return;
		}
		const nextView = patch.viewType;
		const viewChanged = nextView !== undefined && nextView !== prev.viewType;
		const prevType = viewChanged ? (this.renderTypes.get(prev.viewType) ?? this.renderTypes.get(VIEW.force)) : undefined;
		if (viewChanged) {
			// A view built on ACTORS needs its actors: a hidden actor type leaves the exchange without a participant, so
			// choosing the view reveals them, exactly as it settles the layout options it cannot honour.
			if (this.renderType.needsActors) this.revealActorTypes();
			// The new view may force options the old one honoured (a lane view settles grouping, flatten and label-as-depth),
			// so the enclosures and the chip text both still show the view being left.
			if (this.renderType.forces.grouped === false) this.enclosureCtl.clearEnclosures();
			const nextMode = this.renderType.reframeMode();
			if (prevType && nextMode !== prevType.reframeMode()) this.cameraCtl.camera.queueFrame(nextMode);
			// Crossing a node-shape boundary (chip ↔ gantt bar ↔ sequence activation bar) must rebuild the lib's identity-cached
			// node objects; a force↔td↔lr↔spine switch keeps the chips and must not.
			if (viewChangeRebuildsNodes(prev.viewType, nextView)) this.nodeRebuildPending = true;
			this.graph?.linkWidth((l) => this.renderType.linkWidth(l)).linkCurvature((l) => this.renderType.linkCurvature(l));
		}
		if (patch.follow !== undefined && patch.follow && !prev.follow && this.activeSubject) this.cameraCtl.follow(this.activeSubject); // turning follow on centres the active node at once
		if (patch.readAsDocument !== undefined && patch.readAsDocument !== prev.readAsDocument) this.requestUpdate();
		const zBasisChanged = patch.zBasis !== undefined && patch.zBasis !== prev.zBasis;
		if (zBasisChanged && this.labelAsZ) this.nodeRebuildPending = true;
		const prevLabelAsZ = prevType?.forces.labelAsZ === undefined ? prev.labelAsZ : prevType.forces.labelAsZ;
		const labelAsZChanged = (patch.labelAsZ !== undefined && patch.labelAsZ !== prev.labelAsZ) || (viewChanged && prevLabelAsZ !== this.labelAsZ);
		const nodeLabelsChanged = patch.nodeLabels !== undefined && patch.nodeLabels !== prev.nodeLabels;
		const edgeLabelsChanged = patch.edgeLabels !== undefined && patch.edgeLabels !== prev.edgeLabels;
		if (nodeLabelsChanged || labelAsZChanged) this.nodeRebuildPending = true; // the chip text/geometry changes → re-run the shape factory for every node
		if (edgeLabelsChanged) {
			this.focusCtl.applyFocus();
			this.markDirty(WAKE_LABEL);
		}
		// Tear the boxes down at once when grouping turns off or its axis changes; the next geometry pass draws the new set.
		if ((patch.grouped !== undefined && !this.groupingActive()) || patch.groupBy !== undefined) this.enclosureCtl.clearEnclosures();
		const flattenChanged = patch.flatten !== undefined && patch.flatten !== prev.flatten;
		const groupedChanged = patch.grouped !== undefined && patch.grouped !== prev.grouped;
		const groupByChanged = patch.groupBy !== undefined && patch.groupBy !== prev.groupBy;
		const layoutChanged = viewChanged || flattenChanged || groupedChanged || groupByChanged || zBasisChanged;
		const pruneChanged = patch.prune !== undefined && patch.prune !== prev.prune;
		if (layoutChanged) this.relayout();
		else if (pruneChanged || nodeLabelsChanged || labelAsZChanged) this.scheduleData();
		this.emitSceneChanged();
	}

	override render(): TemplateResult {
		const legend = this.renderType.axisLegend();
		// The orbit compass is a minimal wire XYZ indicator in the upper-left, transparent to pointer events. The axis legend
		// shows only where the layout gives the axes meaning (gantt: x is the time span, y the task rows). The canvas is pinned
		// to the column box and clipped: A-Frame may size its buffer larger, but it never overflows or pushes scrollbars, and
		// the frame loop keeps the buffer and camera matched to this box without stretch or blur. Its stacking is set as well as
		// its position: the VR library treats its scene as fullscreen and gives the canvas a z-index of its own, which painted
		// it over every control on the page, the graph column's own header among them. The guide is visually hidden until a
		// keyboard reader tabs into it or the head's 🧭 opens it, then a readable overlay panel: a focused entry is visible
		// (WCAG focus visible), not clipped away, and both ways in land on one shown state. A reading is a document: its text
		// selects and copies by hand, and each entry is also the way to its node, so it is written as a link is, underlined in
		// the accent. A list's marker is drawn in its left padding, which, sized in em, holds three digits at any size.
		// U-DECISION: the library's fullscreen and VR buttons take the shu icon button's size, in the canvas's lower-right corner,
		// since the library attaches them inside the scene it draws.
		return html`
			<style>
				shu-graph-scene { display: contents; }
				shu-graph-scene #polymorphic-info { position: absolute; bottom: var(--shu-space-5); left: var(--shu-space-5); z-index: 12; max-width: 70%; min-height: 20px; background: var(--shu-bg-elevated); padding: var(--shu-space-3) var(--shu-space-4); border-left: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				shu-graph-scene #polymorphic-info[hidden] { display: none; }
				shu-graph-scene #polymorphic-selection { position: absolute; bottom: var(--shu-space-5); right: calc(var(--shu-icon-btn) + 2 * var(--shu-space-3)); z-index: 12; max-width: 50%; background: var(--shu-bg-elevated); padding: var(--shu-space-2) var(--shu-space-3); border-right: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); }
				shu-graph-scene #polymorphic-selection[hidden] { display: none; }
				shu-graph-scene #polymorphic-compass { position: absolute; top: var(--shu-space-5); left: var(--shu-space-5); width: 72px; height: 72px; z-index: 9; pointer-events: none; opacity: 0.9; }
				shu-graph-scene #polymorphic-axis-legend { position: absolute; top: var(--shu-space-5); right: var(--shu-space-5); z-index: 10; pointer-events: none; background: var(--shu-bg-elevated); padding: var(--shu-space-2) var(--shu-space-4); border-right: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); }
				shu-graph-scene #polymorphic-axis-legend .axis-row { display: flex; gap: var(--shu-space-2); align-items: baseline; }
				shu-graph-scene #polymorphic-axis-legend .axis-key { color: var(--shu-fg-muted); min-width: 3.5em; }
				shu-graph-scene #polymorphic-canvas { position: absolute; inset: 0; overflow: hidden; }
				shu-graph-scene :is(.a-enter-vr, .a-enter-ar) { width: auto; right: var(--shu-space-3); bottom: var(--shu-space-3); }
				shu-graph-scene :is(.a-enter-vr-button, .a-enter-ar-button) { width: var(--shu-icon-btn); height: var(--shu-icon-btn); min-width: 0; min-height: 0; background-size: 80% 80%; border-radius: var(--shu-radius); }
				shu-graph-scene #polymorphic-canvas a-scene, shu-graph-scene #polymorphic-canvas canvas { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; z-index: 0 !important; display: block; }
				shu-graph-scene #polymorphic-a11y { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
				shu-graph-scene #polymorphic-a11y button { user-select: text; background: none; border: 0; padding: 0; margin: 0; font: inherit; text-align: left; color: var(--shu-accent); text-decoration: underline; cursor: pointer; }
				shu-graph-scene #polymorphic-a11y button:hover, shu-graph-scene #polymorphic-a11y button:focus-visible { text-decoration-thickness: 2px; }
				shu-graph-scene #polymorphic-a11y button[aria-current="true"] { font-weight: 600; }
				shu-graph-scene #polymorphic-a11y:focus-within ol > li > button, shu-graph-scene #polymorphic-a11y[data-shown] ol > li > button { display: inline-block; max-width: 100%; vertical-align: bottom; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
				shu-graph-scene #polymorphic-a11y ol { margin: 0; padding-left: 3em; }
				shu-graph-scene #polymorphic-a11y ul { margin: 0 0 var(--shu-space-1); padding-left: var(--shu-space-4); list-style: none; opacity: 0.85; }
				shu-graph-scene #polymorphic-a11y > div > ul { padding-left: 0; opacity: 1; }
				shu-graph-scene #polymorphic-a11y[data-shown] { user-select: text; }
				shu-graph-scene #polymorphic-a11y:focus-within, shu-graph-scene #polymorphic-a11y[data-shown] { width: auto; height: auto; clip-path: none; top: var(--shu-space-5); left: var(--shu-space-5); max-width: 70%; max-height: 80%; overflow: auto; z-index: 13; background: color-mix(in srgb, var(--shu-bg-elevated) 82%, transparent); backdrop-filter: blur(6px); padding: var(--shu-space-3) var(--shu-space-4); user-select: text; border-left: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-size: var(--shu-font-sm); color: var(--shu-fg); }
			</style>
			<div id="polymorphic-info" hidden></div>
			<section id="polymorphic-selection" hidden></section>
			<div id="polymorphic-canvas" data-concern=${SHU_CONCERNS["polymorphic-graph-container"]} aria-hidden="true"></div>
			<nav id="polymorphic-a11y" data-concern=${SHU_CONCERNS["polymorphic-a11y"]} aria-label="graph guide" ?data-shown=${this.config.readAsDocument}></nav>
			<canvas id="polymorphic-compass" aria-hidden="true"></canvas>
			${
				legend
					? html`<div id="polymorphic-axis-legend" data-concern=${SHU_CONCERNS["polymorphic-axis-legend"]}>
							<div class="axis-row"><span class="axis-key">time</span><span>${legend.from} → ${legend.to}</span></div>
							<div class="axis-row"><span class="axis-key">rows</span><span>${legend.count} tasks</span></div>
						</div>`
					: ""
			}
		`;
	}

	protected override async onConnected(): Promise<void> {
		await this.updateComplete;
		// The scene's timers and frames end with it, before the teardowns below release what they read.
		this.#parts.begin();
		this.autoTeardown(() => this.#parts.end());
		this.forcegraphEl = undefined;
		this.infoEl = this.querySelector("#polymorphic-info");
		this.compassEl = this.querySelector<HTMLCanvasElement>("#polymorphic-compass");
		if (this.compassEl) {
			const dpr = window.devicePixelRatio;
			this.compassEl.width = Math.round(72 * dpr);
			this.compassEl.height = Math.round(72 * dpr);
		}

		const container = this.querySelector<HTMLElement>("#polymorphic-canvas");
		if (!container) throw new Error("shu-graph-scene: #polymorphic-canvas not found");

		// A served page reads the label font, and troika's fallback lookup, beside its own bundle, so both carry whatever prefix
		// serves the page and a gateway reaches them on the app. A page that carries a record of actuality, which a site doesn't
		// serve, reads the font it carries.
		configureLabelFonts(
			pageAddress() === undefined ? carriedLabelFont() : { font: resolvePageAsset(LABEL_FONT_RELATIVE), fallbacks: resolvePageAsset(LABEL_FONT_FALLBACKS_RELATIVE) },
		);
		const VR = ForceGraphVR as unknown as new (el: HTMLElement) => FGInstance;
		// The library builds its scene while the canvas holder is out of the page, so A-Frame reads the attributes set here as
		// it attaches the scene.
		const holder = container.parentNode;
		if (!holder) throw new Error("shu-graph-scene: #polymorphic-canvas is detached");
		const following = container.nextSibling;
		container.remove();
		this.graph = new VR(container);
		const scene = container.querySelector<TSceneElement>("a-scene");
		if (!scene) throw new Error("shu-graph-scene: the graph library didn't make an a-scene");
		// A-Frame's loading screen draws on a loop of its own, started on a timer, which would draw after a scene that ends
		// before it loads; the scene draws its own state, so it doesn't show one.
		scene.setAttribute("loading-screen", "enabled: false");
		// The VR lib sets embedded="" (falsy), so A-Frame's own resize() repeatedly sizes the canvas/camera to
		// document.body and clobbers the fit. A truthy value makes A-Frame size to the embedding element instead.
		scene.setAttribute("embedded", "true");
		scene.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["polymorphic-a-scene"]);
		// Plain HTTP (without a secure context, e.g. http://<host>: dev): WebXR and the device sensors can't be granted, so
		// don't offer VR at all: don't show an enter-VR button or an A-Frame "use HTTPS" alert. HTTPS keeps the full XR UI.
		if (!window.isSecureContext) {
			scene.setAttribute("device-orientation-permission-ui", "enabled: false");
			scene.setAttribute("xr-mode-ui", "enabled: false");
		}
		holder.insertBefore(container, following);
		// The gate on the renderer's loop exists from the scene's creation, so a scene that ends before its first frame stops
		// A-Frame's loop as A-Frame installs it, and the end stops the loop before the renderer is released.
		const frameTime = this.#parts.frameTime(() => scene.renderer?.getContext?.() as TFenceGl | undefined, DEFAULT_REGULATION_THRESHOLDS.windowSamples);
		const drawing = this.#parts.frameLoop(scene, () => frameTime.drew());
		this.configureGraph(this.graph);
		// One draw, two media: WebGL shows the graph, the accessible document reads it. The a11y entries drive the same
		// scene entries a pointer does (activate opens, focus highlights), so keyboard and pointer take one path.
		this.#reading = new A11yRenderer({
			region: () => this.querySelector<HTMLElement>("#polymorphic-a11y"),
			bars: () => this.actorBars(),
			labelOf: (n) => this.chipLabelOf(n, this.markFor(n)),
			marks: () => ({ active: this.activeSubject, tierOf: this.focusCtl.tierOf(), pinned: (id) => this.userPins.has(id), ego: this.egoOverlay.shown }),
			groups: () => (this.groupingActive() ? [...groupTitles(this.nodeMap.values(), this.groupBy, roleNounFor).values()] : []),
			onActivate: (id) => this.openNode(id),
			onEdgeActivate: (sourceId, predicate, targetId) => this.onEdgeChosen(sourceId, predicate, targetId),
			onFocus: (id) => this.setHoveredNode(id),
			reschedulable: (n) => this.reschedulable(n),
			onReschedule: (n, deltaMs) => this.rescheduleTask(n, deltaMs),
		});
		this.renderer ??= compositeRenderer(
			threeRenderer(this.graph, (n) => this.nodeObject(n)),
			this.#reading,
		);
		this.renderer.rebuildNodes(); // the node factory reaches the library through the renderer, initially and on every shape change
		this.cameraCtl.fitFrame(container);

		this.autoTeardown(() => {
			drawing.end();
			frameTime.end();
			// The scene's clock cancelled the timers these name, so a scene connected again schedules its own.
			this.repaintTimer = undefined;
			this.layoutTimer = undefined;
			this.cameraCtl.end();
			this.ganttOverlay.dispose();
			this.clearEgoGrace();
			this.egoOverlay.hideImmediate();
			this.enclosureCtl.dispose(); // boxes + the shared unit geometries (the gantt ghost reuses unitEdges but never disposes it)
			// Release the scene's WebGL context deterministically: a context otherwise frees only at GC, and past the
			// browser's concurrent-context cap the OLDEST context is silently lost, closed views must never be able to
			// take a live view's context with them. The renderer exists from the scene's attach, so a scene that ends
			// before it loads releases it too.
			scene.renderer?.dispose?.();
			scene.renderer?.forceContextLoss?.();
			// The ended scene leaves its holder, so the next connect builds a scene of its own in an empty holder.
			container.replaceChildren();
		});

		this.autoListen(scene, "loaded", () => this.onSceneLoaded(scene, container, drawing, frameTime), { once: true });
	}

	/** Hand a node off to its @type presenter for a backend-neutral mark: the single place the calendar placement (the
	 *  bar's span) becomes presenter context. nodeObject paints it, and the reading names it as its chip reads. */
	private markFor(n: FGNode): NodeMark {
		const t = this.renderType.markTime(n.id); // the active view's calendar context for the presenter (a gantt bar's span); undefined → a point-in-time chip
		return presentationForType(n.type).mark(n, t ? { time: t } : {});
	}

	/** Build a node's 3D object: hand the node off to its @type presenter for a backend-neutral mark, then paint it for
	 *  the polymorphic view. The presenter chooses shape/colour/label/role; this view supplies only the medium config. */
	private nodeObject(n: FGNode): unknown {
		const three = aframeThree();
		if (!three) throw new Error("shu-graph-scene: a node's object is built from A-Frame's THREE, which this page doesn't hold");
		const mark = this.markFor(n);
		// The common instance node (a "chip") renders as an SDF glyph-atlas chip (troika), dark text on a solid
		// type-coloured background, all labels sharing one atlas texture and one background geometry, so a node doesn't take
		// a per-node canvas raster + GPU texture upload; a schema Class's square token is a chip too. The gantt box and the
		// ontology lozenge are painted, the box carrying its troika label as a child. The billboard frame job keeps every
		// label facing the camera. fontSize is the WORLD text height (chipTextHeight).
		// "Label as z factor" labels each chip with the value that places its depth: the date under a time basis, the
		// connection count under connections, so the z factor reads straight off the graph. Off (or without a value), the usual label.
		const chipLabel = this.chipLabelOf(n, mark);
		// Every mark is built highlight-capable and the FOCUS pass glows the active node (visual.setHighlighted), so
		// the highlight follows the selection without rebuilding a single object. A drag-pin doesn't carry a highlight: a
		// pin is a position the reader chose, not a state to advertise, and the pin set persists across queries, so
		// highlighting pins would mark nodes unrelated to what is being read.
		const visual =
			mark.kind === "chip" || mark.kind === "square"
				? makeTroikaChip(chipLabel, mark.color, three, {
						fontSize: chipTextHeight(mark),
						renderOrder: NODE_RENDER_ORDER,
						textColor: this.palette.chipText,
						borderColor: this.palette.nodeBorder,
						badge: this.palette.badge,
						highlightColor: this.activeHighlightColor,
						avatar: typeAvatar(mark.type),
						showLabel: this.nodeLabels,
						laidOut: () => this.markDirty(WAKE_LABEL),
					})
				: spriteVisual(
						paintMarkScene(mark, {
							three,
							makeLabel: (text, h, color, anchor) =>
								makeTroikaText(text, { fontSize: h, color, renderOrder: NODE_RENDER_ORDER, anchor, emphasis: false, laidOut: () => this.markDirty(WAKE_LABEL) }),
							textColor: this.palette.chipText, // on a chip: dark on the light type colour
							sceneTextColor: this.palette.sceneText, // off a chip (box label): foreground on the scene bg
							borderColor: this.palette.nodeBorder,
							fontFamily: this.palette.fontFamily,
							renderOrder: NODE_RENDER_ORDER,
							showLabel: this.nodeLabels,
							headerLabel: this.renderType.capsNodeLabels,
						}),
						{ three, color: this.activeHighlightColor, renderOrder: NODE_RENDER_ORDER - 1 },
					);
		const obj = visual.object;
		n.__visual = visual;
		visual.setHighlighted(n.id === this.activeSubject, FULL_BURN); // a rebuilt object re-wears the glow if it is the active node
		n.__baseScale = { x: obj.scale.x, y: obj.scale.y };
		n.__k = 1;
		// A visual built after the focus was applied wears it from the next pass at rest, however late the library builds it.
		if (this.hoverSubject || this.selectedSubject) this.requestFocusAtRest();
		return obj;
	}

	/** What a node's chip reads: the value that places its depth where chips are labelled by it, else its mark's label. */
	private chipLabelOf(n: FGNode, mark: NodeMark): string {
		const label = (this.labelAsZ ? this.zFactor(n).chip : undefined) ?? mark.label;
		return withAxioms(label, this.axioms?.nodes.get(n.id));
	}

	/** What an edge's label reads: its predicate, and the axioms of its property in the DL view. */
	private edgeLabelOf(l: FGLink): string {
		return withAxioms(l.predicate, this.axioms?.edges.get(linkKey(l)));
	}

	/** The DL view's axioms on the nodes and edges the scene draws, or null to draw them without. The chips and the edge
	 *  labels read them, so the same nodes and edges stay in place and only their text changes. */
	setAxioms(axioms: TAxiomOverlay | null): void {
		this.axioms = axioms;
		for (const l of this.currentLinks) if (l.__label) l.__label.text = this.edgeLabelOf(l);
		this.nodeRebuildPending = true; // the chip text changes → re-run the shape factory for every node
		this.scheduleData();
	}

	/** Whether what the scene shows still changes: something moves or is drawn, a repaint or a relayout is scheduled, the
	 *  camera hasn't rested, a newcomer's welcome is still to end, or a chip's text is still to land. */
	private changing(reason: TDrawingReason): boolean {
		if (reason !== "rest" || this.repaintTimer !== undefined || this.layoutTimer !== undefined || this.cameraCtl.pending || this.focusCtl.welcoming > 0) return true;
		for (const n of this.nodeMap.values()) if (n.__visual?.layingOut) return true;
		return false;
	}

	/** Orient the node visuals to face the camera (each visual billboards itself: a troika chip group turns, a native
	 *  sprite is a no-op). Runs every frame (without a camera-turn guard): troika builds a chip's geometry on a LATER frame than
	 *  its graphData feed, so a guarded pass would leave a just-built chip in its default orientation until the next camera
	 *  turn: the tilted-label bug. The work is one in-place quaternion copy per chip (without an allocation: the earlier drag lag
	 *  was a per-frame ALLOCATION here, since removed); nodeMap is the live set, so a separate registry doesn't leak. */
	private billboardLabels(): void {
		const q = this.fgCamera?.quaternion;
		if (!q) return;
		for (const n of this.nodeMap.values()) n.__visual?.faceCamera(q);
		for (const l of this.currentLinks) l.__label?.faceCamera(q);
		for (const label of this.enclosureCtl.labels()) label.faceCamera(q);
		for (const label of this.ganttOverlay.labels()) label.faceCamera(q);
		for (const label of this.egoOverlay.labels()) label.faceCamera(q);
	}

	private configureGraph(g: FGInstance): void {
		g.nodeLabel((n) => n.name)
			// The lib derives line opacity from the global linkOpacity × the colour's alpha and pools materials by
			// colour: so focus dim/highlight is carried ENTIRELY in the rgba the accessor returns (see lineRgbaFor). Global
			// opacity is 1 so the per-edge alpha is the sole driver; re-calling linkColor on focus change re-pools
			// without rebuilding objects or reheating the layout. It doesn't hold mesh handles or clone a material per link.
			.linkColor((l) => this.focusCtl.lineRgbaFor(l))
			.linkOpacity(1)
			.linkWidth((l) => this.renderType.linkWidth(l))
			.linkCurvature((l) => this.renderType.linkCurvature(l))
			.linkDirectionalParticleWidth(1.8)
			.linkDirectionalParticleColor(() => this.palette.particle)
			// A persistent arrowhead marks each edge's direction; its colour comes from lineRgbaFor so it dims/highlights with
			// the line under focus (re-pooled alongside linkColor in applyFocus).
			.linkDirectionalArrowLength(ARROW_LENGTH)
			.linkDirectionalArrowRelPos(ARROW_REL_POS)
			.linkDirectionalArrowColor((l) => this.focusCtl.lineRgbaFor(l))
			.linkThreeObjectExtend(true)
			.linkThreeObject((l) => {
				const label = makeTroikaText(this.edgeLabelOf(l), {
					fontSize: EDGE_LABEL_TEXT_HEIGHT,
					color: this.palette.edgeLabel,
					renderOrder: EDGE_LABEL_RENDER_ORDER,
					anchor: { x: "center", y: "middle" },
					emphasis: false,
					laidOut: () => this.markDirty(WAKE_LABEL),
				});
				if (!this.edgeLabels) label.opacity = 0;
				l.__label = label;
				return label.object;
			})
			.linkPositionUpdate((obj, { start, end }, link) => {
				const sprite = obj as Obj3D;
				// The lib sets the link GROUP's renderOrder to 10, and three.js uses a group's renderOrder as the
				// children's groupOrder, the PRIMARY sort key, so links would always paint over the node chips
				// (groupOrder 0) whatever the sprites' own flags state. Zero it; the secondary renderOrder then
				// layers line (0) → edge label (15) → node chip (20), back to front.
				if (sprite.parent && sprite.parent.renderOrder !== 0) sprite.parent.renderOrder = 0;
				const mid = link.__curve ? link.__curve.getPoint(0.5) : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: (start.z + end.z) / 2 };
				sprite.position.set(mid.x, mid.y, mid.z);
			})
			.onEngineStop(() => {
				const cameToRest = this.#parts.engine.engineStopped(); // the governor records that the engine rests
				this.cameraCtl.keepFitted(this.#parts.tween.running); // the load-time fit holds until the reader takes the camera
				// Release the temporary data-feed pins now the settle has come to rest: existing nodes held still
				// through the reheat (without jitter), and the resting layout is not left permanently frozen.
				for (const id of this.dataPinnedIds) {
					const n = this.nodeMap.get(id);
					if (n) {
						n.fx = undefined;
						n.fy = undefined;
					}
				}
				this.dataPinnedIds = [];
				// Re-assert an active focus at rest: a focus applied DURING the settle is skipped by the focus controller's
				// settle guard (dimming an under-converged layout would pin it mid-motion), so the resting frame applies it.
				// Only a stop that ended motion: applying the focus re-pools linkColor, which restarts the lib's countdown
				// and reports another stop at rest, and re-asserting on that stop would keep the scene drawing.
				if (cameToRest && (this.hoverSubject || this.selectedSubject)) this.requestFocusAtRest();
				// After a data settle (not a layout solve: those tween independently), draw enclosures and run the settle
				// hook (queued re-aim + gantt ruler) on the frame the nodes came to rest, not while they were still moving.
				if (!this.#parts.tween.running) {
					if (this.groupingActive()) this.#parts.clock.frame(() => this.enclosureCtl.updateEnclosureGeometry());
					this.onLayoutSettled();
				}
			})
			.showNavInfo(false) // its "Mouse drag: look" text describes the controls this replaced
			.numDimensions(2) // matches the scene's own 2D placement; the lib sim doesn't have forces, so it never sets positions
			.warmupTicks(0) // the digest doesn't block the main thread synchronously, placement already ran (layoutForFeed)
			.cooldownTicks(120)
			// Node clicks and hovers are handled by the scene's canvas listeners via pickNodeAt (the same authoritative
			// press-time and move-time pick the drag uses), NOT the lib's onNodeClick or onNodeHover: that raycaster
			// fires unreliably (and doesn't sync world matrices of custom chips). One reliable pick, without a capture flag.
			// An edge under the pointer states what is behind it, under the guards a node's hover takes; choosing one is the
			// host's to act on, as a host shows the lines that state it.
			.onLinkHover((l) => {
				if (this.#parts.tween.running || this.pick.drag.dragging || !this.pick.pointerOver || this.#parts.engine.mode === "settling") return;
				this.showInfo(l === null ? null : this.linkInfo(l));
			})
			.onLinkClick((l) => this.onEdgeChosen(linkEndId(l.source), l.predicate, linkEndId(l.target)));
	}

	private onEdgeChosen(sourceId: string, predicate: string, targetId: string): void {
		const source = this.nodeMap.get(sourceId);
		if (source === undefined) throw new Error(`the chosen edge ${linkKey({ source: sourceId, target: targetId, predicate })} references a source node absent from the graph`);
		const detail: TGraphEdgeChosen = { key: linkKey({ source: sourceId, target: targetId, predicate }), predicate, declaredBy: source.type };
		this.dispatchEvent(new CustomEvent<TGraphEdgeChosen>(GRAPH_SCENE_EVENT.EDGE_CHOSEN, { detail, bubbles: true, composed: true }));
	}

	/**
	 * The scene's own placement for this feed. A fresh layout each time, because d3 caches each force's accessor at
	 * initialize: the anchors and lane targets refresh only through re-registration. z is assigned from data in
	 * toGraphData: the time axis in gantt, the recorded-time depth otherwise.
	 */
	private layoutForFeed(): IGraphLayout {
		return forceLayout({
			grouped: this.groupingActive(),
			suppressesGrouping: this.renderType.suppressesGrouping, // a lane view owns positions, so the link springs relax
			groupBy: this.groupBy,
			anchors: this.enclosureCtl.anchors,
			nodeMap: this.nodeMap,
			lanePlacement: (id) => this.renderType.lanePlacement(id),
		});
	}

	/**
	 * Remove the library simulation's forces, so its ticks only move sprites: a pinned node tracks its pin, an unpinned
	 * one doesn't have velocity and stays put. The layout places the nodes before the feed (layoutForFeed), never the
	 * library: which is what lets any renderer display the same positions.
	 */
	private removeLibraryForces(): void {
		for (const name of ["link", "charge", "center"]) this.graph?.d3Force(name, null);
	}

	/** What a node's depth encodes, in one place so the hover overlay and the "label as z factor" chip can't disagree:
	 *  under the connections basis its degree; otherwise its time, labelled by the FIELD __t came from (dateReceived,
	 *  dateModified, generatedAtTime). `display` is the full hover form; `chip` is the compact chip form (undefined = fall
	 *  back to the name). */
	private zFactor(n: FGNode): { display: string; chip: string | undefined } {
		if (this.config.zBasis === "connections") {
			// The pipeline counts a node's degree on the feed under this basis; a node built before that feed shows its name.
			if (n.__degree === undefined) return { display: "connections aren't counted yet", chip: undefined };
			return { display: `${n.__degree} connections`, chip: `${n.__degree}` };
		}
		// The pipeline sets the time and the field it came from together, from the same subject time.
		if (n.__t === undefined || n.__tField === undefined) return { display: "time isn't recorded", chip: undefined };
		const date = formatInstant(new Date(n.__t).toISOString(), new Date(), readerZone());
		return { display: `${n.__tField} ${date}`, chip: date };
	}

	/** Essentials for the node under the pointer, overlaid above the controls: its label · its type · what its depth encodes. */
	private updateHoverInfo(n: FGNode | null): void {
		if (!n || n.isCluster) return this.showInfo(null);
		// Ontology terms are timeless, so the z/time factor is meaningless for them: show the vocabulary that declares a Property
		// (haibun's own vs a standard's prefix) and whether the type's data uses it, in place of the time.
		this.showInfo(isSchemaType(n.type) ? schemaHoverText(n) : `${n.name} · ${n.type} · ${this.zFactor(n).display}`);
	}

	/** An edge as a hover states it: its ends and its predicate. */
	private linkInfo(l: FGLink): string {
		const nameOf = (end: string | FGNode): string => this.nodeMap.get(linkEndId(end))?.name ?? linkEndId(end);
		return `${nameOf(l.source)} ${l.predicate} ${nameOf(l.target)}`;
	}

	/** Shows `text` overlaid above the controls, or hides the overlay. */
	private showInfo(text: string | null): void {
		const el = this.infoEl;
		if (!el) return;
		el.hidden = text === null;
		if (text !== null) el.textContent = text;
	}

	/** Re-bind the node-three-object accessor with a fresh reference so three-forcegraph drops its cached __threeObj and
	 *  rebuilds EVERY node object on the next graphData feed: the only way the lib re-runs the shape factory for nodes
	 *  it already holds. Called when a node's shape changed without its identity (see nodeRebuildPending). */
	private forceNodeObjectRebuild(): void {
		this.renderer?.rebuildNodes();
		this.nodeRebuildPending = false;
	}

	/** Record the gantt bar-width fingerprint; a change (span/duration/task-set) means every box must be rebuilt. */
	private setGanttShapeSig(sig: string): void {
		if (sig === this.ganttShapeSig) return;
		this.ganttShapeSig = sig;
		this.nodeRebuildPending = true;
	}

	/** A gantt bar dragged along the time axis: map its new centre z back to a start/end (preserving its duration), then
	 *  reschedule it by the difference. No-op outside gantt or for a node that isn't a placed task. */
	private commitGanttDrag(node: FGNode): void {
		const target = this.ganttTargets.get(node.id);
		const scale = this.ganttScale;
		if (!this.renderType.dragReschedules || !target || !scale || node.z === undefined || node.isCluster) return;
		const dragged = this.ganttTasks().find((t) => t.id === node.id);
		if (!dragged) return;
		// Time is the z axis: the dropped bar's new centre z maps back to its start (ganttBarSpan is the 1D inverse). The
		// drag sets node.z directly (the 2D sim ignores fz), so read z: the bar's actual rendered position.
		this.rescheduleTask(node, ganttBarSpan(node.z, target.zLen, scale).start - dragged.start);
	}

	/** The gantt tasks of the quads the scene renders, with the task states the host read. */
	private ganttTasks(): TGanttTask[] {
		return quadsToGanttModel(this.pipeline.renderableQuads(), relationOfPredicate, this.model.taskStates).tasks;
	}

	/** Whether `node` is a task the gantt view places, which a drag or the reading's controls reschedule. */
	private reschedulable(node: FGNode): boolean {
		return this.renderType.dragReschedules && !node.isCluster && this.ganttTargets.has(node.id);
	}

	/** Moves task `node`'s start and end by `deltaMs`, and every task that depends on it by the same difference, since a dependent
	 *  can't precede the task it waits on, and emits the reschedule for the host to write through each record's `edit` link. A pointer
	 *  drag and the reading's controls both reschedule through this. */
	private rescheduleTask(node: FGNode, deltaMs: number): void {
		const shifted = cascadeReschedule(node.id, deltaMs, this.ganttTasks());
		const updates: RescheduleUpdate[] = [...shifted].map(([id, { start, end }]) => {
			const found = this.nodeMap.get(id);
			const taskType = found === undefined ? node.type : found.type;
			const { startField, endField } = ganttTimeFieldsFor(taskType);
			return { label: taskType, id, data: { [startField]: new Date(start).toISOString(), ...(endField === undefined ? {} : { [endField]: new Date(end).toISOString() }) } };
		});
		if (updates.length === 0) return;
		// The host persists each vertex + refetches, then calls flushRepaint() so the rescheduled bars redraw at once.
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.RESCHEDULE_REQUEST, { detail: { updates }, bubbles: true, composed: true }));
	}

	/** Cancel the queued streamed-data repaint and repaint now: the host calls this after a reschedule's refetch lands so
	 *  the rescheduled bars and their edges redraw immediately rather than after the trailing coalesce. */
	flushRepaint(): void {
		if (this.repaintTimer !== undefined) {
			this.repaintTimer();
			this.repaintTimer = undefined;
		}
		this.repaint();
	}

	private onSceneLoaded(scene: TSceneElement, container: HTMLElement, drawing: TGraphFrameLoop, frameTime: TGraphFrameTime): void {
		// Attach the governor to the INNER three-forcegraph instance: its pacing props apply synchronously, where the VR
		// wrapper forwards them through two debounced digests (a cooldown set from inside the engine's stop callback would
		// land frames late and the engine would re-stop on the stale value).
		const fgEl = scene.querySelector("[forcegraph]") as TForcegraphElement | null;
		const inner = fgEl?.components?.forcegraph?.forceGraph;
		if (!fgEl || !inner) throw new Error("shu-graph-scene: inner forcegraph instance unavailable at scene load");
		this.#parts.engine.attach(inner);
		this.forcegraphEl = fgEl;
		// Named after load, since A-Frame may swap in its own camera entity during scene init.
		const camera = scene.querySelector("[camera]");
		camera?.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["polymorphic-main-cam"]);
		this.cameraCtl.attach(scene);
		this.startFrameLoop(scene, drawing, frameTime);
		this.removeLibraryForces();
		this.applyTheme();
		// Own the size end-to-end: the lib's wrapper frame (fitGraphFrame) plus the drawing buffer + camera. A genuine
		// resize takes the fov-preserving path (onContainerResize); the rAF watchdog re-asserts aspect-only
		// (syncViewport) so an A-Frame body-sized resize can't persist OR slip in a zoom.
		this.fgRenderer = scene.renderer;
		this.fgCamera = scene.camera;
		this.fgCanvas = container.querySelector("canvas") ?? undefined;
		this.fgContainer = container;
		this.fgSceneEl = scene;
		if (this.fgCanvas === undefined) throw new Error("shu-graph-scene: the scene lacks the canvas a pick reads");
		this.pick.attach(scene, this.fgCanvas);
		this.cameraCtl.fitFrame(container);
		this.cameraCtl.camera.onContainerResize();
		this.#observers.resizes(container, () => {
			this.markDirty("resize"); // a paused scene must wake to re-fit and redraw on a container resize
			this.cameraCtl.fitFrame(container);
			this.cameraCtl.camera.onContainerResize();
		});
		// Re-theme when the OS colour scheme flips (auto mode) or the user picks a theme (data-theme on <html>).
		this.#observers.mediaChanges("(prefers-color-scheme: dark)", () => this.applyTheme());
		this.#observers.attributes(document.documentElement, ["data-theme"], false, () => this.applyTheme());
		// An overlay declaring that it covers the views: a framing aims clear of it while it is there, and back over the
		// whole canvas once it goes.
		this.#observers.attributes(document.body, [SHU_ATTR.DATA_COVERS_VIEWS], true, () => this.cameraCtl.coverChanged());
	}

	/**
	 * The lib wraps the scene in its own position:relative div sized by its width/height props, which DEFAULT TO
	 * WINDOW SIZE: the scene then displays at that size regardless of the column (the measured stretch/blur).
	 * Keep that frame matched to the column via the lib's own width()/height() API.
	 */
	/**
	 * Light geometry watchdog, sampled every 15 frames from the rAF tick (per-frame layout reads would force a
	 * synchronous layout flush 60×/s for the component's lifetime). Re-asserts the buffer size aspect-only via
	 * syncViewport (an A-Frame body-sized resize must not persist), NEVER the fov-preserving resize path, so it
	 * cannot rescale the graph, and refreshes the cursor's cached pick bounds when the canvas merely MOVES, strip
	 * scrolled sideways, a column opened/closed, the actions bar, which doesn't fire ResizeObserver (size
	 * unchanged) or A-Frame's window listeners (inner scroller). Integer-pixel comparison so subpixel layout jitter
	 * doesn't refresh in a loop. Real container resizes are handled immediately by the ResizeObserver (the fov path).
	 */
	private checkCanvasGeometry(): void {
		this.cameraCtl.camera.syncViewport();
		// What the canvas shows is the same wherever it is on the page, so a move only refreshes the pick bounds, and a scene
		// at rest stays at rest; a changed size is drawn again at its new aspect.
		if (this.pick.canvasResized()) this.markDirty("resize");
	}

	/** Draws the orbit compass from the live camera's orientation, in the theme's colours. */
	private drawCompass(): void {
		drawCompass(this.compassEl, this.ctx.camera?.matrixWorld?.elements, this.palette.compass);
	}

	/** Pull the scene background + edge colours from the live theme tokens. */
	private applyTheme(): void {
		this.palette = scenePalette(this);
		this.graph?.backgroundColor(this.palette.background);
		this.graph?.linkColor((l) => this.focusCtl.lineRgbaFor(l)); // re-pool line materials under the new theme colours
		this.graph?.linkDirectionalArrowColor((l) => this.focusCtl.lineRgbaFor(l)); // arrows follow the same line rgba
		// Labels keep their construction-time colour; recolour them in place: a graphData re-feed would
		// reheat the layout (and the unchanged-model skip would suppress it anyway, leaving labels bg-on-bg).
		for (const l of this.currentLinks) if (l.__label) l.__label.color = this.palette.edgeLabel;
		this.enclosureCtl.recolorLabels(this.palette.edgeLabel);
		if (this.focusId) this.applyFocus(); // re-assert focus colours under the new theme
		this.egoOverlay.restyle();
		// U-DECISION: a theme change rebuilds every node's object with the new palette, since a painted mark's canvas holds its
		// colours and typeface. The feed holds each placed node where it is, so a rebuild doesn't move the layout.
		if (this.graph !== undefined && this.nodeMap.size > 0) {
			this.nodeRebuildPending = true;
			this.scheduleData();
		}
		this.updateLaneAxis(); // the calendar ruler is drawn again in the new palette
		this.markDirty("theme");
	}

	/** Wake the on-demand render loop for the next `grace` gate ticks, so a discrete change (data, selection, resize,
	 *  theme) is drawn rather than slept through, and name what woke it. A motion keeps the scene drawing on its own
	 *  (see `drawingReason`). */
	private markDirty(cause: TWakeCause, grace?: number): void {
		this.drawingFor.wakes++;
		this.#reading?.busy(true); // a reader waiting for the rest after a change waits for the change to be drawn
		// A discrete change that doesn't name its own grace holds the loop for the frames a plain repaint takes.
		const until = this.rafFrame + (grace === undefined ? DIRTY_GRACE_FRAMES : grace);
		if (until < this.dirtyUntilFrame) return;
		this.dirtyUntilFrame = until;
		this.dirtyCause = cause;
	}

	/** Request that the render loop (re)apply the active focus once the layout is at rest and the node visuals exist.
	 *  `focusDirty` keeps the loop awake until a frozen frame applies it. A node whose visual the library builds after
	 *  that requests it again as it is built (`nodeObject`), so a visual isn't left unfocused. */
	private requestFocusAtRest(): void {
		this.focusDirty = true;
		this.markDirty("focus");
	}

	/** Apply the focus, and have the breath take the glows it set on the next tick, so a change of focus is drawn with its
	 *  glow in one wake rather than a second one a beat later. */
	private applyFocus(): void {
		this.focusCtl.applyFocus();
		this.markShown();
		this.lastBreathAt = 0;
	}

	/** States what the picture shows of the nodes in both media: the reading's marks, and the steps of the selected record beside
	 *  the picture, which the reading's line of the active node holds too. */
	// U-DECISION: a visual selection shows the selected record's steps in a panel at the canvas's lower right, through the same
	// holder the reading's active line uses, so the pointer and the keyboard reach the same steps of the same record.
	private markShown(): void {
		this.#reading?.mark();
		this.showSelection();
	}

	/** Shows the steps of the selected record beside the picture, or hides the panel where the selection isn't a record it draws. */
	private showSelection(): void {
		const region = this.querySelector<HTMLElement>("#polymorphic-selection");
		if (region === null) return;
		const active = this.activeSubject === null ? undefined : this.nodeMap.get(this.activeSubject);
		const record = active === undefined || active.isCluster ? undefined : active;
		region.hidden = record === undefined;
		region.setAttribute(SHU_ATTR.ARIA_LABEL, record === undefined ? "" : `the steps of ${record.name}`);
		holdRecordSteps(region, record);
	}

	/**
	 * Re-assert the focus on the nodes now staged.
	 *
	 * Requested of the render loop for the moment the layout comes to rest, and applied outright as well: a loop that is
	 * paused, or an engine frozen at rest, never reaches that moment, and the nodes a feed just staged would stay lit
	 * and the nodes around the selected one wouldn't dim. Every caller that changes what is focused, or what is there to
	 * focus, calls this.
	 */
	private reassertFocus(): void {
		this.requestFocusAtRest();
		this.applyFocus();
	}

	/** One measured frame time: recorded for actuality, kept in the window, and evaluated against the breath's limit.
	 *  A signal is acted on here (the next beat holds or breathes) and recorded, so actuality can observe the regulation
	 *  and the time behind it. */
	private regulate(timeMs: number, now: number, drew: { calls: number }): void {
		recordFrameTime(this.regulation, timeMs, DEFAULT_REGULATION_THRESHOLDS.windowSamples);
		recordViewBlip(this, GRAPH_FRAME_BLIP, timeMs, { drawCalls: drew.calls, nodes: this.nodeMap.size });
		const signal = evaluateRegulation(this.regulation, DEFAULT_REGULATION_THRESHOLDS, now);
		if (!signal) return;
		recordViewBlip(this, GRAPH_REGULATION_BLIP, signal.frameTimeMs, { signal: signal.kind, share: signal.share });
		this.lastBreathAt = 0; // the next tick redraws the glow in its new state
	}

	/** Why the gate draws on tick `frame`: a motion in progress (a drag, a tween, the engine settling, a magnify easing),
	 *  a focus still to apply, or a discrete change within its grace, named by its cause. Rest where these don't hold, so a
	 *  scene draws only while something it shows changes. */
	private drawingReason(frame: number): TDrawingReason {
		if (this.pick.drag.dragging) return "drag";
		if (this.#parts.tween.running) return "tween";
		if (this.#parts.engine.mode !== "frozen") return "settle";
		if (this.focusCtl.magnifying) return "magnify";
		if (this.focusDirty) return "focus";
		if (this.egoOverlay.fading) return "ego";
		return frame < this.dirtyUntilFrame ? this.dirtyCause : "rest";
	}

	/** Record how long the last reason to draw lasted when the reason changes, so a page's drawing time divides by reason. */
	private drawFor(reason: TDrawingReason, now: number): void {
		const was = this.drawingFor;
		if (reason === was.reason) return;
		recordViewBlip(this, GRAPH_DRAWING_BLIP, now - was.since, { reason, was: was.reason, frames: this.rafFrame - was.frame, wakes: was.wakes });
		this.drawingFor = { reason, since: now, frame: this.rafFrame, wakes: 0 };
	}

	/** Start the scene's frame loop: the frame jobs, and the gate that draws while something moves and rests otherwise. */
	private startFrameLoop(scene: TSceneElement, drawing: TGraphFrameLoop, frameTime: TGraphFrameTime): void {
		// The frame's jobs, declared with their cadences in one place (see FrameScheduler).
		this.#parts.frame.add("controls", () => this.cameraCtl.update(), EVERY_FRAME);
		this.#parts.frame.add("compass", () => this.drawCompass(), 2);
		this.#parts.frame.add("retarget-magnify", () => this.focusCtl.retargetMagnify(), 15);
		this.#parts.frame.add("magnify", () => this.focusCtl.updateMagnify(), EVERY_FRAME);

		this.#parts.frame.add("ego", () => this.egoOverlay.tick(), EVERY_FRAME);
		this.#parts.frame.add("billboard", () => this.billboardLabels(), EVERY_FRAME); // troika labels are meshes, orient them to the camera each frame
		this.#parts.frame.add("layout-tween", () => this.updateLayoutTween(), EVERY_FRAME);
		// Track the group containers on a throttled cadence WHILE the layout is settling, so they form and follow the
		// nodes instead of popping in only at full stop (a large graph's settle is otherwise a long wait). Nodes are
		// anchor-seeded with real positions from the first frame, so the frames don't flash at z=0; the final
		// draw still lands on onEngineStop. Skipped once frozen, while a node is being dragged (the drag owns the pins),
		// and when grouping is off.
		this.#parts.frame.add(
			"enclosure-track",
			() => {
				if (this.groupingActive() && this.#parts.engine.mode !== "frozen" && !this.pick.drag.dragging) this.enclosureCtl.updateEnclosureGeometry();
			},
			8,
		);
		// Drawing on demand: the frame jobs run and the scene draws only while something is moving (layout settle, tween,
		// drag, magnify ease, camera damping via the `change` listener), a discrete change is still to be drawn, or a focus
		// is pending. Otherwise `Drawing` pauses the components and stops the renderer's loop, so an idle graph doesn't
		// draw, wherever the pointer rests. The rAF loop below keeps running as a per-frame gate of one
		// comparison, so a change wakes the scene within one frame.
		// What a drawn frame takes is measured after the draw (see `FrameTime`) and read in the gate below, where the
		// regulator sets whether the breath may keep requesting frames.
		const tick = () => {
			this.rafFrame++;
			const now = this.#parts.clock.now();
			// A wake detector, not a render job: the canvas can MOVE (strip scroll, column shift) without resizing, which the
			// observers don't catch, so this light poll runs even while the scene is paused and marks dirty on any geometry change.
			if (this.rafFrame % CANVAS_GEOMETRY_EVERY === 0) this.checkCanvasGeometry();
			const frameTimeMs = frameTime.poll();
			if (frameTimeMs !== undefined) {
				const drew = scene.renderer?.info?.render;
				if (!drew) throw new Error("a frame was measured without a renderer to report what it drew");
				this.regulate(frameTimeMs, now, drew);
			}
			// The active node's breath, on wall time like the geometry poll rather than as a frame job: a job's countdown
			// only advances while the scene is drawing, so a throttled breath stalled whenever the scene settled and then
			// jumped. One node's colour and scale, ten times a second, and the frame it requests is the only one it takes;
			// the scene idles between them. While the regulator has the breath resting, the glow is drawn once and held.
			if (now - this.lastBreathAt >= BREATH_MS) {
				this.lastBreathAt = now;
				if (this.focusCtl.updateHighlight(this.decorates())) this.markDirty("breath", 1);
			}
			// A pending focus keeps the scene awake until it can be applied: applyFocus needs the layout at rest (its pin +
			// sim tick would jump an under-converged graph) and the node visuals built (it skips a node without a visual
			// yet), and either can lag a selection made mid-build. Sleeping before then would leave the dim undrawn.
			const reason = this.drawingReason(this.rafFrame);
			this.drawFor(reason, now);
			this.#reading?.busy(this.changing(reason));
			const active = reason !== "rest";
			drawing.moving(active);
			if (active) {
				if (this.focusDirty && this.#parts.engine.mode === "frozen") {
					this.applyFocus();
					this.focusDirty = false;
				}
				this.#parts.frame.tick();
			}
			this.#parts.clock.frame(tick);
		};
		this.#parts.clock.frame(tick);
	}

	private cursorPaintPending = false;
	/** The time cursor moved (the host has already refreshed model.visibleQuads + model.timeCursor before this call): re-style
	 *  promptly rather than through the streamed-data window, so a scrub isn't laggy. Deferred a tick out of the synchronous
	 *  cursor-notify stack, re-feeding graphData re-entrantly under the setter leaves the lib mid-update (a re-added node
	 *  settles off-frame). First-wins coalesce; the cursor repaint supersedes any queued streamed-data repaint. */
	setTimeCursorValue(_ms: number | null): void {
		if (this.cursorPaintPending) return;
		this.cursorPaintPending = true;
		this.#parts.clock.after(0, () => {
			this.cursorPaintPending = false;
			if (this.repaintTimer !== undefined) {
				this.repaintTimer();
				this.repaintTimer = undefined;
			}
			this.repaint();
		});
	}

	/** New/removed streamed nodes: short trailing coalesce so the newcomer shows promptly; positions are preserved (without a scatter).
	 *  The schedule itself doesn't draw: the repaint draws when the visible model changed, and a feed that didn't change
	 *  the visible model (an observation of the page's own request, with instrumentation hidden) leaves the scene at rest. */
	private scheduleData(): void {
		if (this.repaintTimer !== undefined) return;
		this.#reading?.busy(true);
		this.repaintTimer = this.#parts.clock.after(DATA_DEBOUNCE_MS, () => {
			this.repaintTimer = undefined;
			this.repaint();
		});
	}

	/** A layout change (flatten/dag/group/type-filter): longer trailing coalesce so a burst of toggles collapses into one tween. */
	private scheduleLayout(): void {
		this.markDirty("arrange");
		this.layoutTimer?.();
		this.layoutTimer = this.#parts.clock.after(LAYOUT_DEBOUNCE_MS, () => {
			this.layoutTimer = undefined;
			this.repaintLayout();
		});
	}

	private repaint(): void {
		// The scene boots asynchronously; a model set before the library laid out its first data retries here until it has.
		if (!this.libraryLaidOut) {
			this.scheduleData();
			return;
		}
		// A ghost tween or an active drag owns the layout, don't re-place under it; retry after. (A mid-drag merge
		// would re-run toGraphData and overwrite the dragged bar's live z back to its stored target.)
		if (this.#parts.tween.running || this.pick.drag.dragging) {
			this.scheduleData();
			return;
		}
		// A batch that leaves the scene's inputs as they were doesn't build a model (PF31); a pending shape rebuild still feeds.
		const inputHash = sceneDataHash(this.sceneData());
		if (inputHash === this.lastInputHash && !this.nodeRebuildPending) return;
		this.lastInputHash = inputHash;
		this.invalidateModelCache(); // a fresh repaint: rebuild the model + seqNodes once, so the render-type caches re-key
		const firstFeed = this.lastModelHash === undefined; // the from-scratch layout (springy); later feeds are incremental clumps (damped)
		const existingIds = new Set(this.nodeMap.keys()); // before toGraphData rebuilds the map
		const { nodes, links, freshLinks } = this.pipeline.toGraphData(false);
		// Re-feeding graphData reheats the layout (visible jitter), so a model the changed inputs left as it was isn't fed,
		// such as a property that the chips leave unshown. In gantt the time z is part of the model, so a reschedule repaints.
		const hash = this.pipeline.hashCurrentModel(nodes, links);
		if (hash === this.lastModelHash && !this.nodeRebuildPending) return; // a pending shape rebuild must still feed
		this.lastModelHash = hash;
		this.markDirty("data"); // the visible model changed: draw it
		this.currentLinks = links;
		this.emitSceneChanged();
		// Refresh anchors before the feed reheats the engine, so the cohesion force targets the current group set.
		this.enclosureCtl.recomputeGroupAnchors(nodes);
		// Hold already-placed nodes fixed across the feed: the lib reheats (alpha→1) on graphData, which would
		// otherwise re-settle and visibly move them (visible jitter). Only NEW nodes stay free to settle in; these
		// data-pins release at the next engine stop (so the resting layout isn't permanently frozen).
		this.dataPinnedIds = [];
		for (const n of nodes) {
			if (existingIds.has(n.id) && n.x !== undefined && n.y !== undefined && n.fx === undefined) {
				n.fx = n.x;
				n.fy = n.y;
				this.dataPinnedIds.push(n.id);
			}
		}
		// Place before the feed: existing nodes are pinned above, so only newcomers move, from their seeds, damped, so a
		// streamed clump settles near its neighbours. The first feed places from scratch and rests at equilibrium, so a
		// later hover/focus repool moves an at-rest layout by zero. The renderer then only displays these positions.
		this.layoutForFeed().place(nodes, links, { damped: !firstFeed && !this.#parts.reducedMotion() });
		this.#parts.engine.settle();
		if (this.nodeRebuildPending) this.forceNodeObjectRebuild(); // re-run the shape factory for every node this feed
		this.renderer?.draw({ nodes, links });
		this.showSelection();
		this.animateFreshLinks(freshLinks);
		// Re-assert any active focus once the lib has (re)built the sprites for the new data.
		if (this.hoverSubject || this.selectedSubject) this.reassertFocus();
		this.frameEmbedScope();
	}

	// An embedded mount's requested scope (scopeToType with a focusType), applied in stages as the data arrives.
	private embedScope?: { focusType: string; revealed: boolean };

	/** Embedded mount (the host forwards a product's focusType): scope the view to the SCHEMA, only the Class + Property
	 *  chips visible, and frame it once it settles, around the focus type's node or, for an empty focus, the whole schema.
	 *  The host controls the filter, so the reveal is emitted as graph-scope-revealed; this owns only the camera. */
	scopeToType(focusType: string): void {
		this.embedScope = { focusType, revealed: false };
		this.revealEmbedScope();
	}

	/** The first stage, read from the model as it arrives rather than from a repaint: once the model holds the schema's
	 *  clusters, request that the host show only the schema chips (emit graph-scope-revealed exactly once). Every type is
	 *  hidden until then, so the model doesn't change what the scene draws, and a repaint that leaves the drawing as it was returns
	 *  before its final stages. */
	private revealEmbedScope(): void {
		const scope = this.embedScope;
		if (!scope || scope.revealed || !holdsSchema(this.model.knownClusters)) return;
		scope.revealed = true;
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.SCOPE_REVEALED, { detail: { types: schemaTypes() }, bubbles: true, composed: true }));
	}

	/** The second stage, on the repaint that draws the revealed schema: fit around the focus type's node once it is built, or
	 *  around the whole schema once a node of it is. */
	private frameEmbedScope(): void {
		const scope = this.embedScope;
		if (!scope?.revealed) return;
		if (scope.focusType === "" ? this.nodeMap.size === 0 : !this.nodeMap.has(scope.focusType)) return;
		this.embedScope = undefined;
		// Queued, not framed here: this runs on a repaint, with the feed's nodes still piled at the origin, so framing now
		// fits a bounding box barely bigger than one node and leaves the camera right over it. The camera applies a
		// queued reframe on the settle: the once-only frame, on the laid-out graph.
		this.cameraCtl.camera.queueFrame(FRAME.front);
	}

	/** Emit the control-bar inputs the host renders: the group-by axes and paint options derived from the visible model,
	 *  whether the active view suppresses grouping, the node/edge counts, the latest step, and the axis legend. Also
	 *  refreshes this scene's own axis-legend chrome. */
	private emitSceneChanged(): void {
		const links = this.currentLinks;
		const left = this.model.clusters.map(omittedOf);
		const omitted = { total: left.reduce((sum, c) => sum + c.total, 0), saturated: left.some((c) => c.saturated) };
		const relTypes = new Set(links.map((l) => l.predicate)).size;
		// Building the visible model sets the prune count, so the count matches the nodes drawn.
		this.visibleModel();
		const detail: GraphSceneChangedDetail = {
			groupByAxes: this.groupByAxes,
			forces: this.renderType.forces,
			paintOptions: availablePaints(this.model.visibleQuads, relationOfPredicate),
			counts: { nodes: this.nodeMap.size, edges: links.length, relTypes, omitted, pruned: this.prunedCount },
			latestStep: latestStep(this.model.clusters, this.model.visibleQuads),
			axisLegend: this.renderType.axisLegend(),
			pins: this.getUserPins(),
		};
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.SCENE_CHANGED, { detail, bubbles: true, composed: true }));
		this.requestUpdate(); // refresh the scene's own axis-legend chrome
	}

	/**
	 * A layout change (flatten/dag/group/type-filter): rebuild the model, solve the FINAL layout off-screen, then
	 * glide every surviving node from where it is to where it lands over one eased tween, without physics moving the nodes: the
	 * one redraw the user requested. New nodes (rare on a layout change) appear at their target.
	 */
	private repaintLayout(): void {
		if (!this.libraryLaidOut) return;
		this.parkedPositions.clear(); // layout changes move everything; parked positions would be stale
		this.linkMap.clear(); // layout rebuilds all link objects; old __label refs point at orphaned meshes
		// The model doesn't hold a node to lay out yet (e.g. a persisted grouping restored before any data): bail rather than run an
		// empty solve: its engine-stop would consume the one-time initial warmup on which the FIRST real feed relies.
		if (this.nodeMap.size === 0 && this.model.quads.length === 0) return;
		this.invalidateModelCache(); // a fresh layout repaint: rebuild the model + seqNodes once, so the render-type caches re-key
		const from = this.pipeline.capturePositions(); // current spots (the old set), before toGraphData rebuilds the map
		// A drag-pin's lifetime ends at a major redraw: release before the solve so the new layout isn't warped around it.
		for (const n of this.nodeMap.values()) {
			n.fx = undefined;
			n.fy = undefined;
			n.fz = undefined;
		}
		// Refresh the group anchors with the CURRENT group-by BEFORE the feed, so the pipeline pins each member onto its
		// fresh shelf-packed cell. A grouping toggle changes the keys (type→role), so the previous feed's anchors are stale
		// and a pin against them silently misses, leaving members to the force, which spreads the boxes into each other.
		this.enclosureCtl.recomputeGroupAnchors([...this.nodeMap.values()]);
		const { nodes, links } = this.pipeline.toGraphData(true); // a deliberate re-place re-fits the depth scale to the new layout
		this.currentLinks = links;
		this.lastModelHash = this.pipeline.hashCurrentModel(nodes, links); // gantt-aware: matches the repaint() comparison baseline
		this.lastInputHash = sceneDataHash(this.sceneData());
		this.emitSceneChanged();
		// Place the final layout now, the pins the pipeline set hold lanes and groups; the force fills in the rest, and
		// glide every surviving node from where it is to where it lands over one eased tween. Positions exist before the
		// feed, so the tween starts immediately; the feed only gives the renderer the new set to display.
		this.layoutForFeed().place(nodes, links, { damped: false });
		this.beginLayoutTween(from, nodes);
		if (this.nodeRebuildPending) this.forceNodeObjectRebuild(); // chip↔box on a view switch, or resized gantt bars
		this.renderer?.draw({ nodes, links });
	}

	/** Rewind every node to where it was and glide its pin to where the solved layout places it, keeping the engine ticking
	 *  so it applies the pins and redraws links and chips; pinned nodes ignore the forces, so only the eased motion shows.
	 *  The tween translates the layout so the chosen node holds its place, except in a lane view. A lane view places each
	 *  node on its plane at its lane and time, and a translated layout would draw every node away from that placement. */
	private beginLayoutTween(from: Map<string, XYZ>, nodes: FGNode[]): void {
		this.#parts.tween.begin(this.#parts.clock.now(), from, nodes, isLaneView(this.viewType) ? null : this.selectedSubject);
		this.#parts.engine.hold();
		if (this.hoverSubject || this.selectedSubject) this.requestFocusAtRest();
	}

	/** Advance the tween one frame. At its end each node rests at its target, its pin released unless the reader dropped it
	 *  there or chose it, since a placement by hand is a decision and the reader's reference point mustn't drift. */
	private updateLayoutTween(): void {
		if (!this.#parts.tween.running || !this.#parts.tween.step(this.#parts.clock.now(), (id) => this.nodeMap.get(id), this.#parts.reducedMotion())) return;
		this.#parts.tween.finish(this.nodeMap.values(), (id) => id === this.selectedSubject || this.userPins.has(id));
		this.#parts.engine.freeze(); // targets are an equilibrium; stop ticking so the graph rests
		this.onLayoutSettled(); // queued view-type re-aim + (re)draw the gantt ruler, now the layout rests at its targets
		this.#parts.clock.frame(() => this.enclosureCtl.updateEnclosureGeometry());
	}

	/** What is focused: hover previews the hovered neighbourhood before falling back to the selected node. */
	private get focusId(): string | null {
		return this.hoverSubject ?? this.activeSubject;
	}

	/** The selected subject IF it is in the graph. A selection made elsewhere (a reply column, a search) can name a node
	 *  this graph does not show, filtered out by type, dropped by prune, or never fetched. The graph then doesn't have an active node:
	 *  the graph carries on exactly as it is, rather than dimming every node against a focus that is not on screen or
	 *  following a node that cannot be seen. The selection itself is untouched, so hiding and re-showing the type brings
	 *  the active node back. */
	/** The colour a glow is built with, before the per-frame cycle reaches it: the middle of the active ramp. */
	private get activeHighlightColor(): string {
		return itemAt(this.palette.glowRamp, Math.floor(this.palette.glowRamp.length / 2));
	}

	private get activeSubject(): string | null {
		return this.selectedSubject && this.nodeMap.has(this.selectedSubject) ? this.selectedSubject : null;
	}

	/**
	 * Parent for the enclosure group: the forcegraph entity's own object3D. The node coordinates are in the
	 * `forcegraphGroup` child (added to this object3D at identity, so it shares this coordinate space), but THAT child
	 * is cleared and rebuilt on every graphData re-feed, attaching here keeps the enclosures stably parented and in
	 * the same space, instead of being briefly orphaned each repaint.
	 */
	private enclosureParent(): Obj3D | undefined {
		const entity = this.querySelector("[forcegraph]") as (Element & { object3D?: Obj3D }) | null;
		return entity?.object3D ?? undefined;
	}

	/** New edges announce themselves: a short staggered particle burst runs along each (capped: a bulk arrival is its own signal). */
	/** Whether decorative motion (the breath, a newcomer's grow-in, particles on fresh links) may run: not while the
	 *  regulator rests it, since a frame then takes longer than decoration may. */
	private decorates(): boolean {
		return !this.#parts.reducedMotion() && !this.regulation.resting;
	}

	/** Particles run along the links a feed brought, as decorative motion. Each particle wakes the scene for the frames
	 *  it takes to cross its link. */
	private animateFreshLinks(fresh: FGLink[]): void {
		if (!this.graph || fresh.length === 0 || !this.decorates()) return;
		for (const l of fresh.slice(0, 20)) {
			for (const delay of [80, 480, 880]) {
				this.#parts.clock.after(delay, () => {
					if (!this.decorates()) return;
					this.graph?.emitParticle(l);
					this.markDirty("particles", PARTICLE_CROSSING_FRAMES);
				});
			}
		}
	}

	/** Drop the per-repaint model memo. Called at each repaint entry so seqNodes()/visibleModel() rebuild once per
	 *  repaint and the render-type layout caches (which key on the array reference) invalidate exactly then. */
	private invalidateModelCache(): void {
		this.modelCache = undefined;
		this.seqNodesCache = undefined;
	}

	/** The inputs the visible model and its placement read, which a repaint hashes before it builds the model. */
	private sceneData(): TSceneData {
		const { visibleQuads, clusters, hiddenGraphs, hiddenPredicates, site, timeCursor } = this.model;
		const options = { flatten: this.flatten, grouped: this.groupingActive(), groupBy: this.groupBy, zBasis: this.config.zBasis, labelAsZ: this.labelAsZ };
		return {
			quads: visibleQuads,
			clusters,
			hiddenGraphs,
			hiddenPredicates,
			prune: this.config.prune,
			site,
			roleRels: roleEdgeLabels(),
			viewType: this.viewType,
			options,
			timeCursor,
		};
	}

	private visibleModel(): GraphModel {
		if (this.modelCache) return this.modelCache;
		const { model, pruned } = visibleGraph(this.sceneData());
		this.modelCache = model;
		this.prunedCount = pruned;
		return model;
	}

	/** The visible model's nodes as sequence-mapper input (id, @type, derived role via properties, recorded time). The
	 *  sequence view derives its actors/messages from these, see mapGraphToSeq. */
	private seqNodes(): SeqNode[] {
		if (this.seqNodesCache) return this.seqNodesCache;
		this.seqNodesCache = seqNodesOf(this.visibleModel().nodes, this.pipeline.extractTimes().times);
		return this.seqNodesCache;
	}

	/** Request that the host show the actor types, through the same reveal the schema scope uses. A no-op when they are all
	 *  shown already, so choosing the view repeatedly doesn't change the types shown. */
	private revealActorTypes(): void {
		const hidden = new Set(this.model.hiddenGraphs);
		const showing = [...this.model.knownClusters.keys()].filter((t) => !hidden.has(t));
		const types = actorTypesFor(showing).filter((t) => hidden.has(t));
		if (types.length === 0) return;
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.SCOPE_REVEALED, { detail: { types }, bubbles: true, composed: true }));
	}

	/** The actor bars the active view draws, each with what is attached to it in appearance order: the reading the
	 *  accessible document follows, so the document and the picture give one account. Null off an actor-built view. The
	 *  membership is the layout's own (`barOf`), never re-derived from where things landed. */
	private actorBars(): Array<{ id: string; label: string; nodeIds: string[] }> | null {
		const layout = this.renderType.seqLayout?.();
		return layout && layout.actors.length > 0 ? actorBars(layout) : null;
	}

	private onNodeClick(n: FGNode, e?: MouseEvent): void {
		const opens = nodeOpens(n, this.model.quads);
		if ("cluster" in opens) {
			this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.CLUSTER_EXPAND, { detail: { type: opens.cluster }, bubbles: true, composed: true }));
			return;
		}
		if ("nothing" in opens) return;
		if (opens.individual) {
			// Opening a node hands the view to the user: from here the camera is theirs, exactly as after a zoom/pan/orbit.
			// The load-time auto-fit ends so that selecting/focusing a node, which re-pools link colours and can nudge the
			// layout: never re-frames under them ("the graph re-zoomed when I clicked a node"). A cluster-expand is excluded
			// above: it streams in new nodes, which SHOULD still auto-frame.
			this.cameraCtl.camera.takeControl();
			// Pin the clicked node NOW, at its click-time position. Selection (and its pin) only comes back after the column's
			// async load, if anything reheats the engine in that gap, an unpinned node would drift and then be pinned at the
			// moved spot. Locking it here keeps the user's reference point exactly where they clicked. setSelectedSubject owns
			// the release (it unpins the previous selection); a fresh feed/relayout clears all pins as before.
			if (n.x !== undefined && n.y !== undefined) {
				n.fx = n.x;
				n.fy = n.y;
				n.fz = n.z;
			}
			// Follow moves at CLICK time: the selection only returns after the column's async load, and does not re-fire for
			// an already-selected subject: the camera must not wait on either. Choosing a node is the ONLY thing that moves
			// a following camera, so a pan or orbit afterwards stands until the next node is chosen.
			if (this.config.follow && n.id !== this.selectedSubject) this.cameraCtl.follow(n.id);
		}
		this.openPane(opens.pane, e);
	}

	/** Request that the page open a pane beside the one holding this graph. This bundle's panes aren't the page's, so the
	 *  request is an event, parsed here so a malformed pane fails at its source. */
	private openPane(pane: DesiredPane, e?: MouseEvent): void {
		const detail: TPaneOpen = PaneOpenSchema.parse({ pane, addToSelection: addsToSelection(e) });
		this.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_OPEN, { detail, bubbles: true, composed: true }));
	}

	/** Open a node's column programmatically, exactly the path a click takes (onNodeClick → PANE_OPEN). The
	 * production "reveal this node" entry point (also lets a test drive the open without a flaky WebGL pixel click,
	 * which synthetic pointer events can't reliably deliver to the lib's raycaster headless). Returns false if absent. */
	openNode(id: string): boolean {
		const n = this.nodeMap.get(id);
		if (!n) return false;
		this.onNodeClick(n);
		return true;
	}

	/** Set or clear the hovered node as a keyboard reader's focus on an entry of the reading does: the real focus pass, the
	 *  same effect a pointer hover has, minus the library's raycaster. */
	setHoveredNode(id: string | null): void {
		const n = id ? (this.nodeMap.get(id) ?? null) : null;
		this.hoverSubject = n?.id ?? null;
		this.updateHoverInfo(n);
		this.requestFocusAtRest(); // a hover without a pointer over the canvas must still wake the paused loop
		this.applyFocus();
		if (n && isPlaced(n)) {
			this.clearEgoGrace();
			this.showEgo(n);
		} else {
			this.egoOverlay.hide();
		}
	}

	/** The current column-view node (the host publishes it through the shared selection system). Sticky focus for
	 * adjacency dimming, and the node that wears the active frame. The selected node is also PINNED in place while
	 * selected: the user's reference point holds still through stream settles and reheats; everything else lays out
	 * around it. Deselection releases the pin. */
	setSelectedSubject(subject: string | null): void {
		const previous = this.selectedSubject;
		if (this.selectedSubject && this.selectedSubject !== subject) {
			const prev = this.nodeMap.get(this.selectedSubject);
			if (prev) {
				prev.fx = undefined;
				prev.fy = undefined;
				prev.fz = undefined;
			}
		}
		this.selectedSubject = subject;
		const n = subject ? this.nodeMap.get(subject) : undefined;
		if (n) {
			n.fx = n.x;
			n.fy = n.y;
			n.fz = n.z;
		}
		if (this.config.follow && subject && subject !== previous) this.cameraCtl.follow(subject); // a NEW active node centres; re-asserting the same one leaves the camera where the reader put it
		this.reassertFocus();
	}

	/** Light what a preview names and dim the rest: a type hovered in the host's filter legend, or nodes the host names.
	 *  Null clears the preview. */
	setPreview(preview: TGraphPreview | null): void {
		this.preview = preview;
		this.reassertFocus();
	}

	/** A mode/dimensionality change (flatten/dag/group): coalesce into one debounced ghost tween (see repaintLayout). */
	private relayout(): void {
		if (!this.graph) return;
		this.scheduleLayout();
	}

	/* Visual-graph navigation, exposed imperatively so a keyboard shortcut or a button drives ONE path. These are the ONLY
	 * sanctioned camera changes: the explicit, user-initiated re-framing. Another change (a
	 * node click, focus, data feed, or a resize) may not reset the zoom: the graph never auto-determines its framing. */

	/** Re-frame so the whole graph fits the viewport: the "fit" button/step, view-relative: the render type declares
	 *  what fit means for its view (a lane view re-establishes its canonical frame; the force family keeps the orbit
	 *  orientation and re-sizes). While the layout is still moving the move is queued for the settle; framing now would
	 *  frame where the nodes are, not where they stop. Delegates to the camera controller, the sole owner of framing. */
	fitGraph(): void {
		this.cameraCtl.fit();
	}

	/** The links the scene draws, by which a host names an edge it points at (linkKey). */
	get links(): readonly FGLink[] {
		return this.currentLinks;
	}

	/** The one "layout has come to rest" hook: both settle paths (a no-tween engine stop and a tween's completion) call
	 *  it, so they can't drift: apply any queued framing move, then (re)draw the active lane view's axis overlay.
	 *  Following does NOT re-centre here: a settle is not a choice the reader made, and re-centring on one would undo
	 *  a pan or an orbit the moment the layout came to rest. */
	private onLayoutSettled(): void {
		this.cameraCtl.settled();
		this.updateLaneAxis();
	}

	/** Draw the calendar ruler for a view that reads along a calendar, and take it off screen for one that does not, so a
	 *  view switch cannot leave the previous view's ruler behind. A sequence's lifelines are the actor chips themselves,
	 *  so it doesn't need an overlay of its own. */
	private updateLaneAxis(): void {
		if (this.renderType.drawsCalendarAxis) this.ganttOverlay.drawAxis(this.ganttAdornment);
		else this.ganttOverlay.clearAxis();
	}

	/** Rotate to a head-on aim: `xy` faces the layout plane (the front default), `z` faces the depth axis (time reads left→right). */
	rotateTo(aim: "xy" | "z"): void {
		this.cameraCtl.rotateTo(aim);
	}

	/** The visible graph as one JSON-LD node, which a copy and `summarizeForContext` both read. */
	graphJsonLd(): TVisibleGraphLd {
		const { nodes, edges } = this.visibleModel();
		return visibleGraphLd({ nodes: nodes.length, edges: edges.length }, this.model);
	}

	/** The JSON-LD a model reads, pretty-printed, which a copy of the graph takes. */
	graphCopyText(): string {
		return JSON.stringify(this.graphJsonLd(), null, 2);
	}

	/** What a reader is looking at, for a reader who is not looking at it: the statements about the node they are on
	 *  first, and the call that reads every one. What travels and what a window holds keep what arrives first. */
	summarizeForContext(): TLinkedData | null {
		const whole = this.graphJsonLd();
		return {
			...whole,
			[PAGE_TERMS.next]: readsEveryStatement({ perTypeLimit: this.model.perTypeLimit, accessLevel: appAccessLevel() }),
			items: statedAboutFirst(whole.items, this.activeSubject),
		};
	}
}

defineElement(SHU_TAG.GRAPH_SCENE, ShuGraphScene);
