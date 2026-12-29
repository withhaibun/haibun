/**
 * What a host pushes into the graph scene and what the scene reports back: the data slice it renders, the layout choices, the
 * reschedule it requests and the control-bar inputs it emits, with the values each starts from.
 */
import { ISO_BORDERS, type TBorderChoice } from "./borders.js";
import {
	DRAG_SCOPE,
	EDGE_STYLE,
	LAYERED_PLACEMENT,
	LAYOUT_SPACING,
	RADIAL_COMPACTION,
	TREE_DIRECTION,
	type TDragScope,
	type TEdgeStyle,
	type TLayeredPlacement,
	type TLayoutSpacing,
	type TRadialCompaction,
	type TTreeDirection,
} from "./layout-options.js";
import { EQUIRECTANGULAR, type TMapProjection } from "./projections.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TUnresolved } from "../../derivations/task-states.js";
import type { TStatesOf } from "../derivations/gantt-model.js";
import type { GroupKeyMode } from "../derivations/grouping.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import type { TLatestStep } from "../derivations/summary.js";
import type { TAxisLegend, TViewForces } from "./scene-mode.js";
import { DEFAULT_PER_TYPE_LIMIT } from "./snapshot.js";
import { VIEW, type ViewType } from "./views.js";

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
	/** The window of time the records were read in, or undefined for the records of every time. */
	window: TTimeWindow | undefined;
	/** The task states of each subject the host's read of the snapshot states, which a node's mark and a gantt task read. */
	taskStates: TStatesOf;
	/** The records the host's read of task states found that the store doesn't hold, which the scene draws as reference nodes. */
	references: readonly TUnresolved[];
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
	/** Draw in the theme's foreground and background alone, so labels read in any layout; a type is distinguished by its badge and group. */
	monochrome: boolean;
	/** Whose borders a map or a globe draws, or none. */
	borders: TBorderChoice;
	/** The projection a flat map is drawn in. */
	projection: TMapProjection;
	/** Edge routing style across non-lane views. */
	edgeStyle: TEdgeStyle;
	/** Relative spacing density for force and ELK layouts. */
	spacing: TLayoutSpacing;
	/** Which associated nodes move together when dragging a node. */
	dragScope: TDragScope;
	/** Node alignment strategy for ELK layered views (`td`, `lr`). */
	layeredPlacement: TLayeredPlacement;
	/** Flow direction for the ELK tree view. */
	treeDirection: TTreeDirection;
	/** Ring compaction strategy for the ELK radial view. */
	radialCompaction: TRadialCompaction;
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
export interface RescheduleUpdate extends TRecordName {
	data: Record<string, string>;
}

/** The graph-scene-changed payload: the control-bar inputs the host renders. */
export interface GraphSceneChangedDetail {
	groupByAxes: string[];
	/** The options the active view forces, so a host offers only the ones this view honours. */
	forces: TViewForces;
	/** Whether the active view groups by the reader's choice, so a host offers it. */
	offersGrouping: boolean;
	/** Whether the active view draws borders, so a host offers whose. */
	offersBorders: boolean;
	/** Whether the active view draws a flat map, so a host offers its projection. */
	offersProjection: boolean;
	/** Whether the active view honours edge style choices. */
	offersEdgeStyle: boolean;
	/** Whether the active view honours layout spacing choices. */
	offersSpacing: boolean;
	/** Whether the active view honours drag-scope choices. */
	offersDragScope: boolean;
	/** Whether the active view honours layered node placement choices. */
	offersLayeredPlacement: boolean;
	/** Whether the active view honours tree flow direction choices. */
	offersTreeDirection: boolean;
	/** Whether the active view honours radial ring compaction choices. */
	offersRadialCompaction: boolean;
	paintOptions: Array<{ id: string; label: string }>;
	counts: { nodes: number; references: number; edges: number; relTypes: number; asGroups: number; omitted: TCounted; pruned: number };
	latestStep: TLatestStep;
	axisLegend: TAxisLegend | null;
	/** One task of each type the active view places tasks of that a reader reschedules, so a host offers the write of each type. */
	reschedulable: readonly TRecordName[];
	/** The user's drag-pins (id → [x,y]) so the host can persist them across reloads. */
	pins: Record<string, [number, number]>;
}

export const DEFAULT_MODEL: GraphSceneModel = {
	quads: [],
	visibleQuads: [],
	clusters: [],
	knownClusters: new Map(),
	hiddenGraphs: [],
	hiddenPredicates: [],
	perTypeLimit: DEFAULT_PER_TYPE_LIMIT,
	timeCursor: null,
	window: undefined,
	taskStates: new Map(),
	references: [],
};
export const DEFAULT_CONFIG: GraphSceneConfig = {
	viewType: VIEW.force,
	flatten: false,
	grouped: false,
	groupBy: "type",
	zBasis: "valid",
	labelAsZ: false,
	nodeLabels: true,
	edgeLabels: true,
	monochrome: false,
	borders: ISO_BORDERS,
	projection: EQUIRECTANGULAR,
	edgeStyle: EDGE_STYLE.auto,
	spacing: LAYOUT_SPACING.normal,
	dragScope: DRAG_SCOPE.component,
	layeredPlacement: LAYERED_PLACEMENT.balanced,
	treeDirection: TREE_DIRECTION.DOWN,
	radialCompaction: RADIAL_COMPACTION.wedge,
	follow: false,
	prune: false,
	readAsDocument: false,
};
