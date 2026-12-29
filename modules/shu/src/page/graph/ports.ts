/**
 * The ports of the graph view. `page/graph/root.ts` builds the frame loop, the engine pacing, the frame timing and the
 * context document, one set per scene; the scene's parts read the renderer contract and the render world as types. The
 * scene requests every timer and frame through the page's clock and observes its size through the page's observer, so the
 * scene and its parts don't perform I/O.
 */
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Vec3 } from "./components/enclosure.js";
import type { TIntervalInput, TIntervalModel } from "./derivations/interval-model.js";
import type { NodeMark } from "./domains/graph-scene.js";
import type { FGLink, FGNode, TEdgeRoute, TExtent, XYZ } from "./domains/graph-types.js";
import type { TEdgeBend, TElkAlgorithm, TElkDirection, TLayoutInput, TLayoutResult } from "./domains/layout.js";
import type { TAxisLegend, TBarDrop, TModePlace, TSpatialSurfaceKind, TViewForces } from "./domains/scene-mode.js";
import type { FrameMove, ReframeMode } from "./domains/views.js";
import type { TScreenAxes } from "./machines/camera.js";

/** What the scene displays each repaint: the pipeline's own output. */
export type TDrawn = { nodes: FGNode[]; links: FGLink[] };

/** What a medium must do to show a graph. Every repaint calls `draw`, so a renderer that records what it was given uses
 *  the same path as one that displays it. A renderer doesn't hold a second model: it is handed what the pipeline already
 *  produced, and what it displayed is read back through the scene's own snapshot. */
export type TGraphRenderer = {
	draw(drawn: TDrawn): void;
	/** The node shapes changed kind (a chip became a bar), not just their places. */
	rebuildNodes(): void;
};

/** What a layout mode declares when it runs through ELK in the layout worker. */
export type TModeElkSpec = {
	readonly algorithm: TElkAlgorithm;
	readonly direction?: TElkDirection;
	readonly compound: boolean;
	readonly maxNodes: number;
	readonly maxEdges: number;
	readonly maxGroupedNodes?: number;
};

/** Where the nodes go: returns the x and y of each node of `input`, plus optional routed edge polylines. */
export interface IGraphLayout {
	place(input: TLayoutInput): Promise<TLayoutResult>;
	/** Ends a placement that is computed now, whose result is never returned. */
	dispose(): void;
}

/** What each layout of the graph decides. The scene holds the drawing and one mode (`components/scene-mode.ts`), and asks the mode. */
// C-DECISION: a mode doesn't state which layout it is, so nothing that holds one can test it. What differs between layouts is a member here.
export interface ISceneMode {
	/** Whether each place is computed from the node's own record, so a reader's drop doesn't replace it and a change of layout doesn't shift it. */
	readonly placesByRecord: boolean;
	/** Whether the mode draws on the lanes' plane, with time along it, so marks are drawn flat on that plane. */
	readonly onLanes: boolean;
	/** Whether each lane is an actor's, so the actors' types must be shown for the view to read, and an actor's name caps its lane. */
	readonly lanesAreActors: boolean;
	/** Whether the view places records by their dates, so it reads every task of a type rather than a sample. */
	readonly readsTasksWhole: boolean;
	/** Whether the view draws how many of the store's records lie in each cell, so the page counts them there. */
	readonly countsStore: boolean;
	/** Whether a drag slides a bar along time, in place of moving a node to where the reader drops it. */
	readonly dragReschedules: boolean;
	/** Whether the view groups by the reader's choice, in group cells or in sections of its lanes, so the controls offer it. */
	readonly offersGrouping: boolean;
	/** Kind of lazily loaded spatial overlay surface this mode draws over, if any. */
	readonly surface: TSpatialSurfaceKind | undefined;
	/** Whether the mode draws the world flat, in the projection that the reader chooses. */
	readonly offersProjection: boolean;
	/** Whether the mode honours global edge-routing choices (auto/elbow/curve/straight). */
	readonly offersEdgeStyle: boolean;
	/** Whether the mode honours layered node placement choices. */
	readonly offersLayeredPlacement: boolean;
	/** Whether the mode honours tree flow direction choices. */
	readonly offersTreeDirection: boolean;
	/** Whether the mode honours radial ring compaction choices. */
	readonly offersRadialCompaction: boolean;
	/** The layout options the mode settles over the reader's, stated once so every reader of the options agrees. */
	readonly forces: TViewForces;
	/** The camera's aim as the reader enters the view. */
	readonly reframe: ReframeMode;
	/** The framing the fit button returns to. */
	readonly fitMove: FrameMove;
	/** Returns where a lane view places the records of `input` along time, and undefined where the mode has no lanes. */
	model(input: TIntervalInput): TIntervalModel | undefined;
	/** Returns the corners of what the view draws apart from its nodes, such as a map, which a fit frames with them. */
	backdropCorners(): readonly XYZ[];
	/** Whether a fit takes in node `id`. The map and the globe leave out a record without a place on them, which stands beside the world and which their reading links to. */
	frames(id: string): boolean;
	/** ELK algorithm specification when this mode solves positions and edge routes via ELK; undefined otherwise. */
	readonly elkLayout?: TModeElkSpec;
	/** Store node positions and optional routed edge polylines produced by an async worker solve. */
	setSolvedLayout(places: ReadonlyMap<string, { x: number; y: number }>, edgeRoutes?: Record<string, TEdgeBend[]>): void;
	/** Translate cached edge routes whose endpoints both moved by `(dx, dy)`; drop routes where only one endpoint moved so they fall back to curved links. */
	translateSolvedRoutes(movedIds: ReadonlySet<string>, dx: number, dy: number): void;
	/** Returns the place the mode gives node `id`, which the force holds it at, and undefined where the force places it. */
	placeOf(id: string): TModePlace | undefined;
	/** Returns the z of node `id`, whose depth by the reader's basis is `recorded`. */
	depthOf(id: string, recorded: number): number;
	/** Returns the mark the node's type presents it as in this view. */
	markOf(n: FGNode): NodeMark;
	/** Returns what the node draws about its point, which its group's box holds. */
	extentOf(n: FGNode): TExtent;
	/** Returns the corners of what the node draws on a screen with `axes`. A chip whose text isn't measured yet draws at its point alone. */
	cornersOf(n: FGNode & XYZ, axes: TScreenAxes): XYZ[];
	linkWidth(link: FGLink): number;
	/** Returns the route of an edge between two marks whose centres are `start` and `end`. `nodeOf` finds the node an end of the link names. */
	routeOf(link: FGLink, start: XYZ, end: XYZ, nodeOf: (end: string | FGNode) => FGNode): TEdgeRoute;
	/** Returns what a drop of the node's bar where it now stands would set, and undefined for a node a drag doesn't reschedule. */
	dropOf(node: FGNode): TBarDrop | undefined;
	/** Returns what the view's axes mean, for the reader, and null where they have no meaning of their own. */
	axisLegend(): TAxisLegend | null;
}

/** A 4x4 matrix's 16 entries, column-major, as three.js holds them in `Matrix4.elements`. */
export type TMatrix4Elements = [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];

/** The part of a larger picture a camera draws, in CSS pixels from the larger picture's top-left corner. */
export type TPictureView = { enabled: boolean; fullWidth: number; fullHeight: number; offsetX: number; offsetY: number; width: number; height: number };

/** The slice of the three.js camera the view drives: its framing, its position, and its orientation. */
export type TSceneCamera = {
	aspect: number;
	fov: number;
	/** The nearest and the farthest depth the camera draws. */
	near: number;
	far: number;
	position?: Vec3;
	/** The view's up vector, which a framing sets. */
	up: Vec3;
	updateProjectionMatrix(): void;
	/** The part of a larger picture the camera draws, null or disabled where it draws the whole of its own. */
	view: TPictureView | null;
	setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
	clearViewOffset(): void;
	getWorldDirection?(target: Vec3): Vec3;
	/** Columns 0/1 are the camera's right and up axes, for screen-oriented placement. */
	matrixWorld?: { elements: TMatrix4Elements };
	projectionMatrix: { elements: TMatrix4Elements };
	updateMatrixWorld?(force?: boolean): void;
	/** The camera's orientation, which a chip copies to face it. */
	quaternion?: { x: number; y: number; z: number; w: number };
};

/** The slice of the renderer the view sizes and reads: its sizing, its pixel ratio, and its XR state. */
export type TGraphRendererSurface = {
	setSize(w: number, h: number, updateStyle: boolean): void;
	getPixelRatio(): number;
	setPixelRatio(ratio: number): void;
	xr?: { isPresenting?: boolean };
};

/** The scene element the view drives: an element that emits. */
export type TGraphSceneEl = HTMLElement & { emit(name: string, detail?: unknown, bubbles?: boolean): void };

/** The render world: the late-bound leaf refs (set at scene-load) and the shared mutable graph-state collections (re-fed
 *  each repaint), behind call-time getters, so a ref set late or a collection re-fed each repaint is always current, never
 *  copied. The scene owns the refs and maps; the world only exposes them. */
export type TGraphRenderWorld<TNode, TLink> = {
	camera: () => TSceneCamera | undefined;
	controls: () => OrbitControls | undefined;
	container: () => HTMLElement | undefined;
	renderer: () => TGraphRendererSurface | undefined;
	canvas: () => HTMLCanvasElement | undefined;
	sceneEl: () => TGraphSceneEl | undefined;
	nodeMap: () => Map<string, TNode>;
	/** The links the picture draws as lines. */
	drawnLinks: () => readonly TLink[];
	linkMap: () => Map<string, TLink>;
};

/** The library engine's pacing, which the governor applies synchronously. */
export type TGraphEnginePacing = { cooldownTicks(n: number): unknown; cooldownTime(ms: number): unknown; d3ReheatSimulation(): unknown };

/** The part of a three.js object that holds children, as the library's engine holds the objects of its nodes and links. */
export type TParent<T extends object = object> = { children: T[]; add(...objects: T[]): unknown; remove(...objects: T[]): unknown };

/** The engine's modes: what it is doing, observable. */
export type TGraphEngineMode = "idle" | "settling" | "holding" | "frozen";

/** The engine: what a scene does to the library engine's pacing. Every consumer states intent: settle after a data feed,
 *  hold for a tween or drag, freeze at rest. The engine has one controller, and the mode is observable. */
export type TGraphEngine = {
	readonly mode: TGraphEngineMode;
	attach(graph: TGraphEnginePacing & TParent): void;
	/** A placed feed landed: tick briefly so the sprites reach their positions, then rest. */
	settle(): void;
	/** A tween or drag needs the engine ticking continuously (pins are applied per tick); `freeze` ends it. */
	hold(): void;
	/** Stop ticking now; the positions are where they should be. */
	freeze(): void;
	/** Wired to the library's engine-stop: records that the engine rests, and returns whether this stop ended motion. */
	engineStopped(): boolean;
};

/** The frame loop: the gate that runs the media's render loop while something moves and stops it at rest. The scene
 *  reports each frame whether anything moves, and a frame that reports what the last one did doesn't change the loop. */
export type TGraphFrameLoop = {
	/** Whether the scene is drawing now. */
	readonly drawing: boolean;
	moving(isMoving: boolean): void;
	/** The scene is going away: stop drawing whatever the last frame rendered. */
	end(): void;
};

/** The frame timing: what a drawn frame takes the renderer, measured from the page without stalling it. A WebGL2 fence
 *  placed after the draw signals when the GPU's work is complete; polling it on later frames doesn't block them. A
 *  context without fences doesn't measure a frame, and the regulator that reads this then never trips. */
export type TGraphFrameTime = {
	/** A frame was drawn: a fence is placed after it where a measurement is due. */
	drew(): void;
	/** Returns the time of a completed measurement once, in milliseconds, and undefined otherwise. Polled each tick. */
	poll(): number | undefined;
	/** The scene is going away: a pending fence is released. */
	end(): void;
};

/** The context document: what the graph view reads of its JSON-LD context, at the address the page serves. */
export type TGraphContextDocument = {
	/** Reads the context document at `address` and returns its `@context`, or undefined where it lacks one. */
	read(address: string): Promise<Record<string, unknown> | undefined>;
};
