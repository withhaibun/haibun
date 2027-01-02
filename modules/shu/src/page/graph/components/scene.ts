/// <reference path="./three-controls.d.ts" />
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
import type { TPointedRecord } from "../../domains/page-state.js";
import { FREE_ARROW_AT } from "../derivations/edge-route.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE } from "@haibun/core/lib/domains/domain-definition.js";
import "aframe";
import ForceGraphVR from "3d-force-graph-vr";
import { html, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { REDUCED_MOTION_QUERY } from "../../components/styles.js";
import { markLinksTo } from "../../components/ref-navigation.js";
import type { OfferedStep } from "../../controllers/pane-access-controller.js";
import { SITE_KEY, type GraphModel } from "../../../domains/graph-model.js";
import { omittedOf } from "../../../derivations/graph-model.js";
import { latestStep, readsEveryStatement, visibleGraphLd } from "../derivations/summary.js";
import { DEFAULT_CONFIG, DEFAULT_MODEL, type GraphSceneChangedDetail, type GraphSceneConfig, type GraphSceneModel, type RescheduleUpdate } from "../domains/scene-model.js";
import type { ISceneMode, TGraphFrameLoop, TGraphFrameTime, TGraphRenderer, TSceneCamera } from "../ports.js";
import type { FGInstance, TForcegraphElement, TSceneElement, TSceneRenderer } from "../adapters/force-graph.js";
import { LabelController } from "../controllers/label-controller.js";
import { labelMeasure, type TLabelMeasure } from "./label-measure.js";
import { SceneLabels } from "./scene-labels.js";
import { configureLabelFonts, drawnMeasure, type TLabelFonts } from "./troika-label.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { doPageAgain, type TPageRefusal } from "../../domains/refusal.js";
import { FULL_BURN, glowColorAt, RESTING_INTENSITY } from "../derivations/highlight.js";
import { counted, PAGE_TERMS } from "@haibun/core/lib/domains/hypermedia.js";
import { recordsOfQuads } from "@haibun/core/lib/records/derivations/read-records.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { heldNodeOf } from "@haibun/core/lib/records/derivations/unit-parts.js";
import type { TShownRecords } from "../../controllers/record-controller.js";
import { type GroupKeyMode, groupKeyOf, groupRecords } from "../derivations/grouping.js";
import { FollowedTitles } from "../../controllers/record-titles-controller.js";
import { linkKey, type KindTiers, type TGraphPreview } from "../derivations/focus-policy.js";
import { withAxioms, type TAxiomOverlay } from "../derivations/axiom-overlay.js";
import { sameNotes, withNotes } from "../derivations/edge-notes.js";
import { quadsToGanttModel, rescheduleWrites, taskTimeFields, clusterOmittingTasks, type TGanttTask } from "../derivations/gantt-model.js";
import { availablePaints } from "../derivations/paint-select.js";
import { drawnSummaryOf } from "../derivations/effort-forecast.js";
import { axisLegendTpl } from "./axis-legend.js";
import { actorLabelOf, drawsGroups, type TIntervalLane } from "../derivations/interval-model.js";
import { CameraController } from "../controllers/camera-controller.js";
import { PickController, type TPicked, type TPickThree } from "../controllers/pick-controller.js";
import { GanttOverlay, type GanttThree } from "./gantt-overlay.js";
import { OffscreenObjects, type OffscreenThree, type TOffscreenObjectsDeps, type TOffscreenShown } from "./offscreen-objects.js";
import { marksReference, NODE_KEY, REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";
import { sceneDataHash, type TSceneData } from "../derivations/scene-data.js";
import { searchNodeOf, type TDrawnMark } from "../derivations/search-node.js";
import type { TDrawnLabel } from "../derivations/readable-labels.js";
import { chipText, EDGE_LABEL_TEXT_HEIGHT } from "../derivations/layout-forces.js";
import type { TRect } from "../machines/camera.js";
import { neighbourhoodOf, OFFSCREEN_CHIP_HEIGHT, offscreenChipWidth } from "../derivations/offscreen-layout.js";
import { cameraBasis, ndcToClient, type TCanvasRect, type TScreen } from "../derivations/project.js";
import { DEFAULT_SPINE_RELATIONS, spineRelationsFrom } from "../derivations/spine-layout.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { defineElement, refusalShown } from "../../controllers/element-controller.js";
import { recordViewBlip } from "../../controllers/blip-controller.js";
import { decorative, labelledAs, setAccessible } from "../../components/accessible-attributes.js";
import { hoverText, linkText, zFactorOf } from "../derivations/node-info.js";
import { SCENE_STYLES } from "./scene-styles.js";
import { configureLibraryGraph, EDGE_LABEL_RENDER_ORDER } from "../controllers/library-config.js";
import { EdgeVisual } from "./edge-visual.js";
import { InstancedVisual, SceneMarks, type TSceneMarksThree } from "./scene-marks.js";
import { VisibleModel } from "../controllers/visible-model.js";
import { nodeVisualOf, type NodeThree } from "./node-visual.js";
import { DrawingGate } from "../controllers/drawing-gate.js";
import { RepaintController, type TFailedWork } from "../controllers/repaint-controller.js";
import { LAY_OUT_AGAIN } from "../domains/layout.js";
import { LayoutTweenDriver } from "../controllers/layout-tween-driver.js";
import { ViewChange } from "../controllers/view-change.js";
import { LaserPointer } from "../controllers/laser-pointer.js";
import { ScenePointer } from "../controllers/scene-pointer.js";
import { RenderContext } from "./render-context.js";
import { SceneController } from "../controllers/scene-controller.js";
import { sceneModes } from "./scene-mode.js";
import { FRAME, READ_STATE } from "../domains/views.js";
import type { TCellCount } from "../domains/scene-mode.js";
import { defaultSurfaceLoaders, SpatialSurfaceHost, type TFacing, type TSpatialSurfaceFrame } from "./spatial-surface-host.js";
import type { GlobeThree } from "./globe-overlay.js";
import type { TSpatialCatalog } from "../derivations/spatial-placement.js";
import { readRecordFile } from "../../controllers/file-controller.js";
import { decodePicture, releaseTexture, type TPictureInput } from "./picture-planes.js";
import { PictureStore, READ_PICTURES_AGAIN } from "../controllers/picture-store.js";
import { onReaderAuthorityChanged } from "../../controllers/authority-controller.js";
import { placedDepictions } from "../derivations/placed-depictions.js";
import { READ_AUDIO_AGAIN, VisitedAudio } from "../controllers/visited-audio.js";
import { recordAudio } from "../derivations/record-audio.js";
import { holdsSchema, schemaTypes } from "../../../derivations/ontology-projection.js";
import { catalog, hasCatalog } from "../../controllers/catalog-controller.js";
import { compositeRenderer, threeRenderer } from "./renderer.js";
import { A11yRenderer } from "./a11y-renderer.js";
import type { TFenceGl } from "../adapters/frame-time.js";
import { ObserverController } from "../../controllers/observer-controller.js";
import { carriedLabelFont, isOffline } from "../../controllers/hydration-controller.js";
import { LABEL_FONT_FALLBACKS_RELATIVE, LABEL_FONT_RELATIVE } from "../../../domains/serving.js";
import { resolvePageAsset } from "../../domains/view-script.js";
import { DEFAULT_REGULATION_THRESHOLDS } from "../derivations/regulation.js";
import { GRAPH_EXPANSION_BLIP, GRAPH_FRAMING_BLIP, GRAPH_MORPH_BLIP, type TWakeCause } from "../../../domains/graph-blips.js";
import { type FGNode, type FGLink, GRAPH_SCENE_EVENT, drawnK, linkEndId, isPlaced, isSameTurn, type TCameraPose, type TGraphEdgeChosen, type XYZ } from "../domains/graph-types.js";
import { type ForceContext, layoutInput, placeAt, standAt } from "../derivations/force-layout.js";
import { connectedComponentOf } from "../derivations/connected-component.js";
import { scaledExtent } from "../derivations/grouping.js";
import { DRAG_SCOPE, LAYOUT_OPTIONS, LAYOUT_OPTION_KEYS, SPACING_SCALE, layoutChoiceOf } from "../domains/layout-options.js";
import { elkInput } from "../derivations/elk-input.js";
import { markHalfExtent } from "./node-shapes.js";
import { PolymorphicFocus } from "../controllers/focus-controller.js";
import { EnclosureController, type EnclosureThree, ENCLOSURE_FILL_OPACITY, ENCLOSURE_EDGE_OPACITY, type Obj3D } from "./enclosure.js";
import { EVERY_FRAME, type NodeMark } from "../domains/graph-scene.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { PaneOpenSchema, addsToSelection, type DesiredPane, type TPaneOpen } from "../../derivations/pane-kinds.js";
import { drawCompass } from "./compass.js";
import { INITIAL_PALETTE, scenePalette, type TScenePalette } from "./scene-theme.js";
import { nodeOpens, nowhereSaid } from "../derivations/node-pane.js";

/** Above this edge count, layout tweens draw straight segments per frame and snap to configured routes on settle. */
const FAST_TWEEN_EDGE_THRESHOLD = 400;

/** Empty state schema: the scene doesn't hold persisted state: all inputs are pushed via setModel/setConfig. */
const SceneStateSchema = z.object({});

// The glow the ACTIVE node carries: the node whose column is open, the one being read. Drawn behind the mark, so it
// surrounds a chip and a lane bar alike; its colour cycles through the theme's warm ramp (see polymorphic-highlight).

const LINK_OPACITY = 0.55; // resting edge opacity; focus raises incident edges to full and dims the rest (the focus subsystem reads it via the injected line tiers)

/** What of the graph's drawing a refusal is of. */
type TDrawingPart = "layout" | "label font" | "pictures" | "audio";

// Two debounce tiers, by intent. A data arrival (new/removed nodes streaming in) coalesces into ~half-second clumps:
// one repaint per window, so a steady trickle arrives as occasional batches that settle against the (pinned) existing
// layout: rather than a per-node reheat that keeps the whole graph wiggling. A layout change (flatten / dag / group /
// type-filter) coalesces longer so rapid toggles collapse into ONE transition, then animates as a controlled tween.
const WAKE_LABEL: TWakeCause = "label";
// The library moves a particle a hundredth of its link each drawn frame, so a particle takes this many frames to cross.
const PARTICLE_CROSSING_FRAMES = 100;

// The enclosure subsystem declares the enclosure fill/edge/label render orders + heights (it draws the boxes); they're
// re-used here by the gantt axis ruler + the gantt drag ghost (same render layer) and the focus tier consts.
// The slice of A-Frame's bundled THREE that the group enclosures + the gantt overlays drive. Constructed at runtime via the scene's OWN
// THREE instance (AFRAME.THREE), never a separately imported `three`, which would be a second copy whose objects
// the scene can't render. Typed structurally so this view doesn't depend on a three .d.ts.

/** The slices of THREE that the enclosures, the marks, the gantt overlays and a pick construct. */
type ThreeNs = GanttThree & NodeThree & TSceneMarksThree & TPickThree & GlobeThree;
const aframeThree = (): ThreeNs | undefined => (globalThis as { AFRAME?: { THREE?: ThreeNs } }).AFRAME?.THREE;

/** The slice of A-Frame's component registry where the scene replaces a component. */
type TAframeComponent = { schema: unknown; sceneOnly?: boolean };
type TAframeComponents = { components: Record<string, TAframeComponent | undefined>; registerComponent(name: string, definition: TAframeComponent): void };

/** The components of A-Frame that would load what they draw from another host. Each keeps its schema, which the attributes that state it parse
 *  against, and does nothing. `text` reads its font so. Its one user here is the graph library's hover tooltip, which repeats the name every chip
 *  draws, and troika draws every label (SH28). `inspector` is the library's editor of a scene, which the page doesn't offer. */
const SILENCED = ["text", "inspector"];
function silenceAframe(): void {
	const aframe = (globalThis as { AFRAME?: TAframeComponents }).AFRAME;
	if (aframe === undefined) throw new Error("shu-graph-scene: A-Frame isn't loaded, so its components can't be replaced");
	for (const name of SILENCED) {
		const held = aframe.components[name];
		if (held === undefined) throw new Error(`shu-graph-scene: A-Frame doesn't register a ${name} component to replace`);
		delete aframe.components[name];
		aframe.registerComponent(name, { schema: held.schema, ...(held.sceneOnly === undefined ? {} : { sceneOnly: held.sceneOnly }) });
	}
}
silenceAframe();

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

/** The refusal of a scene element put on the page again after it left: its engine, its timers and its WebGL context ended with it. */
const ENDED_SCENE_REFUSAL = "a <shu-graph-scene> that left the page ended, and can't draw again. Its host renders another for each time the host is put on the page.";

export class ShuGraphScene extends ShuElement<typeof SceneStateSchema> {
	readonly #observers = new ObserverController(this);
	readonly #motion = window.matchMedia(REDUCED_MOTION_QUERY);
	/** The scene's engine, frame jobs, layout tween and data pipeline, and the page's clock and frame timing. */
	readonly #parts = new SceneController(() => this.#motion.matches);
	/** The graph as an accessible document, which states what the picture shows of each node. */
	#reading?: A11yRenderer;
	/** The write a reschedule of each type's tasks calls, by the type, as the host offers it (`setRescheduleOffers`). */
	#rescheduleOffers: ReadonlyMap<string, OfferedStep | undefined> = new Map();
	/** Single lazy host managing whichever spatial overlay surface (`map` or `globe`) the active mode uses. */
	readonly #spatial: SpatialSurfaceHost = new SpatialSurfaceHost(
		defaultSurfaceLoaders({ light: this.#parts.light, three: () => aframeThree(), parent: () => this.enclosureParent(), laidOut: () => this.markDirty(WAKE_LABEL) }),
		refusalShown,
	);
	/** The store's count of each cell, which the view that holds the scene reads. */
	#cellCounts?: readonly TCellCount[];
	/** The pictures of the placed records, read through their Files' content links. */
	readonly #pictures = new PictureStore({
		read: readRecordFile,
		decode: decodePicture,
		released: releaseTexture,
		changed: () => {
			this.#statesPictures();
			this.#redrawSpatial();
		},
	});
	/** The audio of the active record, which plays as the reader visits it. */
	readonly #audio = new VisitedAudio({
		element: () => {
			const element = this.querySelector<HTMLAudioElement>("#polymorphic-audio");
			if (element === null) throw new Error("shu-graph-scene: #polymorphic-audio not found");
			return element;
		},
		read: readRecordFile,
		states: (failed) => this.#states("audio", failed, READ_AUDIO_AGAIN),
	});
	/** The change of view under way: the record it holds, the framing it ends with and the world that moves with the records. */
	readonly #viewChange = new ViewChange({
		world: this.#spatial,
		tween: this.#parts.tween,
		repainter: () => this.repainter,
		camera: () => this.cameraCtl,
		selectedId: () => this.selectedSubject,
		nodeOf: (id) => this.nodeMap.get(id),
		project: (id) => this.pick.project(id),
		view: () => ({ to: this.config.viewType, projection: this.config.projection, aim: this.mode.reframe }),
		arrived: () => {
			this.#spatial.redraw();
			this.markDirty(WAKE_LABEL);
		},
		held: ({ distance, ...change }) => recordViewBlip(this, GRAPH_MORPH_BLIP, distance, change),
	});
	/** The host's time-filtered data slice; replaced whole via setModel. */
	private model: GraphSceneModel = DEFAULT_MODEL;
	/** The host's layout choices; patched via setConfig. */
	private config: GraphSceneConfig = DEFAULT_CONFIG;
	/** Whether the last model the host pushed came from a filter change the reader holds: its records keep their places and the
	 *  camera keeps its pose. A change the reader didn't hold, such as records streaming in or a view change, clears it. */
	private holdsPlacesThroughChange = false;

	/** How this scene is drawn. The library-backed renderer is built at mount; a caller that shows the graph in
	 *  another medium, a report, a still, a test that reads what was drawn, sets its own before mounting. */
	renderer?: TGraphRenderer;

	/** The ForceGraphVR instance, public so the host can delegate its `graph` accessor 1:1. The renderer displays the graph;
	 *  what remains here is the camera, the controls, and the force simulation (see the plan doc). */
	graph?: FGInstance;
	/** The library's entity once the scene loaded. The library sets its object on the entity once it laid out its first
	 *  data, and until then its engine doesn't hold a layout to tick, so the scene doesn't feed or pace it: a reheat before
	 *  then makes the library's next frame read a layout that doesn't exist. */
	private forcegraphEl?: TForcegraphElement;

	/** What a text takes in the label font, undefined until the font is loaded. */
	#measure: TLabelMeasure | undefined;
	/** The labels of the marks and the edges, and the texts of those the picture draws. */
	private readonly labels = new SceneLabels(
		(text) => {
			if (this.#measure === undefined) throw new Error("shu-graph-scene: the label font isn't loaded, so a mark can't be sized by its text");
			return this.#measure(text);
		},
		() => this.markDirty(WAKE_LABEL),
	);
	private readonly labelCtl = new LabelController({
		nodes: () => this.nodeMap.values(),
		links: () => this.currentLinks,
		draws: (l) => this.pipeline.drawsLink(l),
		atEdge: () => this.#offscreenMarks.flatMap((marks) => marks.labels()),
		needs: () => this.focusCtl.labelNeeds(),
		groupOf: (n) => groupKeyOf(n, this.config.groupBy),
		screen: () => this.screen(),
		now: () => this.#parts.clock.now(),
		draw: (labels) => this.labels.draw(labels),
		changed: () => this.markDirty(WAKE_LABEL),
	});

	/** Whether the scene can draw data: the library laid out its first, and the label font is loaded, by which a mark is sized. */
	private get canFeed(): boolean {
		return this.#measure !== undefined && this.forcegraphEl?.getObject3D(FORCEGRAPH_OBJECT) !== undefined;
	}
	/** The gate that selects, each frame, whether the scene draws, and records why. */
	private gate = new DrawingGate({
		host: this,
		clock: this.#parts.clock,
		busy: (changing) => this.#reading?.busy(changing),
		dragging: () => this.pick.drag.dragging,
		tweening: () => this.#parts.tween.running,
		engineFrozen: () => this.#parts.engine.mode === "frozen",
		magnifying: () => this.focusCtl.magnifying,
		lighting: () => this.#parts.light.running,
		offscreenMoving: () => this.#offscreenMarks.some((marks) => marks.moving),
		settling: () => this.settling(),
		nodes: () => this.nodeMap.size,
		updateHighlight: () => this.focusCtl.updateHighlight(this.decorates()),
		applyFocus: () => this.applyFocus(),
		marksRest: () => {
			if (this.focusCtl.enlargeReadable()) this.markDirty(WAKE_LABEL);
			this.labelCtl.select();
		},
		checkCanvasGeometry: () => this.checkCanvasGeometry(),
		runFrameJobs: () => this.#parts.frame.tick(),
	});
	private markDirty(cause: TWakeCause, grace?: number): void {
		this.gate.markDirty(cause, grace);
	}
	private requestFocusAtRest(): void {
		this.gate.requestFocusAtRest();
	}
	/** Whether a repaint or a relayout is scheduled, the code or the world of a map is on its way, the camera hasn't rested, a newcomer's welcome is to end, or a label's text is to land. */
	private settling(): boolean {
		return this.repainter.pending || this.#spatial.awaiting || this.#viewChange.worldMoves || this.cameraCtl.pending || this.focusCtl.welcoming > 0 || this.labels.laying;
	}
	/** THE layout options in force: the reader's choices with the active view's own settled values over them. Every
	 *  consumer reads this rather than `config`, so a view that forces a value settles it once for all of them. */
	private get effective(): GraphSceneConfig {
		return { ...this.config, ...this.mode.forces };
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

	/** The group-by axes offered: `@type` and the highest-priority actor always, each category field of a drawn type that one of its
	 *  nodes states (`categoryFieldsOf`, the fields the filter selects by), and the serving site once the view holds data from more than
	 *  one site, since a single-site graph doesn't have sites to separate. An axis the graph doesn't hold isn't offered. */
	private get groupByAxes(): string[] {
		const present = new Set<string>();
		const sites = new Set<unknown>();
		for (const n of this.visibleModel().nodes) {
			for (const field of catalog().categoryFieldsOf(n.type)) if (n.properties[field] !== undefined) present.add(field);
			if (n.properties[SITE_KEY] !== undefined) sites.add(n.properties[SITE_KEY]);
		}
		return ["type", "role", ...[...present].sort(), ...(sites.size > 1 ? [SITE_KEY] : [])];
	}
	/** Whether the layout places nodes in groups: where the reader turned grouping on and the active view's forces don't turn it off. */
	private groupingActive(): boolean {
		return this.effective.grouped;
	}
	/** The titles of the records the groups name that the view doesn't draw, which a read brings in and a layout then draws. */
	readonly #groupTitles = new FollowedTitles(() => this.relayout());
	/** Reads the titles of the records the groups name, where the reader groups the graph. */
	private readGroupTitles(): void {
		if (this.config.grouped) this.#groupTitles.follow(groupRecords(this.visibleModel().nodes, this.model.quads, this.groupBy, [...catalog().roleEdges]));
	}
	private drawsGroups(): boolean {
		return drawsGroups(this.groupingActive(), this.pipeline.intervals?.ruler ?? null);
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
		drawnLinks: () => this.drawnLinks,
		linkMap: () => this.linkMap,
	});
	// The camera controller: the orbit controls, the frame's fit to the column, following, framing and the nudges. Its
	// camera machine owns the arithmetic of every move; both read the render world and the layout through call-time accessors.
	private cameraCtl: CameraController = new CameraController({
		world: this.ctx,
		fitMove: () => this.mode.fitMove,
		reframeMode: () => this.mode.reframe,
		laneExtent: () => this.pipeline.intervals?.extent ?? null,
		drawnCorners: (n, axes) => this.mode.cornersOf(n, axes),
		frames: (id) => this.mode.frames(id),
		backdropCorners: () => [...this.mode.backdropCorners(), ...this.drawnLinks.flatMap((l) => (l.__curve !== undefined && this.mode.arcs(l) ? [l.__curve.getPoint(0.5)] : []))],
		layoutRests: () => this.#parts.engine.mode === "frozen" && !this.#viewChange.arranging,
		activeId: () => this.activeSubject,
		follows: () => this.config.follow,
		reducedMotion: this.#parts.reducedMotion,
		projection: () => this.pick.projection(),
		guide: () => this.querySelector<HTMLElement>("#polymorphic-a11y"),
		draw: () => this.draw(),
		markDirty: (cause, grace) => this.markDirty(cause, grace),
		vrChanged: () => void this.#refreshSpatial(), // the labels take the size a headset or a desktop reads
		rested: () => {
			this.#reading?.mark();
			// The view moved and rests: each found node the reader has left outside it comes back to the new edge.
			if (this.#search !== undefined) this.searchOverlay.redraw();
			this.pointer.rest();
		},
		framed: (cause, readerControlled) => recordViewBlip(this, GRAPH_FRAMING_BLIP, undefined, { cause, readerControlled }),
		teardown: (end) => this.autoTeardown(end),
	});
	// The data-flow subsystem: owns the per-id node/link maps + parked positions + the sqrt-age depth scale, and turns
	// the quad model into {nodes, links, freshLinks}. Wired like the camera, constructor-injected accessors read at
	// call time, so a per-repaint-refreshed component field (group anchors, the layout-target caches) is always current.
	// Public so the host delegates its `pipeline` accessor 1:1 (unit tests write pipeline.nodeMap= to feed a node set).
	pipeline = this.#parts.pipeline({
		mode: () => this.mode,
		flatten: () => this.flatten,
		// The ONE grouping predicate every consumer reads: a lane view's bars ARE its grouping, so a remembered "grouped"
		// choice must not place its nodes in container cells: that overrides the lane placement and the diagram is lost.
		grouped: () => this.groupingActive(),
		groupBy: () => this.groupBy,
		sectionAxis: () => (this.config.grouped ? this.groupBy : undefined),
		groupNames: () => this.#groupTitles.titles,
		containerRels: () => catalog().containerEdges,
		quads: () => this.model.quads,
		visibleQuads: () => this.model.visibleQuads,
		hiddenGraphs: () => this.model.hiddenGraphs,
		visibleModel: () => this.visibleModel(),
		welcomes: () => this.repainter.welcomes,
		timeCursor: () => this.model.timeCursor, // the pinning-aware cursor the host resolved (a snapshot-pinned view reads its frozen instant)
		zBasis: () => this.config.zBasis,
		relationOf: (predicate, graph) => catalog().relationOf(predicate, graph),
		taskStates: () => this.model.taskStates,
		validTimeFieldFor: (type) => catalog().type(type)?.validTimeField,
		groupAnchors: () => this.enclosureCtl.anchors,
		groupSizes: () => this.enclosureCtl.sizes,
		actorEdges: () => ({ from: catalog().fromActorEdges, to: catalog().toActorEdges }),
		actorLabel: (id) => actorLabelOf(id, this.nodeMap.get(id), (edge) => catalog().roleNoun(edge)),
		marksResized: () => {
			this.nodeRebuildPending = true;
		},
		userPinXY: (id) => this.userPins.get(id),
		startNewcomerPop: (n) => this.focusCtl.seedNewcomerPop(n),
	});
	// The focus subsystem: the whole purely-visual dim/highlight + the focus-chip MAGNIFY pop. Wired like the camera:
	// constructor-injected accessors read at call time, so a late-bound graph, a per-repaint nodeMap, or a theme-recoloured
	// colour field is always current; it OWNS the magnify animation state, the component delegates and doesn't read state back.
	// (Named focusCtl, not focus, HTMLElement.focus() is a method on the element.)
	private focusCtl = new PolymorphicFocus({
		now: () => this.#parts.clock.now(),
		light: this.#parts.light,
		decorates: () => this.decorates(),
		focusId: () => this.focusId,
		selectedId: () => this.activeSubject,
		hidden: () => ({ types: this.model.hiddenGraphs, predicates: this.model.hiddenPredicates }),
		preview: () => this.preview,
		groupOf: (n) => groupKeyOf(n, this.config.groupBy),
		nodeMap: () => this.nodeMap,
		currentLinks: () => this.currentLinks,
		enclosures: () => this.enclosureCtl.enclosures,
		worldPerPx: () => this.cameraCtl.camera.worldPerPx(),
		focusEdgeColor: () => this.palette.focusEdge,
		disjointEdgeColor: () => this.palette.disjointEdge,
		edgeLineColor: () => this.palette.edgeLine,
		edgeLabelColor: () => this.palette.edgeLabel,
		edgeLabels: () => this.edgeLabels,
		limitsLabels: () => this.mode.surface !== undefined,
		focusTextPx: () => this.palette.focusTextPx,
		drawnLabels: () => this.drawnLabels(),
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
		grouped: () => this.drawsGroups(),
		groupNames: () => this.#groupTitles.titles,
		extentOf: (n) => this.mode.extentOf(n),
		screenAxes: () => {
			const e = this.ctx.camera?.matrixWorld?.elements;
			return e === undefined ? undefined : { right: { x: e[0], y: e[1], z: e[2] }, up: { x: e[4], y: e[5], z: e[6] } };
		},
		edgeLabelColor: () => this.palette.edgeLabel,
		background: () => this.palette.background,
		flat: () => this.mode.onLanes,
		strokeOf: (typeColor) => this.palette.strokeOf(typeColor),
		enclosureParent: () => this.enclosureParent(),
		light: this.#parts.light,
		applyEnclosureFocus: () => this.focusCtl.applyEnclosureFocus(),
		laidOut: () => this.markDirty(WAKE_LABEL),
	});
	/** One mode for each layout, each of which decides all that differs by layout. All read the scene's current interval model and visible records. */
	private readonly modes = sceneModes(
		{ intervals: () => this.pipeline.intervals, drawnSummary: () => this.visible.summary, spatialPlacement: () => this.#spatial.frame, edgeStyle: () => this.config.edgeStyle },
		{
			nodes: () => this.visible.intervalNodes,
			edges: () => this.visibleModel().edges,
			spineRelations: () => (hasCatalog() ? spineRelationsFrom(catalog().edgeRels) : DEFAULT_SPINE_RELATIONS),
		},
	);
	/** The mode of the active view. */
	private get mode(): ISceneMode {
		return this.modes[this.config.viewType];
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
	/** The links the picture draws as lines, which one that a group's box draws isn't. */
	private drawnLinks: FGLink[] = [];
	/** The visible model and what is derived from it, built once for each repaint. */
	private visible = new VisibleModel({
		data: () => this.sceneData(),
		times: () => this.pipeline.extractTimes(),
		summarise: ({ nodes }) => drawnSummaryOf(nodes, this.pipeline.renderableQuads(), (predicate, graph) => catalog().relationOf(predicate, graph), Date.now()),
	});
	// Picking and dragging: which node a press, a click or a projection names, and a node's drag, whose machine holds the
	// pin geometry. After release the dragged node's pin persists until the next layout change re-solves and releases it.
	private selectedSubject: string | null = null; // sticky: the current column-view node (via the shared selection system)
	private hoverSubject: string | null = null; // transient: the hovered node
	private preview: TGraphPreview | null = null;
	/** The type a link the reader points at lights, undefined where they don't point at one. */
	#pointedType: string | undefined;
	/** The record a reader points at outside the graph, which the globe turns to. */
	#facing: TFacing | undefined;
	/** The camera's pose before a search framed its found nodes, so clearing the search restores it. */
	#searchPose: TCameraPose | undefined = undefined;
	/** The search the scene draws a node for now: its words and the ids it found, kept so a settle draws the node where the nodes stopped. */
	#search: { words: string; ids: readonly string[] } | undefined = undefined;
	// Ontology (T-Box) mode: the view shows the SCHEMA that drives it: the Class + Property hierarchy from
	// getOntologyQuads: instead of the live instance data. While on, the live feeders (refetch/SSE) are suspended so a
	// streamed batch can't clobber the fixed ontology snapshot; toggling off refetches the live graph.
	private fgRenderer?: TSceneRenderer;
	// Public so the host delegates its `fgCamera` accessor 1:1 (tests project through it and wait for it before driving).
	fgCamera?: TSceneCamera;
	private fgCanvas?: HTMLCanvasElement;
	private fgContainer?: HTMLElement;
	private fgSceneEl?: TSceneElement;
	// three-forcegraph caches each node's 3D object and only rebuilds when the nodeThreeObject accessor reference changes. A node's shape
	// can change without its identity, a chip becoming a box on a view switch, and a change of a lane view's span resizes every box, whose
	// length is built into its geometry: the pipeline flags the next feed to bind the accessor again, a full node rebuild.
	private nodeRebuildPending = false;
	// The sample, its type and size, of which a view that reads whole last requested the next page, so a repaint of that sample doesn't request it again.
	private pagedSample: string | undefined;
	// The ruler of a view that places by date and a dragged bar's ghost, parented like the enclosures.
	private ganttOverlay = new GanttOverlay({
		three: () => aframeThree(),
		parent: () => this.enclosureParent(),
		unitEdges: (T) => {
			this.enclosureCtl.ensureUnitBox(T);
			return this.enclosureCtl.unitEdges(this.mode.onLanes);
		},
		colors: () => ({ text: this.palette.compass.fg, accent: this.palette.compass.accent }),
		laidOut: () => this.markDirty(WAKE_LABEL),
	});

	/** What the marks of objects outside the picture read of the scene, whichever part of the scene states the objects. They stand clear of the marks `beside` returns. */
	#offscreenDeps = (beside: () => readonly TRect[]): TOffscreenObjectsDeps => ({
		three: () => aframeThree() as OffscreenThree | undefined,
		parent: () => this.enclosureParent(),
		camera: () => this.fgCamera,
		canvasRect: () => this.fgCanvas?.getBoundingClientRect(),
		picture: () => this.cameraCtl.picture(),
		worldPerPxAt: (pos) => this.cameraCtl.camera.worldPerPxAt(pos),
		aim: () => this.cameraCtl.controls?.target,
		covers: () => {
			const over = [this.infoEl, this.compassEl, ...this.querySelectorAll<HTMLElement>("#polymorphic-axis-legend, #polymorphic-audio")].flatMap((el) =>
				el === null || el.hidden ? [] : [el.getBoundingClientRect()],
			);
			return [...this.cameraCtl.covers(), ...over, ...beside()].filter(({ left, right }) => right > left); // one that has no size covers nothing, and a hidden one fades out
		},
		shownChanged: () => this.markShown(),
		decorates: () => this.decorates(),
		moves: () => !this.#parts.reducedMotion(),
		colors: () => ({
			text: this.palette.sceneText,
			surface: this.palette.background,
			accent: this.palette.compass.accent,
			highlight: this.activeHighlightColor,
			highlighted: this.palette.highlighted,
			badge: this.palette.badge,
			borderOf: this.palette.borderOf,
			badgeOf: this.palette.badgeOf,
		}),
		markFor: (n) => this.mode.markOf(n),
		chipLabelOf: (n, m) => this.chipLabelOf(n, m),
		labels: this.labels,
		markDirty: (cause) => this.markDirty(cause),
		clock: this.#parts.clock,
	});

	/** A search's virtual node, its links to the nodes the search found, and each found node outside the picture. */
	private searchOverlay = new OffscreenObjects(this.#offscreenDeps(() => []));

	/** What the hovered and the selected record name outside the picture, in 3D (WebGL / WebXR), as `ScenePointer` states it. */
	private offscreenObjects = new OffscreenObjects(this.#offscreenDeps(() => this.searchOverlay.chips()));
	readonly #offscreenMarks = [this.offscreenObjects, this.searchOverlay];

	/** Routes the pointer: clicks, hovers, the marks of objects outside the picture and a node's drop. */
	private pointer = new ScenePointer({
		clock: this.#parts.clock,
		offscreen: this.offscreenObjects,
		found: this.searchOverlay,
		groundPressed: () => this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.GROUND_PRESSED, { bubbles: true, composed: true })),
		nodeMap: () => this.nodeMap,
		links: () => this.currentLinks,
		hoverId: () => this.hoverSubject,
		setHoverId: (id) => {
			this.hoverSubject = id;
		},
		selectedId: () => this.selectedSubject,
		shows: (id) => this.cameraCtl.shows(id),
		engineSettling: () => this.#parts.engine.mode === "settling",
		state: (picked) => this.statePointed(picked),
		applyFocus: () => this.applyFocus(),
		open: (n, e) => this.onNodeClick(n, e),
		openEdge: (l) => this.onEdgeChosen(linkEndId(l.source), l.predicate, linkEndId(l.target)),
		pickRegion: (e): FGNode | undefined => {
			const at = this.pick.groundAt(e);
			const id = at === null ? undefined : this.#spatial.pickShape(at.x, at.y);
			return id === undefined ? undefined : this.nodeMap.get(id);
		},
		releaseDataPin: (id) => {
			this.dataPinnedIds = this.dataPinnedIds.filter((x) => x !== id);
		},
		// A lane view's places are computed, so a drop on it isn't a place the reader chose for the free views.
		pinByUser: (id, at) => {
			if (!this.mode.placesByRecord) this.userPins.set(id, at);
		},
		markShown: () => this.markShown(),
		emitChanged: () => this.emitSceneChanged(),
	});
	/** The marks, the edges and the chips at the picture's edge, which the scene draws from instances. */
	private readonly marks = new SceneMarks({ three: () => aframeThree(), parent: () => this.enclosureParent(), drawn: () => this.instanced(), forward: () => this.lookingAlong() });
	private *instanced(): Iterable<InstancedVisual> {
		for (const { __visual } of this.nodeMap.values()) if (__visual instanceof InstancedVisual) yield __visual;
		for (const { __edge } of this.drawnLinks) if (__edge instanceof InstancedVisual) yield __edge;
		for (const marks of this.#offscreenMarks) yield* marks.visuals();
	}
	/** The unit vector the camera looks along. */
	private lookingAlong(): XYZ | undefined {
		const matrix = this.fgCamera?.matrixWorld;
		if (matrix === undefined) return undefined;
		const { x, y, z } = cameraBasis(matrix.elements).back;
		return { x: -x, y: -y, z: -z };
	}
	private pick = new PickController({
		world: this.ctx,
		three: () => aframeThree(),
		drag: {
			// A node the reader places stays where they drop it on the screen, so the picture isn't framed again under it.
			hold: (nodes) => {
				this.cameraCtl.camera.takeControl();
				for (const { id } of nodes) this.#parts.tween.release(id);
				this.#parts.engine.hold();
			},
			freeze: () => {
				if (!this.#parts.tween.running) this.#parts.engine.freeze(); // a layout still in motion rests the engine as it ends
			},
			dragReschedules: () => this.mode.dragReschedules,
			updateGhost: (n) => {
				const drop = this.mode.dropOf(n);
				if (drop !== undefined) this.ganttOverlay.drawGhost(n, drop);
			},
			clearGhost: () => this.ganttOverlay.clearGhost(),
			commit: (n) => this.commitDrop(n),
			selectedId: () => this.activeSubject,
			dropDataPin: this.pointer.dropped,
			associated: (node, e) => {
				const scope = e.shiftKey ? (this.config.dragScope === DRAG_SCOPE.one ? DRAG_SCOPE.component : DRAG_SCOPE.one) : this.config.dragScope;
				if (scope === DRAG_SCOPE.one) return [node];
				if (scope === DRAG_SCOPE.group) {
					const key = groupKeyOf(node, this.groupBy);
					return [...this.nodeMap.values()].filter((other) => groupKeyOf(other, this.groupBy) === key);
				}
				const maxHops = scope === DRAG_SCOPE.hops1 ? 1 : scope === DRAG_SCOPE.hops2 ? 2 : Number.POSITIVE_INFINITY;
				const ids = connectedComponentOf(
					node.id,
					this.drawnLinks.map((l) => ({ source: linkEndId(l.source), target: linkEndId(l.target) })),
					maxHops,
				);
				return [...ids].flatMap((id) => this.nodeMap.get(id) ?? []);
			},
		},
		tweening: () => this.#parts.tween.running,
		clicked: this.pointer.clicked,
		hovered: this.pointer.hovered,
		nextFrame: (read) => this.#parts.clock.frame(read),
		groundAlong: (origin, along) => this.#spatial.groundAlong(origin, along),
		left: this.pointer.left,
		markDirty: (cause) => this.markDirty(cause),
		teardown: (end) => this.autoTeardown(end),
	});
	/** The controllers of a headset, which pick and choose as the mouse does. */
	private lasers = new LaserPointer({
		now: () => this.#parts.clock.now(),
		pick: (ray) => this.pick.pickAlong(ray),
		hovered: this.pointer.hovered,
		clicked: this.pointer.clicked,
		teardown: (end) => this.autoTeardown(end),
	});
	/** Repaints the scene: the trailing timers of a data change and a layout change, and the feed of the visible model. */
	private repainter = new RepaintController({
		clock: this.#parts.clock,
		reducedMotion: this.#parts.reducedMotion,
		busy: (changing) => this.#reading?.busy(changing),
		canFeed: () => this.canFeed,
		awaitsView: () => this.#spatial.awaiting,
		layoutHeld: () => this.#parts.tween.running || this.pick.drag.dragging,
		inputHash: () => sceneDataHash(this.sceneData()),
		rebuildPending: () => this.nodeRebuildPending,
		rebuildNodes: () => this.forceNodeObjectRebuild(),
		buildModel: () => {
			this.visible.invalidate();
			this.visibleModel();
		},
		pause: () => new Promise((resolve) => void this.#parts.clock.after(0, resolve)),
		nodes: () => [...this.nodeMap.values()],
		empty: () => this.nodeMap.size === 0 && this.model.quads.length === 0,
		toGraphData: (rearrange) => {
			this.readGroupTitles();
			this.#ensureSpatial();
			this.#refreshSpatial();
			return this.pipeline.toGraphData(rearrange);
		},
		hashModel: (nodes, links) => this.pipeline.hashCurrentModel(nodes, links),
		capturePositions: () => this.pipeline.capturePositions(),
		resetForLayout: () => {
			this.parkedPositions.clear(); // layout changes move everything; parked positions would be stale
			this.linkMap.clear(); // layout rebuilds all link objects; old __label refs point at orphaned meshes
		},
		releasePins: () => {
			for (const n of this.nodeMap.values()) {
				n.fx = undefined;
				n.fy = undefined;
			}
		},
		groupAnchors: (nodes) => this.enclosureCtl.recomputeGroupAnchors(nodes),
		pinPlaced: (existing, nodes) => {
			// A held change keeps every record that already stands somewhere, including one the filter brings back to the
			// place it was parked at; a record the graph has never placed settles in.
			this.dataPinnedIds = this.pipeline.holdPlaced(nodes, (id) => existing.has(id), this.holdsPlacesThroughChange).map(({ id }) => id);
		},
		place: (nodes, links, damped, stands) => this.placeNodes(nodes, links, damped, stands),
		settle: () => this.#parts.engine.settle(),
		draw: (nodes, links) => this.renderer?.draw({ nodes, links }),
		markDirty: (cause) => this.markDirty(cause),
		fed: (links) => {
			this.currentLinks = links;
			this.#drawLinks();
			this.#dropGone();
			this.emitSceneChanged();
		},
		afterFeed: (fresh) => {
			this.animateFreshLinks(fresh);
			// Re-assert any active focus once the lib has (re)built the sprites for the new data.
			if (this.hoverSubject || this.selectedSubject) this.reassertFocus();
			this.frameEmbedScope();
		},
		begins: () => this.#beginView(),
		beginTween: (from, nodes) => this.layoutTween.begin(from, nodes),
		endPlacing: () => this.#parts.layout.dispose(),
		laidOut: (failed) => this.#states("layout", failed),
	});
	/** The refusals that stand of what the graph's drawing needs. */
	readonly #refusals = new Map<TDrawingPart, TPageRefusal>();
	/** The ghost tween of a layout change. */
	private layoutTween = new LayoutTweenDriver({
		tween: this.#parts.tween,
		engine: this.#parts.engine,
		clock: this.#parts.clock,
		reducedMotion: this.#parts.reducedMotion,
		nodeOf: (id) => this.nodeMap.get(id),
		nodes: () => this.nodeMap.values(),
		mode: () => this.mode,
		selectedId: () => this.selectedSubject,
		turning: () => this.#spatial.turning,
		userPinned: (id) => this.userPins.has(id),
		focused: () => this.hoverSubject !== null || this.selectedSubject !== null,
		requestFocusAtRest: () => this.requestFocusAtRest(),
		settled: () => this.onLayoutSettled(),
		updateEnclosures: () => this.enclosureCtl.updateEnclosureGeometry(),
	});

	constructor() {
		super(SceneStateSchema, {});
	}

	/** Light DOM: A-Frame element scanners can't reach shadow DOM. */
	createRenderRoot(): HTMLElement {
		return this;
	}

	/** Replace the whole data slice and repaint via the streamed-data path (a trailing coalesce, positions preserved). A host
	 *  whose reader holds the places and the camera through a filter change states "hold", which keeps every record that
	 *  has a place pinned and leaves the camera alone until a change the reader didn't hold arrives. "unshown" states that what changed is of types the graph doesn't show, which ends no read. */
	setModel(model: GraphSceneModel, change: "hold" | "unshown" | null = null): void {
		if (change !== "unshown") {
			this.repainter.endRead();
			if (this.repainter.unplaced && change !== "hold") return this.arrangeModel(model);
			this.holdsPlacesThroughChange = change === "hold";
		}
		this.takeModel(model);
		this.repainter.scheduleData(change !== "unshown");
	}

	/** States whether a read that the reader waits for is under way: the graph isn't at rest until it has ended and what it read is drawn. */
	readUnderWay(underWay: boolean): void {
		if (underWay) this.repainter.awaitRead();
		else this.repainter.readEnded();
	}

	/** Draws a part of a read in progress beside the parts before it, and resolves once it is drawn. The model the host sets once the read has ended is placed. */
	drawPart(model: GraphSceneModel): Promise<void> {
		this.takeModel(model);
		return this.repainter.drawPart();
	}

	/** Replace the data slice and lay out what it selects, as a view change does: the same off-screen solve, then one glide
	 *  from where every record stands to where it lands. The fit is queued for the settle, so it frames where the records
	 *  stop rather than where they stand. A host whose reader holds the places and the camera through a filter change keeps
	 *  `setModel`, which preserves them. */
	arrangeModel(model: GraphSceneModel): void {
		this.repainter.endRead();
		this.holdsPlacesThroughChange = false;
		this.takeModel(model);
		this.cameraCtl.camera.queueFrame(this.mode.fitMove);
		this.repainter.scheduleLayout();
	}

	/** Take the slice a host gives: the data, the actor types its scope needs revealed, and the tasks it reads whole. */
	private takeModel(model: GraphSceneModel): void {
		const was = this.model;
		this.model = model;
		const hides = (key: "hiddenGraphs" | "hiddenPredicates"): boolean => was[key].join() !== model[key].join();
		if (hides("hiddenGraphs") || hides("hiddenPredicates")) this.applyFocus(); // what the reader puts away goes dark while the repaint waits
		// What an edge states changes neither the nodes nor the edges, so the picture isn't laid out again.
		if (!sameNotes(was.edgeNotes, model.edgeNotes)) {
			this.#restateEdges();
			this.#drawReading();
		}
		this.revealEmbedScope();
		this.readTasksWhole();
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
		if (this.graph) this.repainter.scheduleData();
	}

	/** Patch the layout choices. Owns the reframe + node-rebuild + label decisions a config change entails, then repaints:
	 *  node/depth-label changes rebuild visuals via the data path, edge-label changes re-style in place, and layout changes
	 *  trigger a tweened relayout. */
	setConfig(patch: Partial<GraphSceneConfig>): void {
		const prev = this.config;
		this.config = { ...prev, ...patch };
		// A loaded scene draws every mark again in the palette of the mode; one that hasn't loaded reads the mode as it loads.
		if (this.forcegraphEl !== undefined && patch.monochrome !== undefined && patch.monochrome !== prev.monochrome) this.applyTheme();
		// Config seeded before the library laid out its first data: stored only; the first repaint reads it.
		if (!this.canFeed) {
			this.#ensureSpatial();
			this.emitSceneChanged();
			return;
		}
		const { mode } = this;
		const prevMode = this.modes[prev.viewType];
		const viewChanged = mode !== prevMode;
		if (viewChanged) {
			this.userPins.clear();
			this.#viewChange.choose(mode.reframe !== prevMode.reframe || mode.surface !== prevMode.surface ? mode.reframe : mode.fitMove);
			this.#leavesView = true;
			// A view built on ACTORS needs its actors: a hidden actor type leaves the exchange without a participant, so
			// choosing the view reveals them, exactly as it settles the layout options it cannot honour.
			if (mode.lanesAreActors) this.revealActorTypes();
			this.readTasksWhole();
			this.#ensureSpatial();
			this.#placeSpatial();
			// The library holds each node's object, so a view that draws its marks another way, flat on the lanes, headed by an actor's name or centred on its point, builds them again.
			const drawnAs = ({ onLanes, lanesAreActors, elkLayout }: ISceneMode): string => [onLanes, lanesAreActors, elkLayout !== undefined].join();
			if (drawnAs(mode) !== drawnAs(prevMode)) this.nodeRebuildPending = true;
		}
		if (patch.follow !== undefined && patch.follow && !prev.follow && this.activeSubject) this.cameraCtl.follow(this.activeSubject); // turning follow on centres the active node at once
		if (patch.borders !== undefined && patch.borders !== prev.borders) this.#redrawSpatial();
		const projectionChanged = mode.options.includes("projection") && patch.projection !== undefined && patch.projection !== prev.projection;
		if (projectionChanged && !viewChanged) {
			this.#viewChange.choose(mode.fitMove);
			this.#placeSpatial();
		}
		if (this.config.readAsDocument !== prev.readAsDocument || this.config.legend !== prev.legend) this.requestUpdate();
		const zBasisChanged = patch.zBasis !== undefined && patch.zBasis !== prev.zBasis;
		if (zBasisChanged && this.labelAsZ) this.nodeRebuildPending = true;
		const prevLabelAsZ = prevMode.forces.labelAsZ ?? prev.labelAsZ;
		const labelAsZChanged = (patch.labelAsZ !== undefined && patch.labelAsZ !== prev.labelAsZ) || (viewChanged && prevLabelAsZ !== this.labelAsZ);
		const nodeLabelsChanged = patch.nodeLabels !== undefined && patch.nodeLabels !== prev.nodeLabels;
		const edgeLabelsChanged = patch.edgeLabels !== undefined && patch.edgeLabels !== prev.edgeLabels;
		const edgeStyleChanged = patch.edgeStyle !== undefined && patch.edgeStyle !== prev.edgeStyle;
		if (nodeLabelsChanged || labelAsZChanged) this.nodeRebuildPending = true; // the chip text/geometry changes → re-run the shape factory for every node
		if (edgeLabelsChanged) {
			this.focusCtl.applyFocus();
			this.markDirty(WAKE_LABEL);
		}
		if (edgeStyleChanged) this.#rerouteEdges();
		// Tear the boxes down at once when grouping turns off or its axis changes; the next geometry pass draws the new set.
		if ((patch.grouped !== undefined && !this.drawsGroups()) || patch.groupBy !== undefined) this.enclosureCtl.clearEnclosures();
		const flattenChanged = patch.flatten !== undefined && patch.flatten !== prev.flatten;
		const groupedChanged = patch.grouped !== undefined && patch.grouped !== prev.grouped;
		const groupByChanged = patch.groupBy !== undefined && patch.groupBy !== prev.groupBy;
		const optionChanged = LAYOUT_OPTION_KEYS.some((key) => key !== "projection" && LAYOUT_OPTIONS[key].relayout && patch[key] !== undefined && patch[key] !== prev[key]);
		const layoutChanged = viewChanged || projectionChanged || flattenChanged || groupedChanged || groupByChanged || zBasisChanged || optionChanged;
		const pruneChanged = patch.prune !== undefined && patch.prune !== prev.prune;
		// A map that is still loading has no place for a record yet, and lays the records out as it arrives.
		if (layoutChanged && !this.#spatial.awaiting) this.relayout();
		else if (pruneChanged || nodeLabelsChanged || labelAsZChanged) this.repainter.scheduleData();
		this.emitSceneChanged();
	}

	override render(): TemplateResult {
		const legend = this.config.legend ? this.mode.axisLegend() : null;
		// The orbit compass is a minimal wire XYZ indicator in the upper-left, transparent to pointer events. The axis legend
		// shows only where the layout gives the axes meaning (gantt: x is the time span, y the task rows), in a row above the
		// canvas with the compass. The canvas is pinned to its grid cell and clipped: A-Frame may size its buffer larger, but it never overflows or pushes scrollbars, and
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
			${SCENE_STYLES}
			<div id="polymorphic-info" data-concern=${SHU_CONCERNS["graph-pointed"]} hidden></div>
			<div id="polymorphic-canvas" data-concern=${SHU_CONCERNS["polymorphic-graph-container"]}></div>
			<nav id="polymorphic-a11y" data-concern=${SHU_CONCERNS["polymorphic-a11y"]} ${labelledAs("graph guide")} ?data-shown=${this.config.readAsDocument}></nav>
			<canvas id="polymorphic-compass" ${decorative()}></canvas>
			<audio id="polymorphic-audio" data-concern=${SHU_CONCERNS["polymorphic-audio"]} controls hidden></audio>
			${legend ? html`<div id="polymorphic-axis-legend" data-concern=${SHU_CONCERNS["polymorphic-axis-legend"]}>${axisLegendTpl(legend)}</div>` : ""}
		`;
	}

	protected override onRendered(): void {
		if (this.#parts.ended) throw new Error(ENDED_SCENE_REFUSAL);
		// The scene's timers and frames end with it, before the teardowns below release what they read.
		this.autoTeardown(() => this.#parts.end());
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
		const fonts = isOffline() ? carriedLabelFont() : { font: resolvePageAsset(LABEL_FONT_RELATIVE), fallbacks: resolvePageAsset(LABEL_FONT_FALLBACKS_RELATIVE) };
		configureLabelFonts(fonts);
		void this.#readMeasure(fonts);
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
		// The reading states what the canvas draws, so the canvas alone is hidden from assistive technology. The library's Enter VR button beside it keeps its name.
		const canvas = container.querySelector("canvas");
		if (canvas !== null) setAccessible(canvas, { "aria-hidden": "true" });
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
		const drawing = this.#parts.frameLoop(scene, () => {
			frameTime.drew();
			this.lasers.drew();
		});
		this.configureGraph(this.graph);
		// One draw, two media: WebGL shows the graph, the accessible document reads it. The a11y entries drive the same
		// scene entries a pointer does (activate opens, focus highlights), so keyboard and pointer take one path.
		this.#reading = new A11yRenderer({
			region: () => this.querySelector<HTMLElement>("#polymorphic-a11y"),
			notesOf: (l) => this.model.edgeNotes.get(linkKey(l)),
			bars: () => this.actorBars(),
			order: () => this.pipeline.intervals?.order ?? null,
			labelOf: (n) => this.chipLabelOf(n, this.mode.markOf(n)),
			marks: () => ({
				active: this.activeSubject,
				tierOf: this.focusCtl.tierOf(),
				pinned: (id) => this.userPins.has(id),
				shows: this.cameraCtl.picture(),
				drawnHeightPx: this.drawnHeightsPx(),
				offscreen: this.#offscreenShown(),
			}),
			found: () => this.#search?.ids ?? [],
			// The groups the picture draws a box around or heads its lanes with, and the one each node is in.
			groups: () => [...this.enclosureCtl.titles.values()],
			groupOf: (n) => this.enclosureCtl.titles.get(groupKeyOf(n, this.groupBy)),
			monochrome: () => this.effective.monochrome,
			leadsNowhere: (n) => nowhereSaid(n, this.model.quads) !== undefined,
			essentialsOf: (n) => hoverText(n, this.config.zBasis),
			onActivate: (id) => this.openNode(id),
			onEdgeActivate: (sourceId, predicate, targetId) => this.onEdgeChosen(sourceId, predicate, targetId),
			onFocus: (id) => this.setHoveredNode(id ?? null),
			reschedulable: (n) => this.mode.dropOf(n) !== undefined,
			rescheduleOffer: ({ type }) => this.#rescheduleOffers.get(type),
			onReschedule: (n, deltaMs) => this.rescheduleTask(n, deltaMs),
			spatialSummary: () => this.#spatial.summary,
		});
		this.renderer = compositeRenderer(
			threeRenderer(this.graph, (n) => this.nodeObject(n)),
			this.#reading,
		);
		this.renderer.rebuildNodes(); // the node factory reaches the library through the renderer, initially and on every shape change
		this.cameraCtl.fitFrame();

		this.autoTeardown(onReaderAuthorityChanged(() => this.#pictures.forgetRefusals()));
		this.autoTeardown(() => {
			drawing.end();
			frameTime.end();
			this.cameraCtl.end();
			this.ganttOverlay.dispose();
			this.pointer.clearGrace();
			markLinksTo(undefined);
			for (const marks of this.#offscreenMarks) marks.hideImmediate();
			this.#spatial.clear();
			this.#groupTitles.end();
			this.#pictures.dispose();
			this.#audio.visit(undefined);
			this.marks.dispose();
			this.labels.dispose();
			this.#parts.layout.dispose();
			this.enclosureCtl.dispose(); // boxes + the shared unit geometries (the gantt ghost reuses unitEdges but never disposes it)
			// Release the scene's WebGL context deterministically: a context otherwise frees only at GC, and past the
			// browser's concurrent-context cap the OLDEST context is silently lost, closed views must never be able to
			// take a live view's context with them. The renderer exists from the scene's attach, so a scene that ends
			// before it loads releases it too.
			scene.renderer?.dispose?.();
			scene.renderer?.forceContextLoss?.();
			// A-Frame's scene leaves its holder, so it isn't attached again where this element is put back on the page before its host renders another.
			container.replaceChildren();
		});

		this.autoListen(scene, "loaded", () => this.onSceneLoaded(scene, container, drawing, frameTime), { once: true });
	}

	/** Build a node's 3D object: hand the node off to its @type presenter for a backend-neutral mark, then paint it for
	 *  the polymorphic view. The presenter chooses shape/colour/label/role; this view supplies only the medium config. */
	private nodeObject(n: FGNode): unknown {
		const three = aframeThree();
		if (!three) throw new Error("shu-graph-scene: A-Frame's THREE isn't loaded on this page, so a node's object can't be built");
		const mark = this.mode.markOf(n);
		// "Label as z factor" labels each chip with the value that places its depth: the date under a time basis, the
		// connection count under connections, so the z factor reads straight off the graph. Off (or without a value), the usual label.
		const chipLabel = chipText(this.chipLabelOf(n, mark), this.mode.onLanes ? undefined : n.note);
		const visual = nodeVisualOf(mark, chipLabel, three, {
			palette: this.palette,
			highlightColor: this.activeHighlightColor,
			showLabel: this.nodeLabels,
			headerLabel: this.mode.lanesAreActors,
			flat: this.mode.onLanes,
			centred: this.mode.elkLayout !== undefined,
			labels: this.labels,
		});
		this.labelCtl.stale();
		this.focusCtl.lightBuilt(n, visual);
		n.__visual = visual;
		if (isPlaced(n)) Object.assign(visual.object.position, { x: n.x, y: n.y, z: n.z }); // the library moves it there in its next tick, before which it would be drawn at the origin
		visual.setHighlighted(n.id === this.activeSubject, FULL_BURN); // a rebuilt object re-wears the glow if it is the active node
		// A mark drawn at several places keeps its size as it is focused, since a scale would move each repeat from its day.
		n.__baseScale = mark.repeats === undefined ? { x: 1, y: 1 } : undefined;
		n.__k = 1;
		n.__mostK = undefined; // the next frame limits it, where the view does
		// A visual built after the focus was applied wears it from the next pass at rest, however late the library builds it.
		if (this.hoverSubject || this.selectedSubject || this.preview) this.requestFocusAtRest();
		return visual.object;
	}

	/** Keeps the load-time fit, which holds until the reader takes the camera, and stands down while a held filter change keeps the view where
	 *  it is. */
	private keepFitted(): void {
		if (!this.holdsPlacesThroughChange && !this.#viewChange.arranging) this.cameraCtl.keepFitted(this.#parts.tween.running);
	}

	/** What a node's chip reads: the value that places its depth where chips are labelled by it, else its mark's label. */
	private chipLabelOf(n: FGNode, mark: NodeMark): string {
		const label = (this.labelAsZ ? zFactorOf(n, this.config.zBasis).chip : undefined) ?? mark.label;
		return withAxioms(label, this.axioms?.nodes.get(n.id));
	}

	/** What an edge's label reads: its predicate, what the host states of the edge, and the axioms of its property in the DL view. */
	private edgeLabelOf(l: FGLink): string {
		return withAxioms(withNotes(l.predicate, this.model.edgeNotes.get(linkKey(l))), this.axioms?.edges.get(linkKey(l)));
	}

	/** Writes the text of each edge the scene draws again, where what it states changed. */
	#restateEdges(): void {
		for (const l of this.currentLinks) if (l.__label) l.__label.text = this.edgeLabelOf(l);
	}

	/** The DL view's axioms on the nodes and edges the scene draws, or null to draw them without. The chips and the edge
	 *  labels read them, so the same nodes and edges stay in place and only their text changes. */
	setAxioms(axioms: TAxiomOverlay | null): void {
		this.axioms = axioms;
		this.#restateEdges();
		this.nodeRebuildPending = true; // the chip text changes → re-run the shape factory for every node
		this.repainter.scheduleData();
	}

	/** Orient the node visuals to face the camera (each visual turns itself: a chip whole, a bar its names). Runs every frame (without a camera-turn guard): troika builds a chip's geometry on a LATER frame than
	 *  its graphData feed, so a guarded pass would leave a just-built chip in its default orientation until the next camera
	 *  turn: the tilted-label bug. The work is one in-place quaternion copy per chip (without an allocation: the earlier drag lag
	 *  was a per-frame ALLOCATION here, since removed); nodeMap is the live set, so a separate registry doesn't leak. */
	private billboardLabels(): void {
		const q = this.fgCamera?.quaternion;
		if (!q) return;
		for (const n of this.nodeMap.values()) n.__visual?.faceCamera(q);
		this.labels.faceCamera(q);
		for (const label of this.enclosureCtl.labels()) label.faceCamera(q);
		for (const label of this.ganttOverlay.labels()) label.faceCamera(q);
		for (const chip of this.#offscreenMarks.flatMap((marks) => marks.visuals())) chip.faceCamera(q);
		for (const label of this.#spatial.labels()) label.faceCamera(q);
	}

	/** Builds an edge: its line and arrowhead in the focus's colour, and its predicate at its midpoint, which the scene turns to face the camera. The library holds the object that holds the predicate. */
	private edgeObject(l: FGLink): unknown {
		const three = aframeThree();
		if (!three) throw new Error("shu-graph-scene: A-Frame's THREE isn't loaded on this page, so an edge's object can't be built");
		const object = new three.Object3D();
		const label = this.labels.label(this.edgeLabelOf(l), {
			parent: object,
			fontSize: EDGE_LABEL_TEXT_HEIGHT,
			color: this.palette.edgeLabel,
			renderOrder: EDGE_LABEL_RENDER_ORDER,
			anchor: { x: "center", y: "middle" },
			emphasis: false,
			turns: true,
		});
		l.__label = label;
		l.__edge = new EdgeVisual(label, this.mode.linkWidth(l));
		this.focusCtl.lightEdge(l);
		this.labelCtl.stale();
		return object;
	}

	/** Draws each edge again between its marks, along the route the mode gives it now. */
	#rerouteEdges(): void {
		for (const l of this.drawnLinks) {
			const [s, t] = [this.endNode(l.source), this.endNode(l.target)];
			if (isPlaced(s) && isPlaced(t)) this.placeEdge(l, s, t);
		}
		this.markDirty("data");
	}

	/** Draws the edge `l` between its marks, whose centres are `start` and `end`, along the route the mode gives it, which the library's particles follow. */
	private placeEdge(l: FGLink, start: XYZ, end: XYZ): void {
		const route =
			this.#parts.tween.running && this.drawnLinks.length > FAST_TWEEN_EDGE_THRESHOLD
				? ({ start, end, shape: { kind: "line" }, arrowAt: FREE_ARROW_AT } as const)
				: this.mode.routeOf(l, start, end, (at) => this.endNode(at));
		l.__curve = l.__edge?.place(route);
	}

	/** Returns the height in px the picture draws a node at, by its id, as the camera stands now: from the node's mark's extent, its focus scale
	 *  and the camera's scale at it, or null where the node isn't placed or the camera can't measure it. */
	private drawnHeightsPx(): (id: string) => number | null {
		const worldPerPxAt = this.cameraCtl.camera.worldPerPx();
		return (id) => {
			const n = this.nodeMap.get(id);
			const worldPerPx = n === undefined || !isPlaced(n) ? null : worldPerPxAt(n);
			return n === undefined || worldPerPx === null ? null : (2 * markHalfExtent(this.mode.markOf(n), n).ry * drawnK(n)) / worldPerPx;
		};
	}

	/** Returns the node an edge's end `end` names: the node the library holds the edge to, which until the library applies a feed is the
	 *  previous feed's node, a node the new feed may leave out, or the node the graph holds by its id. */
	private endNode(end: string | FGNode): FGNode {
		const n = typeof end === "string" ? this.nodeMap.get(end) : end;
		if (n === undefined) throw new Error(`shu-graph-scene: an edge ends at node ${linkEndId(end)}, which isn't in the graph`);
		return n;
	}

	/** The engine came to rest: releases the data-feed pins, re-asserts an active focus, and draws the enclosures and the settle hook after a data settle. */
	private onEngineStop(): void {
		const cameToRest = this.#parts.engine.engineStopped(); // the governor records that the engine rests
		this.keepFitted();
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
		// Only a stop that ended motion: re-asserting on every stop would keep the scene drawing.
		if (cameToRest && (this.hoverSubject || this.selectedSubject)) this.requestFocusAtRest();
		// After a data settle (not a layout solve: those tween independently), draw enclosures and run the settle
		// hook (queued re-aim + gantt ruler) on the frame the nodes came to rest, not while they were still moving.
		if (!this.#parts.tween.running) {
			if (this.drawsGroups()) this.#parts.clock.frame(() => this.enclosureCtl.updateEnclosureGeometry());
			this.onLayoutSettled();
		}
	}

	private configureGraph(g: FGInstance): void {
		configureLibraryGraph(g, {
			linkWidth: (l) => this.mode.linkWidth(l),
			particleColor: () => this.palette.particle,
			linkDrawn: (l) => this.pipeline.drawsLink(l),
			edgeObject: (l) => this.edgeObject(l),
			placeEdge: (l, { start, end }) => this.placeEdge(l, start, end),
			engineStopped: () => this.onEngineStop(),
		});
	}

	private onEdgeChosen(sourceId: string, predicate: string, targetId: string): void {
		const source = this.nodeMap.get(sourceId);
		if (source === undefined) throw new Error(`the chosen edge ${linkKey({ source: sourceId, target: targetId, predicate })} references a source node absent from the graph`);
		const detail: TGraphEdgeChosen = { key: linkKey({ source: sourceId, target: targetId, predicate }), predicate, declaredBy: source.type };
		this.dispatchEvent(new CustomEvent<TGraphEdgeChosen>(GRAPH_SCENE_EVENT.EDGE_CHOSEN, { detail, bubbles: true, composed: true }));
	}

	/** Places the nodes in the scene's own layout (ELK for structured views, d3-force-3d otherwise). z is assigned from data in
	 *  toGraphData: the time axis in gantt, the recorded-time depth otherwise. */
	private async placeNodes(nodes: FGNode[], links: FGLink[], damped: boolean, stands?: ReadonlyMap<string, XYZ>): Promise<() => void> {
		const activeMode = this.mode;
		const grouped = this.groupingActive();
		const drawnLinks = links.filter((l) => this.pipeline.drawsLink(l));
		const elk = elkInput(activeMode, nodes, drawnLinks, {
			choice: this.config,
			grouped,
			groupBy: this.groupBy,
			rootId: this.activeSubject ?? undefined,
			targetFirst: catalog().targetFirst,
		});
		const context: ForceContext = {
			grouped,
			groupBy: this.groupBy,
			anchors: this.enclosureCtl.anchors,
			lanePlacement: (id) => activeMode.placeOf(id),
			spacing: SPACING_SCALE[this.config.spacing],
		};
		const input = elk ?? layoutInput(nodes, links, context, damped);
		const placing = this.#parts.layout.place(input);
		const arranged = stands && standAt(nodes, stands);
		if (!damped) this.#statesPlacing(nodes.length); // a reader waits for the first layout and for one they chose, and not for a record that arrives
		const result = await placing.finally(() => this.#statesPlacing());
		return () => {
			arranged?.();
			if (elk !== undefined) {
				const places = new Map(nodes.map((n, i) => [n.id, { x: result.places[2 * i] ?? 0, y: result.places[2 * i + 1] ?? 0 }]));
				activeMode.setSolvedLayout(places, result.edgeRoutes);
			} else {
				activeMode.setSolvedLayout(new Map());
			}
			placeAt(nodes, result.places);
		};
	}

	/**
	 * Remove the library simulation's forces, so its ticks only move sprites: a pinned node tracks its pin, an unpinned
	 * one doesn't have velocity and stays put. The layout places the nodes before the feed (placeNodes), never the
	 * library: which is what lets any renderer display the same positions.
	 */
	private removeLibraryForces(): void {
		for (const name of ["link", "charge", "center"]) this.graph?.d3Force(name, null);
	}

	/** Essentials for the node or the edge under the pointer, overlaid above the controls, the mark of each link of the page to the node, and the cursor of a control over one that a press opens. */
	private statePointed({ node, edge }: TPicked): void {
		markLinksTo(node?.isCluster ? { id: node.type } : node); // a cluster stands for records of its type
		const nowhere = node && nowhereSaid(node, this.model.quads);
		if (this.fgCanvas) this.fgCanvas.style.cursor = edge !== undefined || (node !== undefined && nowhere === undefined) ? "pointer" : "";
		if (edge !== undefined) return this.showInfo(linkText(edge, (id) => this.nodeMap.get(id)?.name));
		const essentials = node === undefined || node.isCluster ? null : hoverText(node, this.config.zBasis);
		this.showInfo(essentials !== null && nowhere !== undefined ? `${essentials}\n${READ_STATE.nowhere}: ${nowhere}` : essentials);
	}

	/** Shows `text` overlaid above the controls, or hides the overlay. */
	private showInfo(text: string | null): void {
		this.lasers.state(text);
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

	/** Reschedules the task whose bar the reader dropped, by how far it moved. */
	private commitDrop(node: FGNode): void {
		const drop = this.mode.dropOf(node);
		if (drop !== undefined) this.rescheduleTask(node, drop.movedMs);
	}

	/** The gantt tasks of the quads the scene renders, with the task states the host read. */
	private ganttTasks(): TGanttTask[] {
		return quadsToGanttModel(this.pipeline.renderableQuads(), (predicate, graph) => catalog().relationOf(predicate, graph), this.model.taskStates, this.model.visibleQuads).tasks;
	}

	/** Moves task `node` by `deltaMs`, as `rescheduleWrites` states it: its planned start alone, or its start and end with every task that
	 *  depends on it, and emits the reschedule for the host to write through each record's `edit` link. A pointer drag and the reading's
	 *  controls both reschedule through this. */
	private rescheduleTask(node: FGNode, deltaMs: number): void {
		const updates: RescheduleUpdate[] = rescheduleWrites(
			node.id,
			node.type,
			deltaMs,
			this.ganttTasks(),
			(id) => this.nodeMap.get(id)?.type,
			(type) => taskTimeFields(catalog().type(type)),
		);
		if (updates.length === 0) return;
		// The host persists each vertex + refetches, then calls flushRepaint() so the rescheduled bars redraw at once.
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.RESCHEDULE_REQUEST, { detail: { updates }, bubbles: true, composed: true }));
	}

	/** Cancel the queued streamed-data repaint and repaint now: the host calls this after a reschedule's refetch lands so
	 *  the rescheduled bars and their edges redraw immediately rather than after the trailing coalesce. */
	flushRepaint(): void {
		this.repainter.flush();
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
		// Own the size of the drawing buffer and the camera, while the stylesheet gives the library's wrapper and the canvas their host's size. A genuine
		// resize takes the fov-preserving path (onContainerResize); the rAF watchdog re-asserts aspect-only
		// (syncViewport) so an A-Frame body-sized resize can't persist OR slip in a zoom.
		this.fgRenderer = scene.renderer;
		this.fgCamera = scene.camera;
		this.fgCanvas = container.querySelector("canvas") ?? undefined;
		this.fgContainer = container;
		this.fgSceneEl = scene;
		// three.js calls this as it starts to draw the scene, so every draw shows the marks as they are then.
		(scene.object3D as { onBeforeRender: () => void }).onBeforeRender = () => this.marks.update();
		if (this.fgCanvas === undefined) throw new Error("shu-graph-scene: the scene has no canvas, so a node can't be picked with the pointer");
		this.pick.attach(this.fgCanvas);
		this.lasers.attach(scene);
		this.cameraCtl.fitFrame();
		this.cameraCtl.camera.onContainerResize();
		this.#observers.resizes(container, () => {
			this.markDirty("resize"); // a paused scene must wake to re-fit and redraw on a container resize
			this.cameraCtl.fitFrame();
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

	/** Draws the scene as it stands, without a frame's jobs. */
	private draw(): void {
		if (this.fgSceneEl !== undefined && this.fgCamera !== undefined) this.fgRenderer?.render(this.fgSceneEl.object3D, this.fgCamera);
	}

	/** Draws the orbit compass from the live camera's orientation, in the theme's colours. */
	private drawCompass(): void {
		drawCompass(this.compassEl, this.ctx.camera?.matrixWorld?.elements, this.palette.compass);
	}

	/** Pull the scene background + edge colours from the live theme tokens. */
	private applyTheme(): void {
		this.palette = scenePalette(this.effective.monochrome);
		this.graph?.backgroundColor(this.palette.background);
		for (const l of this.currentLinks) l.__edge?.paint(this.focusCtl.lineColorFor(l).color); // each line and arrowhead in the new theme's colours
		// Labels keep their construction-time colour; recolour them in place: a graphData re-feed would
		// reheat the layout (and the unchanged-model skip would suppress it anyway, leaving labels bg-on-bg).
		for (const l of this.currentLinks) if (l.__label) l.__label.color = this.palette.edgeLabel;
		this.enclosureCtl.clearEnclosures(); // the next geometry pass draws each box and its title in the new palette
		if (this.focusId) this.applyFocus(); // re-assert focus colours under the new theme
		for (const marks of this.#offscreenMarks) marks.redraw();
		// U-DECISION: a theme change rebuilds every node's object with the new palette, since a painted mark's canvas holds its
		// colours and typeface. The feed holds each placed node where it is, so a rebuild doesn't move the layout.
		if (this.graph !== undefined && this.nodeMap.size > 0) {
			this.nodeRebuildPending = true;
			this.repainter.scheduleData();
		}
		this.updateLaneAxis(); // the ruler is drawn again in the new palette
		this.#refreshSpatial();
		this.markDirty("theme");
	}

	/** Apply the focus, and have the breath take the glows it set on the next tick, so a change of focus is drawn with its
	 *  glow in one wake rather than a second one a beat later. */
	private applyFocus(): void {
		this.focusCtl.applyFocus();
		this.markShown();
		this.gate.redrawBreath();
	}

	/** Takes the write a reschedule of each type's tasks calls, as the host offers it, and draws the reading again where the lock of one changed. */
	setRescheduleOffers(offers: ReadonlyMap<string, OfferedStep | undefined>): void {
		const before = this.#rescheduleOffers;
		this.#rescheduleOffers = offers;
		if ([...offers].some(([type, offered]) => offered?.lacks !== before.get(type)?.lacks)) this.#drawReading();
	}

	/** Draws the reading of the nodes and edges the scene holds now. */
	#drawReading(): void {
		this.#reading?.draw({ nodes: [...this.nodeMap.values()], links: this.currentLinks });
	}

	/** States what the picture shows of the nodes in both media: the reading's marks. */
	private markShown(): void {
		this.labelCtl.stale();
		this.#reading?.mark();
	}

	/** Selects the links the picture draws as lines. A globe draws the arc of a link between two places in place of its line, which would run through the globe. */
	#drawLinks(): void {
		this.drawnLinks = this.currentLinks.filter((l) => this.pipeline.drawsLink(l) && !this.#spatial.drawsArc(linkEndId(l.source), linkEndId(l.target)));
	}

	/** Ends what the picture shows of a record that left the graph: its marks at the edge, and the hover on it with its panel. */
	#dropGone(): void {
		for (const marks of this.#offscreenMarks) marks.retain((id) => this.nodeMap.has(id));
		this.#pictures.retain((id) => this.nodeMap.has(id));
		this.#visitAudio();
		if (this.pointer.retain()) this.requestFocusAtRest(); // what the hover dimmed lights again
	}

	/** What the reading states of the objects outside the picture that are marked at its edge. */
	#offscreenShown(): TOffscreenShown {
		const [own, search] = [this.offscreenObjects.shown, this.searchOverlay.shown];
		const record = own?.record ?? search?.record;
		return { ...(record !== undefined && { record }), objects: new Set([...(own?.objects ?? []), ...(search?.objects ?? [])]) };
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

	/** Start the scene's frame loop: the frame jobs, and the gate that draws while something moves and rests otherwise. */
	private startFrameLoop(scene: TSceneElement, drawing: TGraphFrameLoop, frameTime: TGraphFrameTime): void {
		// The frame's jobs, declared with their cadences in one place (see FrameScheduler).
		this.#parts.frame.add("controls", () => this.cameraCtl.update(), EVERY_FRAME);
		this.#parts.frame.add("compass", () => this.drawCompass(), 2);
		this.#parts.frame.add("retarget-magnify", () => this.focusCtl.retargetMagnify(), 15);
		this.#parts.frame.add("magnify", () => this.focusCtl.updateMagnify(), EVERY_FRAME);
		this.#parts.frame.add("limit-labels", () => this.focusCtl.limitLabels(), EVERY_FRAME);
		this.#parts.frame.add("light", () => this.#parts.light.update(), EVERY_FRAME);

		this.#parts.frame.add(
			"offscreen",
			() => {
				for (const marks of this.#offscreenMarks) marks.tick();
			},
			EVERY_FRAME,
		);
		this.#parts.frame.add("labels", () => this.labelCtl.frame(), EVERY_FRAME);
		this.#parts.frame.add("billboard", () => this.billboardLabels(), EVERY_FRAME); // troika labels are meshes, orient them to the camera each frame
		this.#parts.frame.add(
			"layout-tween",
			() => {
				this.layoutTween.update();
				this.#viewChange.step();
			},
			EVERY_FRAME,
		);
		// Track the group containers on a throttled cadence WHILE the layout is settling, so they form and follow the
		// nodes instead of popping in only at full stop (a large graph's settle is otherwise a long wait). Nodes are
		// anchor-seeded with real positions from the first frame, so the frames don't flash at z=0; the final
		// draw still lands on onEngineStop. Skipped once frozen, while a node is being dragged (the drag owns the pins),
		// and when grouping is off.
		this.#parts.frame.add(
			"enclosure-track",
			() => {
				if (this.drawsGroups() && this.#parts.engine.mode !== "frozen") this.enclosureCtl.updateEnclosureGeometry();
			},
			8,
		);
		this.gate.start(() => scene.renderer, drawing, frameTime);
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
			this.repainter.flush();
		});
	}

	// An embedded mount's requested scope (scopeToType with a focusType), applied in stages as the data arrives.
	private embedScope?: { focusType: string | undefined; revealed: boolean };

	/** Embedded mount (the host forwards a product's focusType): scope the view to the SCHEMA, only the Class + Property
	 *  chips visible, and frame it once it settles, around the focus type's node or, where none is stated, the whole schema.
	 *  The host controls the filter, so the reveal is emitted as graph-scope-revealed; this owns only the camera. */
	scopeToType(focusType: string | undefined): void {
		this.embedScope = { focusType, revealed: false };
		this.revealEmbedScope();
	}

	/** In a view that reads whole the types it places, requests the next page of a type whose sample leaves tasks out, once per sample:
	 *  the host raises the limit to its ceiling, past which the counts state what the sample omits. */
	private readTasksWhole(): void {
		if (!this.mode.readsTasksWhole) return;
		const omitting = clusterOmittingTasks(this.model.clusters, this.ganttTasks());
		const sample = omitting && `${omitting.type}:${omitting.sampledCount}`;
		if (omitting === undefined || sample === this.pagedSample) return;
		this.pagedSample = sample;
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.CLUSTER_EXPAND, { detail: { type: omitting.type }, bubbles: true, composed: true }));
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
		if (scope.focusType === undefined ? this.nodeMap.size === 0 : !this.nodeMap.has(scope.focusType)) return;
		this.embedScope = undefined;
		// Queued, not framed here: this runs on a repaint, with the feed's nodes still piled at the origin, so framing now
		// fits a bounding box barely bigger than one node and leaves the camera right over it. The camera applies a
		// queued reframe on the settle: the once-only frame, on the laid-out graph.
		this.cameraCtl.camera.queueFrame(FRAME.front);
	}

	/** Reads what a text takes in `fonts`, by which a mark is sized. Until a font that can't be read is, the graph is sized by one the page has. */
	async #readMeasure(fonts: TLabelFonts): Promise<void> {
		const again = async (): Promise<void> => {
			await this.#readMeasure(fonts);
			this.nodeRebuildPending = true;
			this.repainter.scheduleLayout();
		};
		try {
			this.#measure = await drawnMeasure(fonts);
			this.#states("label font");
		} catch (cause) {
			this.#measure = await labelMeasure([]);
			this.#states("label font", { cause, again: () => void again() });
		}
	}

	/** States to the host that `count` nodes are being placed, or that none are. */
	#statesPlacing(count?: number): void {
		this.dispatchEvent(new CustomEvent<number | undefined>(GRAPH_SCENE_EVENT.PLACING, { detail: count, bubbles: true, composed: true }));
	}

	/** States to the host that `part` of the graph's drawing failed, with the control that lays the graph out again, or that it is as it should be. */
	#states(part: TDrawingPart, failed?: TFailedWork, does: string = LAY_OUT_AGAIN): void {
		if (failed !== undefined) this.#refusals.set(part, { error: errorDetail(failed.cause), remedy: doPageAgain(does, failed.again) });
		else if (!this.#refusals.delete(part)) return;
		this.dispatchEvent(new CustomEvent<readonly TPageRefusal[]>(GRAPH_SCENE_EVENT.REFUSED, { detail: [...this.#refusals.values()], bubbles: true, composed: true }));
	}

	/** Emit the control-bar inputs the host renders: the group-by axes and paint options derived from the visible model,
	 *  whether the active view suppresses grouping, the node/edge counts, the latest step, and the axis legend. Also
	 *  refreshes this scene's own axis-legend chrome. */
	private emitSceneChanged(): void {
		const links = this.currentLinks;
		const hidden = new Set(this.model.hiddenGraphs);
		// A higher limit doesn't show a record of a type the reader hid, so none is stated as omitted.
		const left = this.model.clusters.filter(({ type }) => !hidden.has(type)).map(omittedOf);
		const omitted = { total: left.reduce((sum, c) => sum + c.total, 0), saturated: left.some((c) => c.saturated) };
		const relTypes = new Set(links.map((l) => l.predicate)).size;
		// Building the visible model sets the prune count, so the count matches the nodes drawn.
		const references = this.visibleModel().nodes.filter((node) => node.properties[REFERENCE_MARK] === true).length;
		const detail: GraphSceneChangedDetail = {
			groupByAxes: this.groupByAxes,
			forces: this.mode.forces,
			offersGrouping: this.mode.offersGrouping,
			options: this.mode.options,
			paintOptions: availablePaints(this.model.visibleQuads, (predicate, graph) => catalog().relationOf(predicate, graph), this.model.taskStates),
			counts: { nodes: this.nodeMap.size - references, references, edges: links.length, relTypes, asGroups: this.pipeline.asGroups.size, omitted, pruned: this.visible.pruned },
			latestStep: latestStep(this.model.clusters, this.model.visibleQuads),
			axisLegend: this.mode.axisLegend(),
			reschedulable: [...new Map([...this.nodeMap.values()].filter((n) => this.mode.dropOf(n) !== undefined).map(({ type, id }) => [type, id]))].map(([label, id]) => ({
				label,
				id,
			})),
			pins: this.getUserPins(),
		};
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.SCENE_CHANGED, { detail, bubbles: true, composed: true }));
		this.requestUpdate(); // refresh the scene's own axis-legend chrome
	}

	// X-DECISION: a graph pruned to one record's way draws nothing beside it, so the record marked there dims no other: a person reads the whole way, and the mark is its glow.
	/** What is focused: hover previews the hovered neighbourhood before falling back to the selected node, where the graph draws more than one record's way. */
	private get focusId(): string | null {
		return this.hoverSubject ?? (this.model.about !== undefined && this.config.prune ? null : this.activeSubject);
	}

	/** The colour a glow is built with: the one it holds while the breath rests, so a mark built again at rest keeps the glow it had. */
	private get activeHighlightColor(): string {
		return glowColorAt(RESTING_INTENSITY, this.palette.glowRamp);
	}

	/** The selected subject IF it is in the graph. A selection made elsewhere (a reply column, a search) can name a node
	 *  this graph does not show, filtered out by type, dropped by prune, or never fetched. The graph then doesn't have an active node:
	 *  the graph carries on exactly as it is, rather than dimming every node against a focus that is not on screen or
	 *  following a node that cannot be seen. The selection itself is untouched, so hiding and re-showing the type brings
	 *  the active node back. */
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

	/** Whether decorative motion (the breath, a newcomer's grow-in, particles on fresh links) may run: not while the
	 *  regulator rests it, since a frame then takes longer than decoration may. */
	private decorates(): boolean {
		return !this.#parts.reducedMotion() && this.gate.decorating;
	}

	/** Particles run along the links a feed brought, twenty at most, as decorative motion. Each particle wakes the scene for the frames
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

	/** The inputs the visible model and its placement read, which a repaint hashes before it builds the model. */
	private sceneData(): TSceneData {
		const { visibleQuads, clusters, hiddenGraphs, hiddenPredicates, site, timeCursor, references, about, nodeNotes } = this.model;
		const options = {
			flatten: this.flatten,
			grouped: this.groupingActive(),
			groupBy: this.groupBy,
			zBasis: this.config.zBasis,
			labelAsZ: this.labelAsZ,
			...layoutChoiceOf(this.config),
		};
		return {
			quads: visibleQuads,
			clusters,
			hiddenGraphs,
			hiddenPredicates,
			prune: this.config.prune,
			about,
			site,
			roleRels: [...catalog().roleEdges],
			groupRels: catalog().categoryFields,
			references,
			nodeNotes,
			viewType: this.config.viewType,
			options,
			timeCursor,
		};
	}

	private visibleModel(): GraphModel {
		return this.visible.model;
	}

	/** Request that the host show the actor types, through the same reveal the schema scope uses. A no-op when they are all
	 *  shown already, so choosing the view repeatedly doesn't change the types shown. */
	private revealActorTypes(): void {
		const hidden = new Set(this.model.hiddenGraphs);
		const showing = [...this.model.knownClusters.keys()].filter((t) => !hidden.has(t));
		const types = catalog()
			.actorTypes(showing)
			.filter((t) => hidden.has(t));
		if (types.length === 0) return;
		this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.SCOPE_REVEALED, { detail: { types }, bubbles: true, composed: true }));
	}

	/** The lanes the active view's actors head, each with the records on it in the order the layout places them: what the accessible
	 *  document reads, so the document and the picture give one account. Null off a view whose lanes are actors. */
	private actorBars(): readonly TIntervalLane[] | null {
		const lanes = this.pipeline.intervals?.lanes;
		return lanes === undefined || lanes.length === 0 ? null : lanes;
	}

	private onNodeClick(n: FGNode, e?: MouseEvent): void {
		const opens = nodeOpens(n, this.model.quads);
		if ("cluster" in opens) {
			this.dispatchEvent(new CustomEvent(GRAPH_SCENE_EVENT.CLUSTER_EXPAND, { detail: { type: opens.cluster }, bubbles: true, composed: true }));
			return;
		}
		if ("nowhere" in opens) return;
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
			}
			// Follow moves at CLICK time: the selection only returns after the column's async load, and does not re-fire for
			// an already-selected subject: the camera must not wait on either. Choosing a node is what moves a following
			// camera, so a pan or orbit afterwards stands until a node is chosen. The selected node chosen again while it is
			// outside the picture, as by its mark at the edge, comes back into the picture, whether or not the camera follows.
			if (n.id === this.selectedSubject ? !this.cameraCtl.shows(n.id) : this.config.follow) this.cameraCtl.follow(n.id);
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
	 * which depends on where the camera stands). Returns false if absent. */
	openNode(id: string): boolean {
		const n = this.nodeMap.get(id);
		if (!n) return false;
		this.onNodeClick(n);
		return true;
	}

	/** Set or clear the hovered node as a keyboard reader's focus on an entry of the reading does: the real focus pass, the
	 *  same effect a pointer hover has. */
	setHoveredNode(id: string | null): void {
		this.requestFocusAtRest(); // a hover without a pointer over the canvas must still wake the paused loop
		this.pointer.focused(id === null ? null : (this.nodeMap.get(id) ?? null));
	}

	/** Hovers the node of the record that a link the reader points at names, as the pointer on the node does, and returns to what was hovered before once the link they point at isn't to a record the graph draws.
	 *  For a link to a type, or to a record the graph doesn't draw, it lights the nodes of the type, as the type's entry in the legend does, since one of them stands for the record. A graph that follows shows the node where it is read, and then returns its view. */
	pointRecord(record: TPointedRecord | null): void {
		const node = record === null ? undefined : this.nodeMap.get(record.id);
		this.requestFocusAtRest();
		const named = node === undefined || (record?.type !== undefined && node.type !== record.type) ? null : node;
		this.pointer.linked(named);
		const type = named === null ? (record?.type ?? record?.id) : undefined;
		const lit = type !== undefined && [...this.nodeMap.values()].some((drawn) => drawn.type === type) ? type : undefined;
		if (lit !== this.#pointedType) this.setPreview(lit === undefined ? null : { type: lit });
		this.#pointedType = lit;
		this.#face(named?.id); // before the camera, which shows the node once the globe has turned it
		this.cameraCtl.point(named?.id ?? null);
	}

	/** Turns the globe to the node `id` as a reader points at it elsewhere, whether or not the graph follows, since a place on its far side can't be seen otherwise, and back to the chosen record without one. A view whose ground doesn't turn stays. */
	#face(id: string | undefined): void {
		const [before, camera] = [this.#spatial.frame?.rotation, this.fgCamera?.quaternion];
		if (this.#facing?.id === id) return;
		this.#facing = id === undefined || camera === undefined ? undefined : { id, camera: { x: camera.x, y: camera.y, z: camera.z, w: camera.w } };
		if (before === undefined) return;
		const after = this.#placeSpatial()?.rotation;
		if (after !== undefined && !isSameTurn(before, after)) {
			this.#viewChange.turn();
			this.relayout();
		}
		this.#drawSpatial();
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
			}
		}
		this.selectedSubject = subject;
		// The globe turns to the record, so its place and every other mark's change.
		const placed = subject === previous ? undefined : this.#placeSpatial();
		if (placed?.rotation !== undefined) this.relayout();
		this.#drawSpatial();
		const n = subject ? this.nodeMap.get(subject) : undefined;
		if (n) {
			n.fx = n.x;
			n.fy = n.y;
		}
		if (this.config.follow && subject && subject !== previous) this.cameraCtl.follow(subject); // a NEW active node centres; re-asserting the same one leaves the camera where the reader put it
		if (placed !== undefined) this.#drawReading();
		this.#visitAudio();
		this.reassertFocus();
		this.pointer.rest();
	}

	/** Plays the active record's audio, whether the reader chose the record or the graph received it after an address named it. */
	#visitAudio(): void {
		this.#audio.visit(recordAudio(this.visibleModel(), this.selectedSubject));
	}

	/** Light what a preview names and dim the rest: a type hovered in the host's filter legend, or nodes the host names.
	 *  Null clears the preview. */
	setPreview(preview: TGraphPreview | null): void {
		this.preview = preview;
		this.reassertFocus();
	}

	/** The drawn nodes, as the scene holds them. */
	drawnNodes(): Iterable<FGNode> {
		return this.nodeMap.values();
	}

	/** The id of the currently active (selected) node, or null when none is selected. */
	activeNodeId(): string | null {
		return this.activeSubject;
	}

	/** The node a search draws: the words it states and the ids it links, as the scene draws them, undefined without a search.
	 *  A found node is read through this link set, never through a colour or a glow. */
	searchNode(): { words: string; found: string[] } | undefined {
		const search = this.#search;
		return search === undefined ? undefined : { words: search.words, found: [...search.ids] };
	}

	/** A search draws one virtual node that states its words and is linked to every node it found, which `OffscreenObjects`
	 *  draws, and frames the camera on the found nodes together with that node, which stands clear of the
	 *  marks the picture draws. The node is scene content, never a record. Null clears the search, removes the node and its
	 *  links, and restores the camera's last framing and the view. */
	setSearch(search: { words: readonly string[]; ids: readonly string[] } | null): void {
		if (search === null) {
			const pose = this.#searchPose;
			[this.#searchPose, this.#search] = [undefined, undefined];
			this.searchOverlay.hide();
			if (pose !== undefined) this.cameraCtl.restorePose(pose);
			return this.pointer.rest();
		}
		// The pose is taken once, on the search's first framing: a later keystroke frames the previous search's framing, and
		// re-capturing then would leave the cleared field restoring that instead of the framing the reader had.
		if (this.#searchPose === undefined) this.#searchPose = this.cameraCtl.capturePose() ?? undefined;
		this.#search = { words: search.words.join(" "), ids: search.ids };
		// The node's place is read off the screen the search's framing leaves, so the found nodes are framed first, the node is
		// placed against that picture, and the framing is taken again to hold both.
		this.cameraCtl.frameSubjects(search.ids);
		this.cameraCtl.frameSubjects(search.ids, this.searchPlaces());
		this.showSearchNode();
		this.pointer.rest();
	}

	/** The search's node, to frame with the nodes it found: nothing where the scene can't place it yet. */
	private searchPlaces(): XYZ[] {
		const drawn = this.searchNodeDrawing();
		return drawn === undefined ? [] : [drawn.node];
	}

	/** The search's node and its links, standing clear of every mark the picture draws: the marks the scene holds with what each
	 *  draws about its place, the chip the overlay draws for the search's words, and the screen the camera holds now. Undefined
	 *  without a search, or without a camera and canvas to read those on. */
	private searchNodeDrawing(): { node: FGNode & XYZ; links: FGLink[] } | undefined {
		const search = this.#search;
		const screen = this.screen();
		if (search === undefined || screen === undefined) return undefined;
		const chip = { width: offscreenChipWidth(search.words), height: OFFSCREEN_CHIP_HEIGHT };
		return searchNodeOf(search.words, search.ids, this.nodeMap, { marks: this.drawnMarks(), chip, screen });
	}

	/** The screen the camera draws on now, or undefined without a camera and canvas to read it on. */
	private screen(): TScreen | undefined {
		const canvas = this.fgCanvas?.getBoundingClientRect();
		const camera = this.fgCamera;
		const three = aframeThree();
		if (canvas === undefined || camera === undefined || three === undefined || camera.matrixWorld === undefined) return undefined;
		camera.updateMatrixWorld?.(true);
		const { right, up } = cameraBasis(camera.matrixWorld.elements);
		const probe = new three.Vector3();
		return {
			right,
			up,
			drawsAt: (at) => {
				probe.set(at.x, at.y, at.z);
				return ndcToClient(probe.project(camera), canvas);
			},
			worldPerPxAt: this.cameraCtl.camera.worldPerPx(),
			canvas,
		};
	}

	/** The label of each placed node as the picture draws it at its natural size, and the canvas. Undefined where the reader hides the labels, and in
	 *  a lane view, whose lanes keep its marks apart at the size time gives them. */
	private drawnLabels(): { labels: TDrawnLabel[]; canvas: TCanvasRect } | undefined {
		// C-DECISION: a lane view's labels keep their natural size, since a bar's size states its time and a scale would state another.
		const screen = this.nodeLabels && !this.mode.onLanes ? this.screen() : undefined;
		if (screen === undefined) return undefined;
		return { labels: this.labelCtl.natural(screen), canvas: screen.canvas };
	}

	/** Every mark the scene draws: each placed node's place, and what its mark draws about that place at the size the focus puts
	 *  on it now. */
	private drawnMarks(): TDrawnMark[] {
		return [...this.nodeMap.values()].flatMap((n) => (isPlaced(n) ? [{ at: { x: n.x, y: n.y, z: n.z }, extent: scaledExtent(this.mode.extentOf(n), drawnK(n)) }] : []));
	}

	/** Draws the search's virtual node clear of the marks the picture draws, where its found nodes stand now. A found node outside
	 *  the viewport comes into the view as the overlay's chip at the view's edge; one inside it keeps the drawn link to the node. */
	private showSearchNode(): void {
		const found = this.searchNodeDrawing();
		if (found === undefined) return this.searchOverlay.hide();
		this.searchOverlay.show({ record: { node: found.node, label: found.node.name }, objects: neighbourhoodOf(found.node.id, this.nodeMap, found.links) });
	}

	/** A mode/dimensionality change (flatten/dag/group): coalesce into one debounced ghost tween (see repaintLayout). */
	private relayout(): void {
		if (!this.graph) return;
		this.repainter.scheduleLayout();
	}

	/* Visual-graph navigation, exposed imperatively so a keyboard shortcut or a button drives ONE path. These are the ONLY
	 * sanctioned camera changes: the explicit, user-initiated re-framing. Another change (a
	 * node click, focus, data feed, or a resize) may not reset the zoom: the graph never auto-determines its framing. */

	/** Re-frame so the whole graph fits the viewport: the "fit" button/step, view-relative: the mode states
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
		this.#refreshSpatial();
		this.#viewChange.rests();
		if (this.#viewChange.arranging) return; // the view that rests is about to be left
		if (this.drawnLinks.length > FAST_TWEEN_EDGE_THRESHOLD) this.#rerouteEdges();
		this.cameraCtl.settled();
		this.updateLaneAxis();
		if (this.#search !== undefined) this.showSearchNode(); // the found nodes moved: the node and its links follow where they stop
		this.pointer.rest();
	}

	/** Whether the active view draws the store's count of each cell, which `setCellCounts` hands it. */
	get countsStore(): boolean {
		return this.mode.countsStore;
	}

	/** Draws the globe's columns from the store's count of each cell, or, without one, from the records the page has loaded. */
	setCellCounts(counts: readonly TCellCount[] | undefined): void {
		this.#cellCounts = counts;
		this.#redrawSpatial();
	}

	/** Draws the map or the globe again over the places its records hold, and states it again in the reading. */
	#redrawSpatial(): void {
		if (this.#refreshSpatial() !== undefined) this.#drawReading();
	}

	#ensureSpatial(): void {
		this.#spatial.activate(this.mode.surface, () => {
			this.#placeSpatial();
			this.#leavesView = true;
			this.relayout();
		});
	}

	/** Whether the picture still shows a view other than the chosen one. */
	#leavesView = false;
	/** Has the picture leave the view before a change and draw the chosen one, as its records set out for their places. */
	#beginView(): void {
		if (this.#leavesView) {
			// The chosen view may force options the one before it honoured, such as a lane view, which settles grouping.
			if (this.mode.forces.grouped === false) this.enclosureCtl.clearEnclosures();
			this.offscreenObjects.hide(); // its marks are at the edge of the picture being left, and the new layout's rest shows them again
			this.graph?.linkWidth((l) => this.mode.linkWidth(l)); // builds each edge again, at the new view's width, along its route
		}
		this.#leavesView = false;
		this.#viewChange.begin();
	}

	#spatialCatalog(): TSpatialCatalog {
		return {
			typeMeta: (type) => {
				if (!hasCatalog()) return undefined;
				const info = catalog().type(type);
				return info === undefined ? undefined : { rels: info.properties, edges: info.declared.edges };
			},
		};
	}

	/** Places the records on the map or the globe again and draws it. */
	#refreshSpatial(): TSpatialSurfaceFrame | undefined {
		const frame = this.#placeSpatial();
		this.#drawSpatial();
		return frame;
	}

	/** Draws the map or the globe as it was placed last. While a change is arranged the picture keeps the view before it. */
	#drawSpatial(): void {
		if (this.mode.surface === undefined || this.#viewChange.arranging) return;
		this.#spatial.draw();
		this.#drawLinks();
	}

	/** Places the records on the map or the globe, which the picture shows once they set out for it. */
	#placeSpatial(): TSpatialSurfaceFrame | undefined {
		const model = this.visibleModel();
		const frame = this.#spatial.place(() => ({
			...model,
			catalog: this.#spatialCatalog(),
			palette: this.palette,
			borders: this.config.borders,
			projection: this.config.projection,
			selectedId: this.selectedSubject,
			facing: this.#facing,
			cells: this.#cellCounts,
			pictures: this.#picturesOf(model),
			xrPresenting: this.fgRenderer?.xr?.isPresenting === true,
		}));
		if (frame !== undefined) {
			this.markDirty(WAKE_LABEL);
			this.requestUpdate();
		}
		return frame;
	}

	/** The pictures of the placed records that the store holds, after it is asked for each. */
	#picturesOf(model: GraphModel): TPictureInput[] {
		const placed = placedDepictions(model, this.#spatialCatalog());
		this.#pictures.keep(placed.map(({ source }) => source));
		return placed.flatMap(({ id, latitude, longitude, source }) => {
			const bitmap = this.#pictures.bitmap(source.id);
			return bitmap === undefined ? [] : [{ id, latitude, longitude, bitmap }];
		});
	}

	/** States why a picture isn't shown, where one was refused. */
	#statesPictures(): void {
		const [first] = this.#pictures.refusals();
		this.#states("pictures", first && { cause: `${first.id}: ${first.error}`, again: () => this.#pictures.forgetRefusals() }, READ_PICTURES_AGAIN);
	}

	/** Draw the ruler of a view that places records by their dates, and take it off screen for one that does not, so a
	 *  view switch cannot leave the previous view's ruler behind. A sequence's lifelines are the actor chips themselves,
	 *  so it doesn't need an overlay of its own. */
	private updateLaneAxis(): void {
		const ruler = this.pipeline.intervals?.ruler;
		if (ruler) this.ganttOverlay.drawAxis(ruler);
		else this.ganttOverlay.clearAxis();
	}

	/** Expands the scene in place: `grow` gives the scene's element more of the page, and every node stays at its pixel on the page. */
	expandInPlace(grow: () => void): void {
		this.recordExpansion(true, () => this.cameraCtl.expandInPlace(grow));
	}

	/** Returns the scene to the place `shrink` gives it back, each node at its pixel on the page. */
	collapseInPlace(shrink: () => void): void {
		this.recordExpansion(false, () => this.cameraCtl.collapseInPlace(shrink));
	}

	/** Runs `change`, which gives the scene another box of the page, and records how far a node moved from its pixel. */
	private recordExpansion(expanded: boolean, change: () => void): void {
		const refitted = !expanded && !this.cameraCtl.camera.holdsPicture;
		const before = [...this.nodeMap.keys()].map((id) => ({ id, was: this.pick.project(id) }));
		change();
		const moves = before.flatMap(({ id, was }) => {
			const now = this.pick.project(id);
			return was === null || now === null ? [] : [Math.hypot(now.x - was.x, now.y - was.y)];
		});
		if (moves.length > 0) recordViewBlip(this, GRAPH_EXPANSION_BLIP, Math.max(...moves), { expanded, refitted, nodes: moves.length });
	}

	/** Rotate to a head-on aim: `xy` faces the layout plane (the front default), `z` faces the depth axis (time reads left→right). */
	rotateTo(aim: "xy" | "z"): void {
		this.cameraCtl.rotateTo(aim);
	}

	/** Where the camera stands: its position and what it looks at, or null before it exists. A host reads the framing the
	 *  scene holds, which is what a re-frame changes and a hold keeps. */
	cameraPose(): TCameraPose | null {
		return this.cameraCtl.capturePose();
	}

	/** The records the visible graph draws, which a copy of the graph takes: those its quads describe, of every record the store holds of the types it shows. */
	shownRecords(): TShownRecords {
		const hidden = new Set(this.model.hiddenGraphs);
		const total = this.model.clusters.reduce((sum, { type, totalCount }) => sum + (hidden.has(type) ? 0 : totalCount), 0);
		const drawn = () => recordsOfQuads(this.model.visibleQuads.filter((quad) => !hidden.has(quad.namedGraph) && !marksReference(quad)));
		return {
			of: counted(total),
			rows: () => drawn().map(({ label, id, fields, edges, level }) => ({ ...heldNodeOf(label, fields, edges, level), [NODE_KEY.id]: recordIri(label, id) })),
		};
	}

	/** What a reader is looking at, for a reader who is not looking at it: how much the graph draws of each type, the statements about the node they are on, and the call that reads every one. */
	summarizeForContext(): TLinkedData | null {
		const { nodes, edges } = this.visibleModel();
		const description = this.#spatial.summary;
		return {
			...visibleGraphLd({ nodes: nodes.length, edges: edges.length }, this.model, this.activeSubject),
			...(description === undefined ? {} : { description }),
			[PAGE_TERMS.next]: readsEveryStatement({ perTypeLimit: this.model.perTypeLimit, accessLevel: appAccessLevel(), window: this.model.window }),
		};
	}
}

defineElement(SHU_TAG.GRAPH_SCENE, ShuGraphScene);
