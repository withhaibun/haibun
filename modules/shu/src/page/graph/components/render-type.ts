// The polymorphic's render-type subsystem: one object per layout (force, td/lr, spine, and the lane views), each owning both sides of every
// layout dispatch, so the force config and the node placement can't disagree about where a node goes. The component holds a
// Map<ViewType, RenderType> and the active one; switching the view swaps it, lays out again and frames again.
//
// A node's force target and its data-assigned z both read one method, lanePlacement(id), so the two can't diverge mid-settle.
//
// The lane views, gantt, calendar and sequence, are one IntervalRenderType each with its layout of time: a timeline, a calendar or
// lifelines. Each reads the interval model the data pipeline places as it feeds the scene, so what a lane view draws, how it is dragged
// and what it frames follow from its layout rather than from a flag of each view.

import { nothing, type TemplateResult } from "lit";
import { layeredPositions, type LayeredDirection, LAYERED_MIN_FLOW_SPAN, LAYERED_Z_FACTOR } from "../derivations/layered-solver.js";
import { GRAPH_LINK_CURVATURE } from "../derivations/ego-layout.js";
import { linkKey } from "../derivations/model-hash.js";
import { DEFAULT_SPINE_RELATIONS, spineLayout, spineLinkCurvature, spineLinkWidth, type TSpineModel, type TSpineRelations } from "../derivations/spine-layout.js";
import { truncateLabel } from "../derivations/layout-forces.js";
import { INTERVAL_LAYOUT, isTimeline, placesByDate, type TIntervalEdge, type TIntervalLayout, type TIntervalModel, type TIntervalNode } from "../derivations/interval-model.js";
import type { TDrawnSummary } from "../derivations/effort-forecast.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import { presentationForType } from "../derivations/type-presentation.js";
import type { NodeMark } from "../domains/graph-scene.js";
import type { PresentContext } from "../derivations/node-presenters.js";
import { VIEW, type ViewType, REFRAME, type ReframeMode, FRAME, type FrameMove, LANE_PLANE_X } from "../domains/views.js";

/** Default line width for views that draw uniform edges. */
export const DEFAULT_LINK_WIDTH = 0.5;

/** Sentinel a render type's `controls()` returns when it doesn't add a control to the shared control bar (lit's no-render value). */
type ControlsFragment = TemplateResult | typeof nothing;

/** Context a render type's `controls()` reads to build its OWN control fragment. The views don't add controls of their own
 *  (a sequence is actors + messages, without a toggle), so this is empty; kept as the extension point. */
type RenderTypeControlsCtx = Record<string, never>;

/** A node's pinned target: the {x,y} the force pulls it to, and the z a lane view places it at along time. One source, so the force config
 *  and the data-assigned z can't drift. The td/lr flow and the spine set {x,y}, whose z stays the recorded-time depth. undefined = the free force. */
type LanePlacement = { x: number; y: number; z?: number };

/** A day of a timeline's span, with the records placed at it. */
type TSpanEnd = { day: string; records: TRecordName[] };
/** What a timeline's axes mean, for the reader: the span its time axis covers, the rows it draws, those no record dates, which are placed
 *  after their prerequisites, and the finish the rows it holds forecast, each with the records it is read from. */
export type TTimelineLegend = { from: TSpanEnd; to: TSpanEnd; undated: TRecordName[] } & TDrawnSummary;
/** What a view states of its axes: a timeline's span, or the day a calendar that leaves repeats out draws them until, with the records that repeat. */
export type TAxisLegend = TTimelineLegend | { repeatsUntil: TSpanEnd };

/** What the render types read, at call time: the interval model the pipeline placed for the active lane view, and what the records the
 *  view draws state together. */
export type RenderTypeDeps = { intervals: () => TIntervalModel | undefined; drawnSummary: () => TDrawnSummary };

/** What a structural layout reads, at call time: the visible records with their times, the edges between them, and the relations the spine
 *  reads as its trunk and branches. */
export type TStructureDeps = { nodes: () => ReadonlyArray<TIntervalNode>; edges: () => ReadonlyArray<TIntervalEdge>; spineRelations?: () => TSpineRelations };

/** The layout options a view overrides while active. */
export type TViewForces = { grouped?: boolean; flatten?: boolean; labelAsZ?: boolean };

/** One layout's behaviour, capturing both sides of every dispatch the view makes on its `viewType`. */
export interface RenderType {
	readonly viewType: ViewType;
	/** The layout of time this view draws its records on a lane plane with: a timeline, a calendar or lifelines. undefined = a free or structural view. */
	readonly intervals: TIntervalLayout | undefined;
	/** The camera aim queued on entering this view-type. */
	reframeMode(): ReframeMode;
	/** The framing the fit button re-establishes while this view is active, view-relative fit. */
	fitMove(): FrameMove;
	/** The shared source: the force lane target and the node-z come from this one call, so they can't diverge. */
	lanePlacement(id: string): LanePlacement | undefined;
	/** The mark the node's type presents it as in this view. */
	markOf(n: FGNode): NodeMark;
	/** The layout options this view overrides while it is active. A lane view draws on a time axis and its lanes are its grouping, so a
	 *  remembered "grouped" or "flatten" choice does not apply: it would place nodes in container cells or collapse the axis the view reads
	 *  along. Declared here so choosing the view settles the conflict once. */
	readonly forces: TViewForces;
	/** What this view's axes mean, for the reader: a timeline's z is a linear span and its y one lane per task, so the legend names that span
	 *  and that count. null = the axes don't carry a meaning of their own. */
	axisLegend(): TAxisLegend | null;
	/** The structural flow this view lays out along, for inspect() and its tests: which way the ranks read and along which axis they
	 *  advance. null = the view is not a layered flow. */
	layeredFlow(): { direction: "td" | "lr"; flowAxis: "x" | "y" } | null;
	/** A lane view's lanes are its grouping, so the generic group controls and the enclosure boxes don't apply: true suppresses them. */
	readonly suppressesGrouping: boolean;
	/** Whether the view groups by the reader's choice, in group cells or in sections of its lanes, so the controls offer it. */
	readonly offersGrouping: boolean;
	/** This view's own control fragment for the shared control bar, or `nothing` when the view doesn't add controls of its own. */
	controls(ctx: RenderTypeControlsCtx): ControlsFragment;
	/** Depth scale factor multiplying free `depthZ` (`1` in force, `LAYERED_Z_FACTOR` in structural `{x,y}` layouts). */
	readonly zFactor: number;
	/** Per-link stroke width for the visual renderer. */
	linkWidth(link: FGLink): number;
	/** Per-link Bezier curvature for the visual renderer. */
	linkCurvature(link: FGLink): number;
	/** The spine layout model (positions, trunk sequence, branch sides, edge roles) for inspect()/tests. Present only on spine view. */
	spineModel?(): TSpineModel;
}

abstract class BaseRenderType implements RenderType {
	constructor(protected deps: RenderTypeDeps) {}
	abstract readonly viewType: ViewType;
	readonly intervals: TIntervalLayout | undefined = undefined;
	reframeMode(): ReframeMode {
		return REFRAME.front;
	}
	/** A lane view has one canonical frame, so its aim is its fit; the force family doesn't have a canonical aim, so fit keeps the user's
	 *  orbit and frames the bounds again. Derived from `reframeMode`: the rule is stated once, for every view. */
	fitMove(): FrameMove {
		const aim = this.reframeMode();
		return aim === REFRAME.front ? FRAME.fit : aim;
	}
	lanePlacement(_id: string): LanePlacement | undefined {
		return undefined;
	}
	/** The length along time of the node's mark, which a mark with a span draws as a box, and where it is drawn again. Without one the mark is a chip. */
	protected markExtent(_id: string): PresentContext {
		return {};
	}
	markOf(n: FGNode): NodeMark {
		return presentationForType(n.type).mark(n, this.markExtent(n.id));
	}
	readonly forces: TViewForces = {};
	axisLegend(): TAxisLegend | null {
		return null;
	}
	layeredFlow(): { direction: "td" | "lr"; flowAxis: "x" | "y" } | null {
		return null;
	}
	readonly zFactor: number = 1;
	/** Grouping controls are offered unless the view forces grouping off: the same declaration, read for the controls. */
	get suppressesGrouping(): boolean {
		return this.forces.grouped === false;
	}
	get offersGrouping(): boolean {
		return !this.suppressesGrouping;
	}
	controls(_ctx: RenderTypeControlsCtx): ControlsFragment {
		return nothing;
	}
	linkWidth(_link: FGLink): number {
		return DEFAULT_LINK_WIDTH;
	}
	linkCurvature(_link: FGLink): number {
		return GRAPH_LINK_CURVATURE;
	}
}

/** force: the free d3 force layout owns x/y; z is the recorded-time depth (without a lane). */
export class ForceRenderType extends BaseRenderType {
	constructor(
		readonly viewType: "force",
		deps: RenderTypeDeps,
	) {
		super(deps);
	}
}

/** td / lr: a layered (Sugiyama) structural flow. The pure layeredPositions over the visible model gives each node a pinned {x,y} the
 *  cohesion force holds it at, recomputed only when the visible-node array reference changes. z stays the recorded-time depth, so the flow
 *  reads structurally in x/y while time reads in depth. Grouping by type or role is orthogonal to the ranks, so it isn't suppressed. */
class LayeredRenderType extends BaseRenderType {
	override readonly zFactor = LAYERED_Z_FACTOR;
	constructor(
		readonly viewType: "td" | "lr",
		deps: RenderTypeDeps,
		private structure: TStructureDeps,
	) {
		super(deps);
	}
	private cacheRef?: ReadonlyArray<TIntervalNode>;
	private cached?: Map<string, { x: number; y: number }>;
	private positions(): Map<string, { x: number; y: number }> {
		const nodes = this.structure.nodes();
		if (this.cacheRef !== nodes || !this.cached) {
			this.cacheRef = nodes;
			const direction: LayeredDirection = this.viewType === VIEW.td ? "TB" : "LR";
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
	override lanePlacement(id: string): LanePlacement | undefined {
		return this.positions().get(id);
	}
	override layeredFlow(): { direction: "td" | "lr"; flowAxis: "x" | "y" } | null {
		return { direction: this.viewType, flowAxis: this.viewType === VIEW.td ? "y" : "x" };
	}
}

/** What a lane view settles: its lanes are its grouping and its axis is time, so grouping into container cells, flattening that axis,
 *  and labelling a chip with its depth are options of the free views, not of these. */
const LANE_FORCES: TViewForces = { grouped: false, flatten: false, labelAsZ: false };

/** A lane view: its records on the lane plane, each at the place its interval model gives it, a mark with a span drawn as a box of that
 *  length along time. A timeline and a calendar are framed looking down +x with time horizontal, and a timeline sections its lanes by the reader's grouping; lifelines
 *  are framed rolled so the actors read across and time reads down. */
export class IntervalRenderType extends BaseRenderType {
	override readonly forces: TViewForces = LANE_FORCES;
	constructor(
		readonly viewType: ViewType,
		override readonly intervals: TIntervalLayout,
		deps: RenderTypeDeps,
	) {
		super(deps);
	}
	override reframeMode(): ReframeMode {
		return placesByDate(this.intervals) ? REFRAME.gantt : REFRAME.sequence;
	}
	override get offersGrouping(): boolean {
		return isTimeline(this.intervals);
	}
	override lanePlacement(id: string): LanePlacement | undefined {
		const place = this.deps.intervals()?.places.get(id);
		return place === undefined ? undefined : { x: LANE_PLANE_X, y: place.y, z: place.z };
	}
	protected override markExtent(id: string): PresentContext {
		const { zExtent, repeats } = this.deps.intervals()?.places.get(id) ?? {};
		return { ...(zExtent === undefined ? {} : { zExtent }), ...(repeats === undefined ? {} : { repeats }) };
	}
	override axisLegend(): TAxisLegend | null {
		const model = this.deps.intervals();
		if (model === undefined) return null;
		const summary = this.deps.drawnSummary();
		const drawn = new Map(summary.records.map((record) => [record.id, record]));
		const recordsOf = (ids: readonly string[]): TRecordName[] => ids.flatMap((id) => drawn.get(id) ?? []);
		const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
		const { scale, first, last, undated, repeatsUntil } = model;
		if (repeatsUntil !== undefined) return { repeatsUntil: { day: day(repeatsUntil.time), records: recordsOf(repeatsUntil.ids) } };
		if (scale === undefined) return null;
		return {
			from: { day: day(scale.min), records: recordsOf(first) },
			to: { day: day(scale.min + scale.span), records: recordsOf(last) },
			undated: recordsOf(undated),
			...summary,
		};
	}
}

/** spine: general trunk-and-branch structural layout keeping every reader depth/group/colour option active. */
class SpineRenderType extends BaseRenderType {
	readonly viewType = VIEW.spine;
	override readonly zFactor = LAYERED_Z_FACTOR;
	constructor(
		deps: RenderTypeDeps,
		private structure: TStructureDeps,
	) {
		super(deps);
	}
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
	override lanePlacement(id: string): LanePlacement | undefined {
		return this.spineModel().positions.get(id);
	}
	private edgeInfo(link: FGLink) {
		return this.spineModel().edgeRoles.get(linkKey({ source: linkEndId(link.source), target: linkEndId(link.target), predicate: link.predicate }));
	}
	override linkWidth(link: FGLink): number {
		return spineLinkWidth(this.edgeInfo(link));
	}
	override linkCurvature(link: FGLink): number {
		return spineLinkCurvature(this.edgeInfo(link));
	}
}

/** Build the registry: one RenderType per view-type, all sharing the injected deps so the active one always reads the component's current
 *  interval model and visible records. The component holds this Map and the active RenderType. */
export const buildRenderTypeRegistry = (deps: RenderTypeDeps, structure: TStructureDeps): Map<ViewType, RenderType> =>
	new Map<ViewType, RenderType>([
		[VIEW.force, new ForceRenderType(VIEW.force, deps)],
		[VIEW.td, new LayeredRenderType(VIEW.td, deps, structure)],
		[VIEW.lr, new LayeredRenderType(VIEW.lr, deps, structure)],
		[VIEW.gantt, new IntervalRenderType(VIEW.gantt, INTERVAL_LAYOUT.timeline, deps)],
		[VIEW.calendar, new IntervalRenderType(VIEW.calendar, INTERVAL_LAYOUT.calendar, deps)],
		[VIEW.sequence, new IntervalRenderType(VIEW.sequence, INTERVAL_LAYOUT.lifelines, deps)],
		[VIEW.spine, new SpineRenderType(deps, structure)],
	]);
