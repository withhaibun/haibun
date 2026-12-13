// The polymorphic's render-type subsystem: the view's `viewType` union promoted into a pluggable RenderType: one object per
// layout (force/td/lr, gantt, sequence) that owns BOTH sides of every layout-mode dispatch, so the force config and the
// node placement can never disagree about where a node goes. The component holds a Map<id, RenderType> + the active one;
// switching type swaps the active object, re-layouts, re-frames.
//
// THE CRUX (3D views): a node's force lane target (the groupX/groupY pull) and its data-assigned z BOTH read ONE method:
// lanePlacement(id): so the two cannot diverge mid-settle (the "node teleports while the layout is still settling"
// failure). A gantt RenderType returns {y, z} from its placement cache; the force-family RenderTypes return undefined (without a
// lane: the layout owns x/y, z is the recorded-time depth). polymorphic-render-type.test.ts pins this.
//
// THE SEQUENCE: a sequence diagram is gantt rotated 90°, participants are lanes, time is the SAME z axis gantt uses, and
// each participant is a lifeline (a pillar along z). So SequenceRenderType is a 3D peer of gantt: it returns its {y,z}
// lanePlacement from a cached pure layout (mapGraphToSeqLayout) and suppresses the generic grouping (its lifelines ARE the
// grouping). It also exposes seqModel()/seqLayout(), the actors + messages and the lane placement, for inspect()/tests.
//
// Wired the same way as PolymorphicCamera / DataPipeline: each RenderType is constructed with accessor deps read at CALL
// time, so the component's per-repaint layout-target caches (ganttTargets) stay current behind a getter.

import { nothing, type TemplateResult } from "lit";
import { mapGraphToSeq, mapGraphToSeqLayout, type TSeqModel, type SeqNode, type SeqEdge, type SeqLayout, type TSeqMapOptions } from "../derivations/sequence-model.js";
import { layeredPositions, type LayeredDirection, LAYERED_MIN_FLOW_SPAN, LAYERED_Z_FACTOR } from "../derivations/layered-solver.js";
import { GRAPH_LINK_CURVATURE } from "../derivations/ego-layout.js";
import { linkKey } from "../derivations/model-hash.js";
import { DEFAULT_SPINE_RELATIONS, spineLayout, spineLinkCurvature, spineLinkWidth, type TSpineModel, type TSpineRelations } from "../derivations/spine-layout.js";
import { truncateLabel } from "../derivations/layout-forces.js";
import type { GanttTarget, TGanttPlacement, TLanePlace } from "../derivations/gantt-layout.js";
import type { TDrawnSummary } from "../derivations/effort-forecast.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import { presentationForType } from "../derivations/type-presentation.js";
import type { NodeMark } from "../domains/graph-scene.js";
import { VIEW, type ViewType, REFRAME, type ReframeMode, FRAME, type FrameMove, LANE_PLANE_X } from "../domains/views.js";

/** Default line width for views that draw uniform edges. */
export const DEFAULT_LINK_WIDTH = 0.5;

/** Sentinel a render type's `controls()` returns when it doesn't add a control to the shared control bar (lit's no-render value). */
type ControlsFragment = TemplateResult | typeof nothing;

/** Context a render type's `controls()` reads to build its OWN control fragment. The views don't add controls of their own
 *  (a sequence is actors + messages, without a toggle), so this is empty; kept as the extension point. */
type RenderTypeControlsCtx = Record<string, never>;

/** A node's pinned target: the {x,y} the groupX/groupY force pulls it to, plus the z it is placed on when the view sets
 *  one (the time axis). ONE source, so the force config and the data-assigned z can't drift. A gantt/sequence lane sets
 *  {y,z} (x falls to 0); the td/lr layered flow sets {x,y} (z stays the recorded-time depth). undefined = the free force. */
type LanePlacement = { x?: number; y: number; z?: number };

/** The calendar context a node's @type presenter needs to paint a duration mark (a gantt bar's span, and the room on its lane past
 *  the bar's end). undefined = the node doesn't have a time mark in this view (a point-in-time chip). */
type MarkTime = { start: number; end: number; zExtent: number };

/** Live caches the component exposes; every getter is read at CALL time so a per-repaint-refreshed map is current. */
/** A day of a calendar's span, with the records placed at it. */
type TSpanEnd = { day: string; records: TRecordName[] };
/** What a view's axes mean, for the reader: the span its time axis covers, the rows it draws, those no record dates, which are placed
 *  after their prerequisites, and the finish the rows it holds forecast, each with the records it is read from. */
export type TAxisLegend = { from: TSpanEnd; to: TSpanEnd; undated: TRecordName[] } & TDrawnSummary;

export type RenderTypeDeps = {
	ganttTarget: (id: string) => GanttTarget | undefined;
	lanePlace: (id: string) => TLanePlace | undefined; // where the calendar placed a shown node, a task or not
	/** The calendar the bars were placed on, and the records at each end of it and with no date: what the gantt axis legend names. */
	ganttPlacement: () => TGanttPlacement;
	/** What the records the view draws state together, which the gantt axis legend states. */
	drawnSummary: () => TDrawnSummary;
};

/** The data the SequenceRenderType reads to derive its actors/messages + lane layout: the visible graph (nodes + edges,
 *  with each node's merged role + recorded time), the human form of an edge predicate, and the display label for a
 *  participant id. Read at CALL time so the layout reflects the current model. */
export type SeqRenderDeps = {
	seqNodes: () => ReadonlyArray<SeqNode>;
	seqEdges: () => ReadonlyArray<SeqEdge>;
	seqOptions: () => TSeqMapOptions;
	spineRelations?: () => TSpineRelations;
};

/** The layout options a view overrides while active. */
export type TViewForces = { grouped?: boolean; flatten?: boolean; labelAsZ?: boolean };

/** What a LANE view (gantt, sequence) settles: its bars are its grouping, its axis is time, so grouping into container
 *  cells, flattening that axis, and labelling a chip with its depth are options of the free views, not of these. */
const LANE_FORCES: TViewForces = { grouped: false, flatten: false, labelAsZ: false };

/** One layout's behaviour, capturing both sides of every dispatch the view makes on its old `viewType` union. */
export interface RenderType {
	readonly viewType: ViewType;
	/** The camera aim queued on entering this view-type. */
	reframeMode(): ReframeMode;
	/** The framing the fit button re-establishes while this view is active, view-relative fit. */
	fitMove(): FrameMove;
	/** THE shared source: the force lane target AND the node-z come from this one call, so they can't diverge. */
	lanePlacement(id: string): LanePlacement | undefined;
	/** The duration-mark calendar context for a node's @type presenter (gantt bars); undefined for a point-in-time chip. */
	markTime(id: string): MarkTime | undefined;
	/** The mark the node's type presents it as in this view. */
	markOf(n: FGNode): NodeMark;
	/** Does a node drag reschedule along the time z (gantt), or move the node in the x/y plane (everything else)? */
	readonly dragReschedules: boolean;
	/** Time reads left to right in this view, z is the calendar axis and the camera faces the lane plane, so any
	 *  other medium showing this view (the SVG still) faces it too, and a bar is drawn as the one face the camera looks at. */
	readonly timeIsHorizontal: boolean;
	/** Gantt mixes the time z into the model hash (a reschedule moves bars without touching nodes/links). */
	readonly hashFoldsZ: boolean;
	/** This view is built on ACTORS: it draws a bar per actor, so the actor types must be shown for it to read at all. */
	readonly needsActors: boolean;
	/** The layout options this view OVERRIDES while it is active. A lane view draws on a time axis and its bars are its
	 *  grouping, so a remembered "grouped" or "flatten" choice does not apply: it would place nodes in container cells
	 *  or collapse the very axis the view reads along. Declared here so choosing the view settles the conflict once,
	 *  rather than each consumer tracking which options a view can't honour. */
	readonly forces: TViewForces;
	/** The x of every node of this view, when the view lays out in ONE plane: the sequence draws on x=0 (its wide
	 *  actor chips ARE the lifelines), so its placement doesn't carry an x of its own. undefined = the view places its own x. */
	readonly lanePlaneX: number | undefined;
	/** A node's label caps it, upright above the mark, rather than lying over it: the sequence-diagram read of a
	 *  participant's name over its vertical lifeline. */
	readonly capsNodeLabels: boolean;
	/** This view draws the calendar ruler along its time axis (the baseline, its ticks and their dates). */
	readonly drawsCalendarAxis: boolean;
	/** This view places each record after the records it depends on, so a sample that leaves some out misplaces the rest: while
	 *  the sample omits records of a type it places, the view reads that type's next page. */
	readonly readsWhole: boolean;
	/** What this view's axes mean, for the reader: gantt's z is a linear calendar span and its y is one row per task, so
	 *  the legend names that span and that count. null = the axes don't carry a meaning of their own. */
	axisLegend(): TAxisLegend | null;
	/** The structural flow this view lays out along, for inspect() and its tests: which way the ranks read and along
	 *  which axis they advance. null = the view is not a layered flow. */
	layeredFlow(): { direction: "td" | "lr"; flowAxis: "x" | "y" } | null;
	/** A LANE view (gantt) IS its own grouping, the lanes are the axis, so the generic group/group-by controls and the
	 *  role/type enclosure boxes don't apply: true suppresses them while this view is active. The 2D sequence likewise
	 *  suppresses them (it doesn't have 3D enclosures at all). */
	readonly suppressesGrouping: boolean;
	/** Whether the view groups by the reader's choice, in group cells or in sections of its lanes, so the controls offer it. */
	readonly offersGrouping: boolean;
	/** This view's OWN control fragment for the shared control bar, or `nothing` when the view doesn't add controls of its own. */
	controls(ctx: RenderTypeControlsCtx): ControlsFragment;
	/** Depth scale factor multiplying free `depthZ` (`1` in force, `LAYERED_Z_FACTOR` in structural `{x,y}` layouts). */
	readonly zFactor: number;
	/** Per-link stroke width for the visual renderer. */
	linkWidth(link: FGLink): number;
	/** Per-link Bezier curvature for the visual renderer. */
	linkCurvature(link: FGLink): number;
	/** The actors + messages model for inspect()/tests (the sequence's protocol read). Present only on the sequence view. */
	seqModel?(): TSeqModel;
	/** The 3D sequence layout (participant lanes + per-node placement): the pillars, framing extent, and inspect read it.
	 *  Present only on the sequence view. */
	seqLayout?(): SeqLayout;
	/** The spine layout model (positions, trunk sequence, branch sides, edge roles) for inspect()/tests. Present only on spine view. */
	spineModel?(): TSpineModel;
}

abstract class BaseRenderType implements RenderType {
	constructor(protected deps: RenderTypeDeps) {}
	abstract readonly viewType: ViewType;
	reframeMode(): ReframeMode {
		return REFRAME.front;
	}
	/** A lane view has ONE canonical frame, so its aim IS its fit; the force family doesn't have a canonical aim, so fit keeps
	 *  the user's orbit and re-frames the bounds. Derived from `reframeMode`: the rule is stated once, for every view. */
	fitMove(): FrameMove {
		const aim = this.reframeMode();
		return aim === REFRAME.front ? FRAME.fit : aim;
	}
	lanePlacement(_id: string): LanePlacement | undefined {
		return undefined;
	}
	markTime(_id: string): MarkTime | undefined {
		return undefined;
	}
	markOf(n: FGNode): NodeMark {
		const t = this.markTime(n.id);
		return presentationForType(n.type).mark(n, t ? { time: t } : {});
	}
	readonly forces: TViewForces = {};
	readonly needsActors: boolean = false;
	readonly lanePlaneX: number | undefined = undefined;
	readonly capsNodeLabels: boolean = false;
	readonly drawsCalendarAxis: boolean = false;
	readonly readsWhole: boolean = false;
	axisLegend(): TAxisLegend | null {
		return null;
	}
	layeredFlow(): { direction: "td" | "lr"; flowAxis: "x" | "y" } | null {
		return null;
	}
	readonly dragReschedules: boolean = false;
	readonly timeIsHorizontal: boolean = false;
	readonly hashFoldsZ: boolean = false;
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

/** td / lr: a layered (Sugiyama) structural flow. The pure layeredPositions over the visible model gives each node a
 *  pinned {x,y} the cohesion force holds it at, recomputed only when the visible-node array reference changes (a repaint
 *  hands a fresh array), the same caching the sequence uses, so per-node lanePlacement reads are fast. z stays the
 *  recorded-time depth, so the flow reads structurally in x/y while time reads in depth (the option can still flatten it). */
class LayeredRenderType extends BaseRenderType {
	override readonly zFactor = LAYERED_Z_FACTOR;
	constructor(
		readonly viewType: "td" | "lr",
		deps: RenderTypeDeps,
		private modelDeps: SeqRenderDeps,
	) {
		super(deps);
	}
	// Grouping by type/role is ORTHOGONAL to the DAG ranks, so the layered view does NOT suppress it (unlike the lane
	// views, whose lanes ARE their grouping): a person can still gather kinds into boxes over the hierarchy.
	private cacheRef?: ReadonlyArray<SeqNode>;
	private cached?: Map<string, { x: number; y: number }>;
	private positions(): Map<string, { x: number; y: number }> {
		const nodes = this.modelDeps.seqNodes();
		if (this.cacheRef !== nodes || !this.cached) {
			this.cacheRef = nodes;
			const direction: LayeredDirection = this.viewType === VIEW.td ? "TB" : "LR";
			const named = nodes.map((n) => ({ id: n.id, label: truncateLabel(n.displayLabel ?? n.id) })); // bound the label so nodeWidth can't fan a layer out
			const raw = layeredPositions(named, this.modelDeps.seqEdges(), direction);
			// Stretch the rank axis UP TO LAYERED_MIN_FLOW_SPAN so the hierarchy clears the time-depth, but only upward: a
			// DAG already taller than that keeps its natural spacing, and a wide left-right flow isn't blown up.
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
		const p = this.positions().get(id);
		return p ? { x: p.x, y: p.y } : undefined;
	}
	override layeredFlow(): { direction: "td" | "lr"; flowAxis: "x" | "y" } | null {
		return { direction: this.viewType, flowAxis: this.viewType === VIEW.td ? "y" : "x" };
	}
}

/** gantt: tasks placed on the calendar, y = lane row, z = bar centre on the linear time axis; a drag reschedules. */
export class GanttRenderType extends BaseRenderType {
	readonly viewType = VIEW.gantt;
	override reframeMode(): ReframeMode {
		return REFRAME.gantt;
	}
	override lanePlacement(id: string): LanePlacement | undefined {
		return this.deps.lanePlace(id);
	}
	override markTime(id: string): MarkTime | undefined {
		const t = this.deps.ganttTarget(id);
		return t ? { start: t.start, end: t.end, zExtent: t.zLen } : undefined;
	}
	override readonly dragReschedules = true;
	override readonly timeIsHorizontal: boolean = true;
	override readonly hashFoldsZ = true;
	override readonly lanePlaneX = LANE_PLANE_X;
	override readonly forces: TViewForces = LANE_FORCES;
	override readonly drawsCalendarAxis = true;
	/** A calendar places no node in a group cell, and sections its lanes by the reader's grouping. */
	override get offersGrouping(): boolean {
		return true;
	}
	override readonly readsWhole = true;
	override axisLegend(): TAxisLegend | null {
		const { scale, first, last, undated } = this.deps.ganttPlacement();
		if (!scale) return null;
		const summary = this.deps.drawnSummary();
		const drawn = new Map(summary.records.map((record) => [record.id, record]));
		const recordsOf = (ids: readonly string[]): TRecordName[] => ids.flatMap((id) => drawn.get(id) ?? []);
		const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
		return {
			from: { day: day(scale.min), records: recordsOf(first) },
			to: { day: day(scale.min + scale.span), records: recordsOf(last) },
			undated: recordsOf(undated),
			...summary,
		};
	}
}

/** sequence: a 3D sequence diagram aligned with gantt, participants are lanes on y, time is the SHARED z axis (the same
 *  z=time gantt uses), each participant a vertical lifeline (pillar along z) with its events on it at their time and
 *  cross-participant edges as the messages. Reuses gantt's {y,z} placement (so the force lane-y and the node-z match)
 *  and the lane-plane framing, rolled 90° so participants read across the top and time reads downward. The pure
 *  mapGraphToSeqLayout is cached per visible-model reference; lanePlacement feeds the same force + node-z path as gantt. */
export class SequenceRenderType extends BaseRenderType {
	readonly viewType = VIEW.sequence;
	override readonly needsActors = true;
	constructor(
		deps: RenderTypeDeps,
		private seqDeps: SeqRenderDeps,
	) {
		super(deps);
	}
	override readonly forces: TViewForces = LANE_FORCES;
	override readonly timeIsHorizontal: boolean = true;
	override readonly lanePlaneX = LANE_PLANE_X;
	override readonly capsNodeLabels = true;
	override reframeMode(): ReframeMode {
		return REFRAME.sequence;
	}
	private cacheRef?: ReadonlyArray<SeqNode>;
	private cached?: SeqLayout;
	/** The 3D layout (participants→lanes, events→time on z), recomputed only when the visible-node array reference changes
	 *  (a repaint hands a fresh array), so per-node lanePlacement reads are fast. */
	seqLayout(): SeqLayout {
		const nodes = this.seqDeps.seqNodes();
		if (this.cacheRef !== nodes || !this.cached) {
			this.cacheRef = nodes;
			this.cached = mapGraphToSeqLayout(nodes, this.seqDeps.seqEdges(), this.seqDeps.seqOptions());
		}
		return this.cached;
	}
	override lanePlacement(id: string): LanePlacement | undefined {
		return this.seqLayout().placement.get(id);
	}
	/** A participant's lifeline IS a gantt duration bar: its active-window span drives the SAME box mark gantt uses (zExtent
	 *  = window length), so markFor emits a box for a participant and a point-in-time chip for an artifact, without a bespoke shape. */
	override markTime(id: string): MarkTime | undefined {
		const s = this.seqLayout().spans.get(id);
		return s ? { start: s.z0, end: s.z1, zExtent: Math.abs(s.z1 - s.z0) } : undefined;
	}
	/** The actors + messages model for inspect()/tests (the protocol read of the same layout). */
	seqModel(): TSeqModel {
		const { seqNodes, seqEdges, seqOptions } = this.seqDeps;
		return mapGraphToSeq(seqNodes(), seqEdges(), seqOptions());
	}
}

/** spine: general trunk-and-branch structural layout keeping every reader depth/group/colour option active. */
class SpineRenderType extends BaseRenderType {
	readonly viewType = VIEW.spine;
	override readonly zFactor = LAYERED_Z_FACTOR;
	constructor(
		deps: RenderTypeDeps,
		private modelDeps: SeqRenderDeps,
	) {
		super(deps);
	}
	private cacheRef?: ReadonlyArray<SeqNode>;
	private cached?: TSpineModel;
	spineModel(): TSpineModel {
		const nodes = this.modelDeps.seqNodes();
		if (this.cacheRef !== nodes || !this.cached) {
			this.cacheRef = nodes;
			const rels = this.modelDeps.spineRelations ? this.modelDeps.spineRelations() : DEFAULT_SPINE_RELATIONS;
			this.cached = spineLayout(nodes, this.modelDeps.seqEdges(), rels);
		}
		return this.cached;
	}
	override lanePlacement(id: string): LanePlacement | undefined {
		const p = this.spineModel().positions.get(id);
		return p ? { x: p.x, y: p.y } : undefined;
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

/** Build the registry: one RenderType per view-type, all sharing the one injected deps so the active one always reads
 *  the component's current layout-target caches. The component holds this Map and the active RenderType. */
export const buildRenderTypeRegistry = (deps: RenderTypeDeps, seqDeps: SeqRenderDeps): Map<ViewType, RenderType> =>
	new Map<ViewType, RenderType>([
		[VIEW.force, new ForceRenderType(VIEW.force, deps)],
		[VIEW.td, new LayeredRenderType(VIEW.td, deps, seqDeps)],
		[VIEW.lr, new LayeredRenderType(VIEW.lr, deps, seqDeps)],
		[VIEW.gantt, new GanttRenderType(deps)],
		[VIEW.sequence, new SequenceRenderType(deps, seqDeps)],
		[VIEW.spine, new SpineRenderType(deps, seqDeps)],
	]);
