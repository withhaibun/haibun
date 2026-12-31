/**
 * The scene's modes: one object for each layout of the graph (force, top-down and left-right, spine, and the lane views), each of which
 * decides everything that differs by layout, so the scene, the data pipeline and the headless layout ask the active mode and never which
 * layout it is. A node's force target and its depth both read the mode's one place for it, so the two can't differ as the scene settles.
 *
 * The lane views, gantt, calendar and sequence, draw a timeline, a calendar and lifelines. Each reads the interval model the data pipeline
 * placed as it fed the scene, so what a lane view draws, how it is dragged and what it frames agree.
 */
import { derivedOnce } from "../derivations/derived-once.js";
import type { TEdgeBend } from "../domains/layout.js";
import { GRAPH_LINK_CURVATURE } from "../derivations/offscreen-layout.js";
import { EDGE_STYLE, type TEdgeStyle, type TLayoutOptionKey } from "../domains/layout-options.js";
import { arcRoute, freeRoute, laneRoute, orthogonalElbow, rowRoute } from "../derivations/edge-route.js";
import { ganttBarSpan } from "../derivations/gantt-layout.js";
import { centredExtent, lanePlaneExtent } from "../derivations/grouping.js";
import { linkKey } from "../derivations/model-hash.js";
import { DEFAULT_SPINE_RELATIONS, spineLayout, spineLinkCurvature, spineLinkWidth, type TSpineModel, type TSpineRelations } from "../derivations/spine-layout.js";
import { calendarOf, lifelinesOf, timelineOf, type TIntervalEdge, type TIntervalInput, type TIntervalModel, type TIntervalNode } from "../derivations/interval-model.js";
import type { TDrawnSummary } from "../derivations/effort-forecast.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { extentCorners, linkEndId, type FGLink, type FGNode, type TEdgeRoute, type TExtent, type XYZ } from "../domains/graph-types.js";
import { presentationForType } from "../derivations/type-presentation.js";
import type { NodeMark } from "../domains/graph-scene.js";
import type { PresentContext } from "../derivations/node-presenters.js";
import type { TScreenAxes } from "../machines/camera.js";
import type { ISceneMode, TModeElkSpec } from "../ports.js";
import type { TAxisLegend, TBarDrop, TModePlace, TSpatialSurfaceKind, TViewForces } from "../domains/scene-mode.js";
import { VIEW, type ViewType, REFRAME, type ReframeMode, FRAME, type FrameMove, LANE_PLANE_X } from "../domains/views.js";
import { markHalfExtent } from "./node-shapes.js";

/** Default line width for views that draw uniform edges. */
export const DEFAULT_LINK_WIDTH = 0.5;

/** The share of the recorded depth that a view which reads a structure draws, so its ranks stand clear of the depth and time stays a slight cue. */
export const LAYERED_Z_FACTOR = 0.11;

/** The options of a view whose nodes the reader's choices place. */
const PLACED_BY_READER: readonly TLayoutOptionKey[] = ["edgeStyle", "spacing", "dragScope"];
/** How far apart, in world units, two offsets may be and count as one, which is the rounding of a drag's arithmetic. */
const SAME_OFFSET = 1e-6;

/** Active flat map or globe placement and lazy legend metadata passed into `MapMode` and `GlobeMode`. */
export type TMapModeRead = {
	/** The corners of the map or the globe, and of the station beside the map, which a fit frames with the records. */
	readonly backdrop: readonly XYZ[];
	readonly places: ReadonlyMap<string, { readonly x: number; readonly y: number; readonly z?: number; readonly unplaced?: true }>;
	readonly legend?: {
		readonly cells: ReadonlyArray<{ readonly cell: string; readonly label: string; readonly count: number; readonly recordIds: readonly string[] }>;
		readonly omittedCells: number;
		readonly attribution: string;
	};
};

/** What the modes read, at call time: the interval model the pipeline placed for the active lane view, what the records the view draws
 *  state together, and the active spatial surface placement when a spatial view is open. */
export type TSceneReads = {
	intervals: () => TIntervalModel | undefined;
	drawnSummary: () => TDrawnSummary;
	spatialPlacement?: () => TMapModeRead | undefined;
	edgeStyle?: () => TEdgeStyle;
};

/** What a structural layout reads, at call time: the visible records with their times, the edges between them, and the relations the spine
 *  reads as its trunk and branches. */
export type TStructureReads = { nodes: () => ReadonlyArray<TIntervalNode>; edges: () => ReadonlyArray<TIntervalEdge>; spineRelations?: () => TSpineRelations };

/** force: the free d3 force layout places x and y, and z is the depth of the recorded time. Each other mode states what it does otherwise. */
class ForceMode implements ISceneMode {
	constructor(protected readonly reads: TSceneReads) {}
	readonly placesByRecord: boolean = false;
	readonly onLanes: boolean = false;
	readonly lanesAreActors: boolean = false;
	readonly readsTasksWhole: boolean = false;
	readonly countsStore: boolean = false;
	readonly dragReschedules: boolean = false;
	readonly offersGrouping: boolean = true;
	readonly surface: TSpatialSurfaceKind | undefined = undefined;
	readonly options: readonly TLayoutOptionKey[] = PLACED_BY_READER;
	readonly seedsGroups: boolean = true;
	readonly elkLayout?: TModeElkSpec = undefined;
	readonly forces: TViewForces = {};
	readonly reframe: ReframeMode = REFRAME.front;
	/** How much of the depth of the recorded time the mode draws. */
	protected readonly depthShare: number = 1;
	/** A lane view has one frame, so its aim is its fit. A free view has none, so a fit keeps the reader's orbit and frames the bounds again. */
	get fitMove(): FrameMove {
		return this.reframe === REFRAME.front ? FRAME.fit : this.reframe;
	}
	model(_input: TIntervalInput): TIntervalModel | undefined {
		return undefined;
	}
	backdropCorners(): readonly XYZ[] {
		return [];
	}
	frames(_id: string): boolean {
		return true;
	}
	placeOf(_id: string): TModePlace | undefined {
		return undefined;
	}
	setSolvedLayout(_places: ReadonlyMap<string, { x: number; y: number }>, _edgeRoutes?: Record<string, TEdgeBend[]>): void {
		// Non-ELK modes do not store worker-solved node positions or routes.
	}
	pinOf(place: { x: number; y: number } | undefined, dropped: { x: number; y: number } | undefined, groupSlot: { x: number; y: number } | undefined) {
		return dropped ?? (place && (groupSlot ?? place));
	}
	depthOf(_id: string, recorded: number): number {
		return recorded * this.depthShare;
	}
	/** The length along time of the node's mark, which a mark with a span draws as a box, and where it is drawn again. Without one the mark is a chip. */
	protected spanOf(_id: string): PresentContext {
		return {};
	}
	markOf(n: FGNode): NodeMark {
		return presentationForType(n.type).mark(n, this.spanOf(n.id));
	}
	extentOf(n: FGNode): TExtent {
		return centredExtent(markHalfExtent(this.markOf(n), n));
	}
	cornersOf(n: FGNode & XYZ, { right, up }: TScreenAxes): XYZ[] {
		const drawn = n.__visual?.drawn() ?? { right: [0, 0], up: [0, 0] };
		return drawn.right.flatMap((r) => drawn.up.map((u) => ({ x: n.x + right.x * r + up.x * u, y: n.y + right.y * r + up.y * u, z: n.z + right.z * r + up.z * u })));
	}
	linkWidth(_link: FGLink): number {
		return DEFAULT_LINK_WIDTH;
	}
	protected linkCurvature(_link: FGLink): number {
		return GRAPH_LINK_CURVATURE;
	}
	arcs(_link: FGLink): boolean {
		return false;
	}
	routeOf(link: FGLink, start: XYZ, end: XYZ, _nodeOf: (end: string | FGNode) => FGNode): TEdgeRoute {
		if (start.x === end.x && start.y === end.y && start.z === end.z) return freeRoute(start, end, this.linkCurvature(link));
		const style = this.reads.edgeStyle?.() ?? EDGE_STYLE.auto;
		if (style === EDGE_STYLE.straight) return freeRoute(start, end, 0);
		if (style === EDGE_STYLE.elbow) return orthogonalElbow(start, end);
		return freeRoute(start, end, this.linkCurvature(link));
	}
	dropOf(_node: FGNode): TBarDrop | undefined {
		return undefined;
	}
	axisLegend(): TAxisLegend | null {
		return null;
	}
	readonly #byId = derivedOnce((records: readonly TRecordName[]) => new Map(records.map((record) => [record.id, record])));
	/** The records `ids` names among those the view draws. */
	protected recordsOf(ids: readonly string[]): TRecordName[] {
		const drawn = this.#byId(this.reads.drawnSummary().records);
		return ids.flatMap((id) => drawn.get(id) ?? []);
	}
}

/** A mode that reads the visible records and the edges between them as a structure, compressing the depth of time so the structure reads. */
abstract class StructuralMode extends ForceMode {
	protected override readonly depthShare = LAYERED_Z_FACTOR;
	constructor(
		reads: TSceneReads,
		protected readonly structure: TStructureReads,
	) {
		super(reads);
	}
}

/** Interpolate z along a 2D polyline from `start.z` to `end.z` by cumulative arc length. */
function liftPolyline(points: readonly TEdgeBend[], startZ: number, endZ: number): XYZ[] {
	const lengths = [0];
	for (let i = 1; i < points.length; i++) {
		const [a, b] = [points[i - 1] as TEdgeBend, points[i] as TEdgeBend];
		lengths.push((lengths[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
	}
	const total = lengths.at(-1) ?? 0;
	return points.map((p, i) => ({ x: p.x, y: p.y, z: total === 0 ? startZ : startZ + ((endZ - startZ) * (lengths[i] ?? 0)) / total }));
}

/** The key a link's route is held by. */
const routeKey = (link: FGLink): string => linkKey({ source: linkEndId(link.source), target: linkEndId(link.target), predicate: link.predicate });

/** A route the layout returned, from the place of the link's source to the place of its target, with those places. */
type TSolvedRoute = { from: { x: number; y: number }; to: { x: number; y: number }; points: TEdgeBend[] };

/** An ELK-backed structural mode (top-down, left-right, stress, radial, tree, box). Positions and orthogonal/polyline
 *  edge routes arrive asynchronously from the layout worker via `setSolvedLayout`. */
export class ElkMode extends StructuralMode {
	#places = new Map<string, { x: number; y: number }>();
	#routes = new Map<string, TSolvedRoute>();
	override readonly options: readonly TLayoutOptionKey[];
	override readonly seedsGroups = false;

	constructor(
		override readonly elkLayout: TModeElkSpec,
		reads: TSceneReads,
		structure: TStructureReads,
	) {
		super(reads, structure);
		const own: Partial<Record<TModeElkSpec["algorithm"], TLayoutOptionKey>> = { layered: "layeredPlacement", radial: "radialCompaction" };
		const specific = own[elkLayout.algorithm];
		this.options = specific === undefined ? PLACED_BY_READER : [specific, ...PLACED_BY_READER];
	}

	override placeOf(id: string): TModePlace | undefined {
		return this.#places.get(id);
	}

	/** A reader's drop holds a node, and nothing else does: the layout places every node. */
	override pinOf(_place: { x: number; y: number } | undefined, dropped: { x: number; y: number } | undefined) {
		return dropped;
	}

	override setSolvedLayout(places: ReadonlyMap<string, { x: number; y: number }>, edgeRoutes?: Record<string, TEdgeBend[]>): void {
		this.#places = new Map(places);
		this.#routes = new Map();
		if (edgeRoutes === undefined) return;
		for (const edge of this.structure.edges()) {
			const key = linkKey({ source: edge.from, target: edge.to, predicate: edge.predicate });
			const [points, from, to] = [edgeRoutes[key], places.get(edge.from), places.get(edge.to)];
			if (points === undefined || points.length < 2 || from === undefined || to === undefined) continue;
			this.#routes.set(key, { from, to, points });
		}
	}

	/** The solved route of `link`, moved with its ends where both moved from their solved places by one offset, and undefined otherwise. */
	#routeAt(link: FGLink, start: XYZ, end: XYZ): TEdgeBend[] | undefined {
		const route = this.#routes.get(routeKey(link));
		if (route === undefined) return undefined;
		const [dx, dy] = [start.x - route.from.x, start.y - route.from.y];
		if (Math.abs(end.x - route.to.x - dx) > SAME_OFFSET || Math.abs(end.y - route.to.y - dy) > SAME_OFFSET) return undefined;
		return route.points.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
	}

	/** A tree lays out one edge to each node, so it returns no route for any other. */
	override arcs(link: FGLink): boolean {
		return this.elkLayout.algorithm === "mrtree" && this.#routes.size > 0 && !this.#routes.has(routeKey(link));
	}

	override routeOf(link: FGLink, start: XYZ, end: XYZ, nodeOf: (end: string | FGNode) => FGNode): TEdgeRoute {
		if (start.x === end.x && start.y === end.y && start.z === end.z) return freeRoute(start, end, this.linkCurvature(link));
		const style = this.reads.edgeStyle?.() ?? EDGE_STYLE.auto;
		if (style === EDGE_STYLE.straight) return freeRoute(start, end, 0);
		if (style === EDGE_STYLE.curve) return freeRoute(start, end, this.linkCurvature(link));
		if (this.arcs(link)) {
			const down = this.elkLayout.direction === "DOWN";
			const halfOf = (at: string | FGNode): number => this.extentOf(nodeOf(at))[down ? "y" : "x"][1];
			return arcRoute(start, end, down ? { x: 0, y: -1 } : { x: 1, y: 0 }, { start: halfOf(link.source), end: halfOf(link.target) });
		}
		const points = this.#routeAt(link, start, end);
		if (points !== undefined) {
			if (style === EDGE_STYLE.elbow && points.length === 2) return orthogonalElbow(start, end, this.elkLayout.direction === "DOWN");
			const lifted = liftPolyline(points, start.z, end.z);
			return { start: lifted[0] as XYZ, end: lifted.at(-1) as XYZ, shape: { kind: "elbow", corners: lifted.slice(1, -1) }, arrowAt: 1 };
		}
		if (style === EDGE_STYLE.elbow) return orthogonalElbow(start, end, this.elkLayout.direction === "DOWN");
		return super.routeOf(link, start, end, nodeOf);
	}
}

/** spine: a trunk with its branches, which keeps every option of the reader's for depth, group and colour. */
export class SpineMode extends StructuralMode {
	private readonly layout = derivedOnce((nodes: ReadonlyArray<TIntervalNode>) =>
		spineLayout(nodes, this.structure.edges(), this.structure.spineRelations?.() ?? DEFAULT_SPINE_RELATIONS),
	);
	spineModel(): TSpineModel {
		return this.layout(this.structure.nodes());
	}
	override placeOf(id: string): TModePlace | undefined {
		return this.spineModel().positions.get(id);
	}
	private edgeInfo(link: FGLink) {
		return this.spineModel().edgeRoles.get(linkKey({ source: linkEndId(link.source), target: linkEndId(link.target), predicate: link.predicate }));
	}
	override linkWidth(link: FGLink): number {
		return spineLinkWidth(this.edgeInfo(link));
	}
	protected override linkCurvature(link: FGLink): number {
		return spineLinkCurvature(this.edgeInfo(link));
	}
}

/** A lane view: its records on the lanes' plane, each at the place its interval model gives it, a mark with a span drawn as a box of that
 *  length along time. Its lanes are its grouping and its axis is time, so container cells, a flattened axis and a chip labelled with its
 *  depth are options of the free views. */
abstract class LaneMode extends ForceMode {
	override readonly placesByRecord = true;
	override readonly onLanes = true;
	override readonly offersGrouping: boolean = false;
	override readonly options: readonly TLayoutOptionKey[] = [];
	override readonly forces: TViewForces = { grouped: false, flatten: false, labelAsZ: false };
	override pinOf(place: { x: number; y: number } | undefined) {
		return place;
	}
	abstract override model(input: TIntervalInput): TIntervalModel;
	override placeOf(id: string): TModePlace | undefined {
		const place = this.reads.intervals()?.places.get(id);
		return place === undefined ? undefined : { x: LANE_PLANE_X, y: place.y, z: place.z };
	}
	/** A record's place along time, and the front plane for a node the lanes don't hold. */
	override depthOf(id: string): number {
		return this.placeOf(id)?.z ?? 0;
	}
	protected override spanOf(id: string): PresentContext {
		const { zExtent, repeats } = this.reads.intervals()?.places.get(id) ?? {};
		return { ...(zExtent === undefined ? {} : { zExtent }), ...(repeats === undefined ? {} : { repeats }) };
	}
	/** The mark as it is drawn, its label's measured text included, and as its presenter declares it until that text is measured. */
	override extentOf(n: FGNode): TExtent {
		const drawn = n.__visual?.drawn();
		return drawn === undefined ? super.extentOf(n) : lanePlaneExtent(drawn);
	}
	/** A lane view's mark stands on the lanes' plane, whichever way the camera looks. */
	override cornersOf(n: FGNode & XYZ): XYZ[] {
		return extentCorners(n, this.extentOf(n));
	}
	override routeOf(link: FGLink, start: XYZ, end: XYZ, nodeOf: (end: string | FGNode) => FGNode): TEdgeRoute {
		const halfLengthOf = (at: string | FGNode): number => {
			const n = nodeOf(at);
			return markHalfExtent(this.markOf(n), n).rz;
		};
		return laneRoute({ ...start, halfLength: halfLengthOf(link.source) }, { ...end, halfLength: halfLengthOf(link.target) });
	}
}

/** A lane view that places its records by their dates, so it reads every task of a type, framed looking down +x with time horizontal. */
abstract class DatedMode extends LaneMode {
	override readonly readsTasksWhole = true;
	override readonly reframe = REFRAME.gantt;
	/** The day (YYYY-MM-DD) of `ms`, with the records `ids` names. */
	protected dayWith(ms: number, ids: readonly string[]): { day: string; records: TRecordName[] } {
		return { day: new Date(ms).toISOString().slice(0, 10), records: this.recordsOf(ids) };
	}
}

/** gantt: a timeline, a lane for each record in sections of the reader's grouping, whose bars a drag reschedules. */
class TimelineMode extends DatedMode {
	override readonly offersGrouping = true;
	override readonly dragReschedules = true;
	override model(input: TIntervalInput): TIntervalModel {
		return timelineOf(input);
	}
	/** The drag sets the node's z, so z is where the bar is drawn. A bar keeps its length. */
	override dropOf({ id, z, isCluster }: FGNode): TBarDrop | undefined {
		const model = this.reads.intervals();
		const [zExtent, span] = [model?.places.get(id)?.zExtent, model?.spans.get(id)];
		if (model?.scale === undefined || zExtent === undefined || span === undefined || z === undefined || isCluster) return undefined;
		const { start } = ganttBarSpan(z, zExtent, model.scale);
		return { zExtent, start, movedMs: start - span.start };
	}
	override axisLegend(): TAxisLegend | null {
		const model = this.reads.intervals();
		if (model?.scale === undefined) return null;
		const { scale, first, last, undated } = model;
		return { from: this.dayWith(scale.min, first), to: this.dayWith(scale.min + scale.span, last), undated: this.recordsOf(undated), ...this.reads.drawnSummary() };
	}
}

/** calendar: a row for each week and a column for each day. */
class CalendarMode extends DatedMode {
	override model(input: TIntervalInput): TIntervalModel {
		return calendarOf(input);
	}
	override axisLegend(): TAxisLegend | null {
		const until = this.reads.intervals()?.repeatsUntil;
		return until === undefined ? null : { repeatsUntil: this.dayWith(until.time, until.ids) };
	}
}

/** sequence: lifelines, a lane for each actor, framed rolled so the actors read across and time reads down. */
class LifelinesMode extends LaneMode {
	override readonly lanesAreActors = true;
	override readonly reframe = REFRAME.sequence;
	override model(input: TIntervalInput): TIntervalModel {
		return lifelinesOf(input);
	}
	/** A message runs straight from its source's row to the target's lane at that row. */
	override routeOf(_link: FGLink, start: XYZ, end: XYZ): TEdgeRoute {
		return rowRoute(start, end);
	}
}

/** map: a flat geographic projection on z = 0, placing every record by its declared position or at the unplaced station. */
class MapMode extends ForceMode {
	override readonly placesByRecord = true;
	override readonly offersGrouping = false;
	override readonly surface: TSpatialSurfaceKind = "map";
	override readonly options: readonly TLayoutOptionKey[] = ["borders", "projection", "edgeStyle"];
	override pinOf(place: { x: number; y: number } | undefined) {
		return place;
	}
	override readonly forces: TViewForces = { grouped: false, flatten: false, labelAsZ: false };
	override readonly reframe = REFRAME.front;
	override backdropCorners(): readonly XYZ[] {
		return this.reads.spatialPlacement?.()?.backdrop ?? [];
	}
	override frames(id: string): boolean {
		return this.reads.spatialPlacement?.()?.places.get(id)?.unplaced !== true;
	}
	override placeOf(id: string): TModePlace | undefined {
		const place = this.reads.spatialPlacement?.()?.places.get(id);
		return place === undefined ? undefined : { x: place.x, y: place.y, z: 0 };
	}
	/** Every flat-map record sits on z = 0 so perspective never shifts it off its geographic position; leaving restores recorded depth. */
	override depthOf(_id: string, _recorded: number): number {
		return 0;
	}
	/** Exposes placed records, out-of-picture records, and capped human-readable density areas as keyboard-accessible legend links. */
	override axisLegend(): TAxisLegend | null {
		const active = this.reads.spatialPlacement?.();
		if (active?.legend === undefined) return null;
		const placedIds: string[] = [];
		const unplacedIds: string[] = [];
		for (const [id, place] of active.places) {
			if (place.unplaced === true) unplacedIds.push(id);
			else placedIds.push(id);
		}
		return {
			placed: this.recordsOf(placedIds),
			unplaced: this.recordsOf(unplacedIds),
			cells: active.legend.cells.map(({ cell, label, count, recordIds }) => ({ cell, label, count, records: this.recordsOf(recordIds) })),
			omittedCells: active.legend.omittedCells,
			attribution: active.legend.attribution,
		};
	}
}

/** globe: a 3D sphere placing every record by its declared position (rotated so the held record faces +z) or at the unplaced station. */
class GlobeMode extends MapMode {
	override readonly surface: TSpatialSurfaceKind = "globe";
	override readonly options: readonly TLayoutOptionKey[] = ["borders", "edgeStyle"];
	override readonly countsStore = true;
	override placeOf(id: string): TModePlace | undefined {
		const place = this.reads.spatialPlacement?.()?.places.get(id);
		return place === undefined ? undefined : { x: place.x, y: place.y, z: place.z ?? 0 };
	}
	override depthOf(id: string, recorded: number): number {
		const place = this.reads.spatialPlacement?.()?.places.get(id);
		return place === undefined ? recorded : (place.z ?? 0);
	}
}

/** A mode for each view type: the record is total, so a view type without a mode doesn't compile. All share `reads`, so the active one always
 *  reads the scene's current interval model and visible records. */
export const sceneModes = (reads: TSceneReads, structure: TStructureReads): Readonly<Record<ViewType, ISceneMode>> => ({
	[VIEW.force]: new ForceMode(reads),
	[VIEW.td]: new ElkMode({ algorithm: "layered", direction: "DOWN", compound: true, maxNodes: 800, maxEdges: 2_000, maxGroupedNodes: 350 }, reads, structure),
	[VIEW.lr]: new ElkMode({ algorithm: "layered", direction: "RIGHT", compound: true, maxNodes: 800, maxEdges: 2_000, maxGroupedNodes: 350 }, reads, structure),
	[VIEW.stress]: new ElkMode({ algorithm: "stress", compound: false, maxNodes: 150, maxEdges: 400 }, reads, structure),
	[VIEW.radial]: new ElkMode({ algorithm: "radial", compound: false, maxNodes: 500, maxEdges: 1_500 }, reads, structure),
	[VIEW.tree]: new ElkMode({ algorithm: "mrtree", direction: "DOWN", compound: true, maxNodes: 1_000, maxEdges: 2_500, maxGroupedNodes: 400 }, reads, structure),
	[VIEW.treeLr]: new ElkMode({ algorithm: "mrtree", direction: "RIGHT", compound: true, maxNodes: 1_000, maxEdges: 2_500, maxGroupedNodes: 400 }, reads, structure),
	[VIEW.box]: new ElkMode({ algorithm: "box", compound: true, maxNodes: 1_500, maxEdges: 4_000, maxGroupedNodes: 600 }, reads, structure),
	[VIEW.gantt]: new TimelineMode(reads),
	[VIEW.calendar]: new CalendarMode(reads),
	[VIEW.sequence]: new LifelinesMode(reads),
	[VIEW.spine]: new SpineMode(reads, structure),
	[VIEW.map]: new MapMode(reads),
	[VIEW.globe]: new GlobeMode(reads),
});
