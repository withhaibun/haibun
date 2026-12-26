/**
 * The scene's modes: one object for each layout of the graph (force, top-down and left-right, spine, and the lane views), each of which
 * decides everything that differs by layout, so the scene, the data pipeline and the headless layout ask the active mode and never which
 * layout it is. A node's force target and its depth both read the mode's one place for it, so the two can't differ as the scene settles.
 *
 * The lane views, gantt, calendar and sequence, draw a timeline, a calendar and lifelines. Each reads the interval model the data pipeline
 * placed as it fed the scene, so what a lane view draws, how it is dragged and what it frames agree.
 */
import { layeredPositions, type LayeredDirection, LAYERED_MIN_FLOW_SPAN, LAYERED_Z_FACTOR } from "../derivations/layered-solver.js";
import { GRAPH_LINK_CURVATURE } from "../derivations/ego-layout.js";
import { freeRoute, laneRoute, rowRoute } from "../derivations/edge-route.js";
import { ganttBarSpan } from "../derivations/gantt-layout.js";
import { centredExtent, lanePlaneExtent } from "../derivations/grouping.js";
import { linkKey } from "../derivations/model-hash.js";
import { DEFAULT_SPINE_RELATIONS, spineLayout, spineLinkCurvature, spineLinkWidth, type TSpineModel, type TSpineRelations } from "../derivations/spine-layout.js";
import { truncateLabel } from "../derivations/layout-forces.js";
import { calendarOf, lifelinesOf, timelineOf, type TIntervalEdge, type TIntervalInput, type TIntervalModel, type TIntervalNode } from "../derivations/interval-model.js";
import type { TDrawnSummary } from "../derivations/effort-forecast.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { extentCorners, linkEndId, type FGLink, type FGNode, type TAxis, type TEdgeRoute, type TExtent, type XYZ } from "../domains/graph-types.js";
import { presentationForType } from "../derivations/type-presentation.js";
import type { NodeMark } from "../domains/graph-scene.js";
import type { PresentContext } from "../derivations/node-presenters.js";
import type { TScreenAxes } from "../machines/camera.js";
import type { ISceneMode } from "../ports.js";
import type { TAxisLegend, TBarDrop, TModePlace, TViewForces } from "../domains/scene-mode.js";
import { VIEW, type ViewType, REFRAME, type ReframeMode, FRAME, type FrameMove, LANE_PLANE_X } from "../domains/views.js";
import { markHalfExtent } from "./node-shapes.js";

/** Default line width for views that draw uniform edges. */
export const DEFAULT_LINK_WIDTH = 0.5;

/** Active flat map or globe placement and lazy legend metadata passed into `MapMode` and `GlobeMode`. */
export type TMapModeRead = {
	readonly places: ReadonlyMap<string, { readonly x: number; readonly y: number; readonly z?: number; readonly unplaced?: true }>;
	readonly legend?: {
		readonly cells: ReadonlyArray<{ readonly cell: string; readonly label: string; readonly recordIds: readonly string[] }>;
		readonly omittedCells: number;
		readonly attribution: string;
	};
};

/** What the modes read, at call time: the interval model the pipeline placed for the active lane view, what the records the view draws
 *  state together, and the active flat map or globe placement when a spatial view is open. */
export type TSceneReads = {
	intervals: () => TIntervalModel | undefined;
	drawnSummary: () => TDrawnSummary;
	mapPlacement?: () => TMapModeRead | undefined;
	globePlacement?: () => TMapModeRead | undefined;
};

/** What a structural layout reads, at call time: the visible records with their times, the edges between them, and the relations the spine
 *  reads as its trunk and branches. */
export type TStructureReads = { nodes: () => ReadonlyArray<TIntervalNode>; edges: () => ReadonlyArray<TIntervalEdge>; spineRelations?: () => TSpineRelations };

/** force: the free d3 force layout places x and y, and z is the depth of the recorded time. Each other mode states what it does otherwise. */
class ForceMode implements ISceneMode {
	constructor(protected readonly reads: TSceneReads) {}
	/** z is the depth of the recorded time, which the data owns. */
	readonly placedAxes: readonly TAxis[] = ["x", "y"];
	readonly placesByRecord: boolean = false;
	readonly onLanes: boolean = false;
	readonly lanesAreActors: boolean = false;
	readonly readsTasksWhole: boolean = false;
	readonly dragReschedules: boolean = false;
	readonly offersGrouping: boolean = true;
	readonly usesMapSurface: boolean = false;
	readonly usesGlobeSurface: boolean = false;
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
	placeOf(_id: string): TModePlace | undefined {
		return undefined;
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
	routeOf(link: FGLink, start: XYZ, end: XYZ, _nodeOf: (end: string | FGNode) => FGNode): TEdgeRoute {
		return freeRoute(start, end, this.linkCurvature(link));
	}
	dropOf(_node: FGNode): TBarDrop | undefined {
		return undefined;
	}
	axisLegend(): TAxisLegend | null {
		return null;
	}
	/** The records `ids` names among those the view draws. */
	protected recordsOf(ids: readonly string[]): TRecordName[] {
		const drawn = new Map(this.reads.drawnSummary().records.map((record) => [record.id, record]));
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

/** td and lr: a layered (Sugiyama) flow, whose ranks advance down y or along x. `layeredPositions` gives each visible node the {x, y} the
 *  force holds it at, computed again only where the visible nodes change. Grouping by type or role doesn't depend on the ranks, so it stays. */
class LayeredMode extends StructuralMode {
	constructor(
		private readonly direction: LayeredDirection,
		reads: TSceneReads,
		structure: TStructureReads,
	) {
		super(reads, structure);
	}
	private cacheRef?: ReadonlyArray<TIntervalNode>;
	private cached?: Map<string, { x: number; y: number }>;
	private positions(): Map<string, { x: number; y: number }> {
		const nodes = this.structure.nodes();
		if (this.cacheRef !== nodes || !this.cached) {
			this.cacheRef = nodes;
			const { direction } = this;
			const named = nodes.map((n) => ({ id: n.id, label: truncateLabel(n.displayLabel ?? n.id) }));
			const raw = layeredPositions(named, this.structure.edges(), direction);
			// Stretch the rank axis up to LAYERED_MIN_FLOW_SPAN so the hierarchy clears the time-depth, but only upward: a DAG already taller
			// than that keeps its natural spacing, and a wide left-right flow isn't blown up.
			const flowOf = (p: { x: number; y: number }): number => (direction === "TB" ? p.y : p.x);
			const flows = [...raw.values()].map(flowOf);
			const extent = flows.length ? Math.max(...flows) - Math.min(...flows) : 0;
			const scale = extent > 0 ? Math.max(1, LAYERED_MIN_FLOW_SPAN / extent) : 1;
			const scaled = new Map<string, { x: number; y: number }>();
			for (const [id, p] of raw) scaled.set(id, direction === "TB" ? { x: p.x, y: p.y * scale } : { x: p.x * scale, y: p.y });
			this.cached = scaled;
		}
		return this.cached;
	}
	override placeOf(id: string): TModePlace | undefined {
		return this.positions().get(id);
	}
}

/** spine: a trunk with its branches, which keeps every option of the reader's for depth, group and colour. */
export class SpineMode extends StructuralMode {
	private cacheRef?: ReadonlyArray<TIntervalNode>;
	private cached?: TSpineModel;
	spineModel(): TSpineModel {
		const nodes = this.structure.nodes();
		if (this.cacheRef !== nodes || !this.cached) {
			this.cacheRef = nodes;
			this.cached = spineLayout(nodes, this.structure.edges(), this.structure.spineRelations?.() ?? DEFAULT_SPINE_RELATIONS);
		}
		return this.cached;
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
	override readonly forces: TViewForces = { grouped: false, flatten: false, labelAsZ: false };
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
	override readonly placedAxes: readonly TAxis[] = ["x", "y", "z"];
	override readonly placesByRecord = true;
	override readonly offersGrouping = false;
	override readonly usesMapSurface: boolean = true;
	override readonly forces: TViewForces = { grouped: false, flatten: false, labelAsZ: false };
	override readonly reframe = REFRAME.front;
	protected activeRead(): TMapModeRead | undefined {
		return this.reads.mapPlacement?.();
	}
	override placeOf(id: string): TModePlace | undefined {
		const place = this.activeRead()?.places.get(id);
		return place === undefined ? undefined : { x: place.x, y: place.y, z: 0 };
	}
	/** Every flat-map record sits on z = 0 so perspective never shifts it off its geographic position; leaving restores recorded depth. */
	override depthOf(_id: string, _recorded: number): number {
		return 0;
	}
	/** Exposes placed records, out-of-picture records, and capped human-readable density areas as keyboard-accessible legend links. */
	override axisLegend(): TAxisLegend | null {
		const active = this.activeRead();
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
			cells: active.legend.cells.map(({ cell, label, recordIds }) => ({ cell, label, records: this.recordsOf(recordIds) })),
			omittedCells: active.legend.omittedCells,
			attribution: active.legend.attribution,
		};
	}
}

/** globe: a 3D sphere placing every record by its declared position (rotated so the held record faces +z) or at the unplaced station. */
class GlobeMode extends MapMode {
	override readonly usesMapSurface = false;
	override readonly usesGlobeSurface = true;
	protected override activeRead(): TMapModeRead | undefined {
		return this.reads.globePlacement?.();
	}
	override placeOf(id: string): TModePlace | undefined {
		const place = this.activeRead()?.places.get(id);
		return place === undefined ? undefined : { x: place.x, y: place.y, z: place.z ?? 0 };
	}
	override depthOf(id: string, recorded: number): number {
		const place = this.activeRead()?.places.get(id);
		return place === undefined ? recorded : (place.z ?? 0);
	}
}

/** Returns whether a pending morph anchor must wait for a lazy map or globe surface to finish loading. */
export function awaitingSpatialSurface(
	mode: Pick<ISceneMode, "usesMapSurface" | "usesGlobeSurface">,
	surfaces: { readonly mapLoaded: boolean; readonly globeLoaded: boolean },
): boolean {
	return (mode.usesMapSurface && !surfaces.mapLoaded) || (mode.usesGlobeSurface && !surfaces.globeLoaded);
}

/** A mode for each view type: the record is total, so a view type without a mode doesn't compile. All share `reads`, so the active one always
 *  reads the scene's current interval model and visible records. */
export const sceneModes = (reads: TSceneReads, structure: TStructureReads): Readonly<Record<ViewType, ISceneMode>> => ({
	[VIEW.force]: new ForceMode(reads),
	[VIEW.td]: new LayeredMode("TB", reads, structure),
	[VIEW.lr]: new LayeredMode("LR", reads, structure),
	[VIEW.gantt]: new TimelineMode(reads),
	[VIEW.calendar]: new CalendarMode(reads),
	[VIEW.sequence]: new LifelinesMode(reads),
	[VIEW.spine]: new SpineMode(reads, structure),
	[VIEW.map]: new MapMode(reads),
	[VIEW.globe]: new GlobeMode(reads),
});
