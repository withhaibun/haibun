/**
 * What a host pushes into the graph scene and what the scene reports back: the data slice it renders, the layout choices, the
 * reschedule it requests and the control-bar inputs it emits, with the values each starts from.
 */
import { initialLayoutChoice, type TLayoutChoice, type TLayoutOptionKey } from "./layout-options.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TUnresolved } from "../../derivations/task-states.js";
import type { TGraphAbout } from "../derivations/about.js";
import type { TNodeNotes } from "../../../domains/graph-model.js";
import type { TEdgeNotes } from "../derivations/edge-notes.js";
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
	/** The record the graph is about, undefined for a graph of every record its filter shows. */
	about: TGraphAbout | undefined;
	/** What each edge states beneath its predicate, by its key. */
	edgeNotes: TEdgeNotes;
	/** What the view states on its nodes. */
	nodeNotes: TNodeNotes;
}

/** The layout choices, owned and persisted by the host, pushed down as a plain object so the scene doesn't hold persisted state. */
export interface GraphSceneConfig extends TLayoutChoice {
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
	/** Keep the active (selected) node centred and readable: every selection change and every settle re-frames its
	 *  local context (the node + its 1-hop neighbours), keeping the user's orbit. */
	follow: boolean;
	/** Prune nodes without a visible edge: a visible-model adjustment, so every medium (WebGL, sequence, still,
	 *  JSON-LD, the accessible document) reads the same pruned graph. */
	prune: boolean;
	/** Hold the accessible document open beside the scene. It is always there and always current: a keyboard reader
	 *  tabs into it, and this shows it to everyone else too. */
	readAsDocument: boolean;
	/** Show the legend of a layout that states one. */
	legend: boolean;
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
	/** The layout options the active view offers, by their keys. */
	options: readonly TLayoutOptionKey[];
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
	about: undefined,
	edgeNotes: new Map(),
	nodeNotes: new Map(),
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
	...initialLayoutChoice(),
	follow: false,
	prune: false,
	readAsDocument: false,
	legend: true,
};
