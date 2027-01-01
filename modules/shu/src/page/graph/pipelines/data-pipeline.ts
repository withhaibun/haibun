// The polymorphic's data-flow subsystem: it turns the (time-filtered, type-gated) quad model into the {nodes, links}
// the force engine renders, and owns the layout-stable bookkeeping that flow needs: the per-id FGNode map (reused
// across repaints so a node's three.js visual and scale refs survive), the FGLink map (reused so __label
// refs are never orphaned), the parked positions of nodes that left the visible set, and the one-per-lifetime sqrt-age
// depth scale (re-derived only at the coarse-tick moments, never on a plain streaming merge). The component calls
// toGraphData from repaint/repaintLayout and delegates capturePositions/hashCurrentModel/extractTimes to it.
//
// Wired the same way as PolymorphicCamera: constructor-injected accessor deps, read at CALL time, so a late-bound scene
// ref or a per-repaint-refreshed component field is always current. The pipeline places a lane view's interval model, which the
// scene modes, the camera and the reading read from it; the component drives the group anchors and the magnify pop.

import { containerLabelOf, drawnAsGroup, groupKeyOf, type GroupKeyMode, type GroupAnchor } from "../derivations/grouping.js";
import type { TLaneSection } from "../domains/graph-scene.js";
import { timeZScale, timeZ, spanZScale, spanZ, subjectValidTimes, type TimeZScale, type TSubjectTimes } from "../derivations/time-axis.js";
import { quadsToGanttModel, type RelOf, type TGanttTask, type TStatesOf } from "../derivations/gantt-model.js";
import { IN_READ_FIELD, TASK_STATES_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { isSchemaType } from "../../../derivations/ontology-projection.js";
import { intervalNodesOf, type TActorEdges, type TIntervalModel } from "../derivations/interval-model.js";
import { hashModel, linkKey } from "../derivations/model-hash.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { GraphModel } from "../../../domains/graph-model.js";
import { omittedLabel } from "../../../derivations/graph-model.js";
import { type FGNode, type FGLink, type XYZ, isPlaced, linkEndId } from "../domains/graph-types.js";
import type { ISceneMode } from "../ports.js";

const NEWCOMER_SEED_SPREAD = 40; // a streamed node spawns within this radius of its neighbour/type so it eases in instead of flying from the origin
const TIME_DEPTH_MAX = 700; // depth range in world units, full span of the visible dates fills this. The auto-fit frames the 3D bounds, so more depth mostly backs the camera off (it reads as separation only up to ~the x/y layout spread) and pushes the deepest nodes small enough that the focus magnifier pops them harder: a moderate range. The sqrt scale (time-axis) does the real work of making long gaps read deeper than short ones.

import { chipText, sameChipSize, truncateLabel } from "../derivations/layout-forces.js";
import { gridSlot } from "../derivations/group-grid.js";

/** A node's degree, read from a map `degrees` seeds with every visible node. */
const degreeOf = (degrees: ReadonlyMap<string, number>, id: string): number => {
	const degree = degrees.get(id);
	if (degree === undefined) throw new Error(`data pipeline: node ${id} has no counted degree because it isn't among the visible nodes`);
	return degree;
};

/** Accessors the component supplies; every getter is read at CALL time (per-repaint component fields stay current). */
export type DataPipelineDeps = {
	mode: () => Pick<ISceneMode, "placesByRecord" | "onLanes" | "elkLayout" | "model" | "placeOf" | "depthOf" | "pinOf" | "seedsGroups">; // the active mode, whose one place for a node both the force and the depth read
	flatten: () => boolean;
	grouped: () => boolean;
	groupBy: () => GroupKeyMode;
	sectionAxis: () => GroupKeyMode | undefined; // the axis a timeline sections its rows by: the reader's grouping, which a lane view keeps without drawing enclosures
	groupNames: () => ReadonlyMap<string, string>; // the title of each record a group names that the view doesn't draw, by its id
	containerRels: () => readonly string[]; // the edges that name the record a record is part of: a grouping axis among them draws its edges as the group boxes
	quads: () => TQuad[]; // cgState.quads
	visibleQuads: () => TQuad[];
	hiddenGraphs: () => string[]; // cgState.hiddenGraphs
	visibleModel: () => GraphModel;
	welcomes: () => boolean; // whether a node this build adds arrives while the reader looks, so it is announced
	timeCursor: () => number | null; // the resolved cursor (a pinned view's frozen instant, else the global cursor); null = live
	zBasis: () => "valid" | "indexed" | "connections"; // what places depth: the object's valid time (its declared field), its indexed time (generatedAtTime), or its number of connections
	relationOf: RelOf; // the catalog's relation of a predicate, which the gantt reads a task's schedule by
	taskStates: () => TStatesOf; // the values the host's read of task states states of each subject of the snapshot
	validTimeFieldFor: (type: string) => string | undefined; // the catalog's validTimeField per label, undefined for a name it doesn't declare
	groupAnchors: () => Map<string, GroupAnchor>;
	groupSizes: () => Map<string, { w: number; h: number }>;
	actorEdges: () => TActorEdges; // the edge labels whose target is a record's source actor, and its destination actor, which lifelines read
	actorLabel: (id: string) => string; // the label an actor's lane is headed with
	marksResized: () => void; // a lane view's marks changed length, so each node's object is built again
	userPinXY: (id: string) => { x: number; y: number } | undefined; // where the user dropped this node (persisted across reloads). It outranks every deterministic pin: a placement by hand is a decision, and a layout that puts the node back rejects it
	startNewcomerPop: (n: FGNode) => void; // welcome a streamed node: its glow, and the cartoon grow-in where decoration runs (the magnify subsystem owns the easing)
};

export class DataPipeline {
	constructor(private deps: DataPipelineDeps) {}

	// Reused across repaints so a node's three.js visual and scale refs survive and link __label refs are
	// never orphaned. The component reads these through delegating getters; the pipeline is their sole writer.
	nodeMap = new Map<string, FGNode>();
	linkMap = new Map<string, FGLink>();
	/** Positions of nodes that left the visible set (filtered out by time cursor or group change). Restored when the
	 *  node re-enters so it reappears where it was, not at the group anchor. */
	parkedPositions = new Map<string, { x: number; y: number }>();
	// The sqrt-age depth scale, cached so a streaming merge does NOT re-derive it: re-deriving from the new min/max ages
	// would shift every settled node's z (its camera distance, hence its perspective size + magnify), reading as the whole
	// graph rescaling. The scale is the documented "coarse now tick": it advances only on first load, a scrub-cursor
	// change, or a deliberate relayout, never on a plain data arrival. Null until the first scale is built.
	zScaleCache?: { scale: TimeZScale; cursorMs: number; cursor: number | null };
	/** The links the group boxes draw, which the picture doesn't draw as lines: each names the container of its source under the grouping axis. */
	asGroups = new Set<FGLink>();
	/** Where the active lane view places the records it draws, undefined off a lane view. */
	intervals?: TIntervalModel;
	/** The length of each mark the lane view drew last, which a change of rebuilds every node's object. */
	private markLengths = "";
	/** The axis a timeline's drawn sections group its rows by, undefined where it doesn't draw sections. */
	private sectionsDrawn?: GroupKeyMode;

	/** The quads that render as nodes: the time-filtered slice minus any type the user hid: the SAME gate as
	 *  visibleModel, so gantt and the force view never disagree about which graphs are shown. The gantt model MUST build
	 *  from these (not raw visibleQuads) so the time scale and lanes match exactly what's on screen. Instrumentation
	 *  graphs are hidden by default (the host derives hiddenGraphs via effectiveHiddenTypes), so they stay out of the
	 *  gantt span/lanes until the user shows them. */
	renderableQuads(): TQuad[] {
		const hidden = new Set(this.deps.hiddenGraphs());
		return this.deps.visibleQuads().filter((q) => !hidden.has(q.namedGraph));
	}

	/** Whether the last graph brought a box, or made a drawn one another size, in a layout that places boxes. */
	#boxesChanged = false;

	/** Holds each of `nodes` that `stands` states has a place where it is, for a feed that places the others, and returns those held. Where the
	 *  graph brought a box or changed the size of one none is held: such a layout places every box against the others, so one held from an earlier layout would be drawn over them. `through` holds each with a place whatever changed. */
	holdPlaced(nodes: readonly FGNode[], stands: (id: string) => boolean, through = false): FGNode[] {
		if (this.#boxesChanged && !through) return [];
		const held = nodes.filter((n) => (through || stands(n.id)) && n.x !== undefined && n.y !== undefined && n.fx === undefined);
		for (const n of held) [n.fx, n.fy] = [n.x, n.y];
		return held;
	}

	/** Hash the visible model for the unchanged-model skip. A mode that places nodes by their records counts each place (a reschedule moves
	 *  bars without touching nodes/links); the scrub cursor counts too (a scrub re-places every node's depth without touching
	 *  the node/link set, so a cursor-only move must still register as a change, else the skip drops it and the view
	 *  refreshes only on an incidental resize). Both rules are stated HERE, not at each call site, repaint and repaintLayout
	 *  share it and can't silently diverge. */
	hashCurrentModel(nodes: FGNode[], links: FGLink[]): number {
		const mode = this.deps.mode();
		return hashModel(nodes, links, mode.placesByRecord ? (id) => mode.placeOf(id) : undefined, this.deps.timeCursor());
	}

	/** Where each placed node is now. A node the layout hasn't placed is left out, so a tween starts it at its target. */
	capturePositions(): Map<string, XYZ> {
		const m = new Map<string, XYZ>();
		for (const n of this.nodeMap.values()) if (isPlaced(n)) m.set(n.id, { x: n.x, y: n.y, z: n.z });
		return m;
	}

	/** Depth times per subject: the object's valid time under the valid basis, generatedAtTime under the indexed
	 *  basis (see time-axis subjectValidTimes): each carrying the FIELD it came from for the hover label. */
	extractTimes(): TSubjectTimes {
		const indexed = LinkRelations.GENERATED_AT_TIME.rel;
		// Always compute a time (for the hover + the "label as date" toggle); only the "indexed" basis reads generatedAtTime,
		// valid AND connections use the declared valid-time field. The connections basis places depth by degree, not this.
		const fieldFor = this.deps.zBasis() === "indexed" ? () => indexed : this.deps.validTimeFieldFor;
		return subjectValidTimes(this.deps.quads(), fieldFor, indexed);
	}

	/** Incident visible-link count per node: the depth value under the "# connections" z basis. Counts only edges whose
	 *  BOTH ends are in the visible node set (the same set that becomes links), so a node's degree matches what is drawn. */
	private degrees(nodeIds: Set<string>, edges: ReadonlyArray<{ from: string; to: string }>): Map<string, number> {
		const d = new Map<string, number>([...nodeIds].map((id) => [id, 0]));
		for (const e of edges) {
			if (!d.has(e.from) || !d.has(e.to)) continue;
			d.set(e.from, degreeOf(d, e.from) + 1);
			d.set(e.to, degreeOf(d, e.to) + 1);
		}
		return d;
	}

	/** Places the records the active lane view draws through the interval model, before the node loop reads each node's place: the tasks of
	 *  the quads the view renders for a timeline and a calendar, a timeline's sectioned as the reader groups the graph, and the actor edges for lifelines. */
	private placeIntervals(times: TSubjectTimes): void {
		const { nodes, edges } = this.deps.visibleModel();
		const byId = new Map(nodes.map((n) => [n.id, n]));
		// A timeline groups its lanes as the reader groups the graph: a lane's section is its group on the chosen axis, titled as its enclosure is.
		const axis = this.deps.sectionAxis();
		const labelById = new Map([...this.deps.groupNames(), ...nodes.map((n) => [n.id, n.displayLabel ?? n.id] as const)]);
		const sectionOf = (id: string): TLaneSection | undefined => {
			const node = byId.get(id);
			if (axis === undefined || node === undefined) return undefined;
			const key = groupKeyOf(node, axis);
			return { id: key, title: containerLabelOf(key, axis, labelById) };
		};
		const tasks = (): TGanttTask[] => quadsToGanttModel(this.renderableQuads(), this.deps.relationOf, this.deps.taskStates(), this.deps.visibleQuads()).tasks;
		this.intervals = this.deps.mode().model({ nodes: intervalNodesOf(nodes, times), edges, tasks, sectionOf, actorEdges: this.deps.actorEdges(), labelOf: this.deps.actorLabel });
		this.sectionsDrawn = (this.intervals?.ruler?.sections.length ?? 0) > 0 ? axis : undefined;
		// A mark's length and its repeats are built into its object, so a change of any rebuilds every mark.
		const lengths = [...(this.intervals?.places ?? [])].flatMap(([id, { zExtent, repeats }]) => (zExtent === undefined ? [] : [JSON.stringify([id, zExtent, repeats])])).join("|");
		if (lengths !== this.markLengths) this.deps.marksResized();
		this.markLengths = lengths;
	}

	/** Whether the picture draws link `l` as a line: a link a group box draws isn't, and a lane view draws only the links its layout draws. */
	drawsLink(l: FGLink): boolean {
		if (this.asGroups.has(l)) return false;
		return this.intervals === undefined || this.intervals.edges.has(linkKey({ source: linkEndId(l.source), target: linkEndId(l.target), predicate: l.predicate }));
	}

	toGraphData(refreshScale: boolean): { nodes: FGNode[]; links: FGLink[]; freshLinks: FGLink[] } {
		const { nodes, edges } = this.deps.visibleModel();
		const times = this.extractTimes();
		this.placeIntervals(times); // before the node loop reads each node's place on a lane view's plane
		// Depth (z) is the pure, headless-tested time→z math (@haibun/shu/graph/time-axis.ts), referenced to "now" (a scrub
		// cursor when set). The scale is CACHED and re-derived only at the coarse-tick moments: first load, a scrub-cursor
		// move, or a deliberate relayout, NOT on a streaming merge, whose new min/max ages would otherwise reshape it and
		// teleport every settled node's depth (its camera distance → perspective size + magnify, i.e. the graph "rescaling").
		const cursor = this.deps.timeCursor(); // the cursor (null = live): the cache keys off this, never off the resolved nowRef
		const nowRef = cursor ?? Date.now(); // clock, comparing the resolved clock would re-fit every live frame (the bug).
		const cached = this.zScaleCache;
		const cursorMoved = cached !== undefined && cached.cursor !== cursor; // a scrub set/move/clear is a deliberate re-place
		// !cached IS the first-load/post-reset case (zScaleCache and the graph reset together)
		const current =
			!cached || refreshScale || cursorMoved
				? {
						scale: timeZScale(
							[...times.values()].map((t) => t.ms),
							nowRef,
							TIME_DEPTH_MAX,
						),
						cursorMs: nowRef,
						cursor,
					}
				: cached;
		// A scale over one age, or over zero ages, places every node at one depth, which isn't a scale at all: the first build of a
		// graph that arrives in pieces holds whatever landed first, and holding that scale left every node on the z=0
		// plane for the rest of the reading. Holding a scale protects settled nodes from being placed again, and a graph
		// at one depth doesn't have settled nodes to protect, so only a scale that spreads them is held.
		if (current.scale.range > 0) this.zScaleCache = current;
		const { scale: zScale, cursorMs } = current;
		// The "# connections" z basis: depth is node degree, not time. Its scale is derived FRESH each build (unlike the
		// time scale), degree changes only when edges do, i.e. only on a data change that already repaints, so a
		// per-frame teleport doesn't occur. HIGH degree is toward the FRONT (small z) so hubs come forward.
		const zBasis = this.deps.zBasis();
		const degrees = zBasis === "connections" ? this.degrees(new Set(nodes.map((n) => n.id)), edges) : undefined;
		// The scale spans the linked nodes; a node without a visible link rests at the back with the least linked.
		const linkedDegrees = degrees ? [...degrees.values()].filter((degree) => degree > 0) : undefined;
		const degreeScale = linkedDegrees ? spanZScale(linkedDegrees, TIME_DEPTH_MAX) : undefined;
		const mode = this.deps.mode();
		const flatten = this.deps.flatten();
		const grouped = this.deps.grouped();
		const groupBy = this.deps.groupBy();
		const groupAnchors = this.deps.groupAnchors();
		const groupSizes = this.deps.groupSizes();
		const welcomes = this.deps.welcomes();
		const nextMap = new Map<string, FGNode>();
		const fgNodes: FGNode[] = [];
		const unseeded: FGNode[] = []; // newcomers without a position yet (ungrouped, or grouped without an anchor), seeded from neighbours below
		// Per grouped node, its stable index within its group + the group size: the deterministic in-cell grid seed reads
		// these so members land on a fixed √count grid (without Math.random), and the cohesion + collide then only refine.
		const groupIndex = new Map<string, { i: number; c: number }>();
		if (grouped) {
			const byGroup = new Map<string, string[]>();
			for (const n of nodes) {
				const k = groupKeyOf({ type: n.type, properties: n.properties }, groupBy);
				const arr = byGroup.get(k);
				if (arr) arr.push(n.id);
				else byGroup.set(k, [n.id]);
			}
			for (const ids of byGroup.values()) {
				ids.sort();
				ids.forEach((id, i) => groupIndex.set(id, { i, c: ids.length }));
			}
		}
		const boxed = mode.elkLayout !== undefined;
		/** What a node's chip reads: a mark on a lane doesn't draw its note. */
		const drawn = (name: string, note: FGNode["note"]): string => chipText(name, mode.onLanes ? undefined : note);
		this.#boxesChanged = false;
		for (const n of nodes) {
			const label = truncateLabel(n.displayLabel ?? n.id); // bound a long base64 id so the chip can't render hundreds of units wide
			const name = n.omitted === undefined ? label : n.isCluster ? omittedLabel(n.omitted) : `${label} (${omittedLabel(n.omitted)} links)`;
			const existing = this.nodeMap.get(n.id);
			// The deterministic PIN target. Grouped: the container cell (groupPin) wins in every view, so the member lies in
			// its shelf-packed cell and the box stays exclusive. Ungrouped: the lane pin wins: the td/lr Sugiyama {x,y} or the
			// gantt/sequence lane. Both fixed via fx/fy. The key reads n.properties so the merged role resolves here (fgNode
			// carries them below). A node without a pin keeps its parked place or seeds from a neighbour.
			const groupKey = groupKeyOf({ type: n.type, properties: n.properties }, groupBy);
			const anchor = grouped ? groupAnchors.get(groupKey) : undefined;
			const size = anchor ? groupSizes.get(groupKey) : undefined;
			const gi = anchor ? groupIndex.get(n.id) : undefined;
			const groupPin = anchor && size && gi ? gridSlot(anchor, size, gi.i, gi.c) : undefined;
			// A node the user dragged stays where they dropped it: a placement by hand is a decision, and a layout that puts it
			// back rejects it. A mode that computes each node's place from its record doesn't hold a hand's place.
			// The mode states where its node is pinned: at its slot in a group, at the place it computes, or where the reader dropped it.
			const dropped = mode.placesByRecord ? undefined : this.deps.userPinXY(n.id);
			const pin = mode.pinOf(mode.placeOf(n.id), dropped, groupPin);
			const groupSeed = mode.seedsGroups && grouped ? groupPin : undefined;
			const pinAt = (node: FGNode): void => {
				if (!pin) return;
				node.x = pin.x;
				node.y = pin.y;
				node.fx = pin.x; // FIX the node at its deterministic position: the force can't spread (and so overlap) a pinned node
				node.fy = pin.y;
				node.vx = 0;
				node.vy = 0;
			};
			const seedAt = (node: FGNode, target: { x: number; y: number }): void => {
				node.x = target.x;
				node.y = target.y;
				node.fx = undefined;
				node.fy = undefined;
				node.vx = 0;
				node.vy = 0;
			};
			if (boxed && (existing === undefined || !sameChipSize(chipText(existing.name, existing.note), chipText(name, n.note)))) this.#boxesChanged = true;
			let fgNode: FGNode;
			// The library makes the object of a node it holds once, so a node whose chip reads another way is another node to it, and every other node keeps its object.
			if (existing && existing.type === n.type && drawn(existing.name, existing.note) === drawn(name, n.note)) {
				fgNode = existing;
				pinAt(fgNode);
				if (!pin && groupSeed && (refreshScale || fgNode.x === undefined || fgNode.y === undefined)) seedAt(fgNode, groupSeed);
			} else if (existing) {
				const { x, y, z, vx, vy, vz } = existing;
				fgNode = { id: n.id, name, type: n.type, isCluster: n.isCluster, x, y, z, vx, vy, vz };
				pinAt(fgNode);
				if (!pin && groupSeed && (refreshScale || fgNode.x === undefined || fgNode.y === undefined)) seedAt(fgNode, groupSeed);
			} else {
				fgNode = { id: n.id, name, type: n.type, isCluster: n.isCluster };
				const parked = this.parkedPositions.get(n.id);
				if (parked) this.parkedPositions.delete(n.id);
				if (pin) pinAt(fgNode);
				else if (groupSeed) seedAt(fgNode, groupSeed);
				else if (parked) {
					fgNode.x = parked.x;
					fgNode.y = parked.y;
				} else {
					unseeded.push(fgNode); // ungrouped (or without an anchor): seed from a placed neighbour once the links are built
				}
				if (welcomes) this.deps.startNewcomerPop(fgNode); // newly arrived: welcomed, and grown in where decoration runs
			}
			// The model node's properties (including the merged HypermediaRole, so groupKeyOf(fgNode, "role") resolves), with the task
			// states its record holds, which its mark reads.
			const task = this.deps.taskStates().get(n.id);
			fgNode.properties = task === undefined ? n.properties : { ...n.properties, [TASK_STATES_FIELD]: task.states, [IN_READ_FIELD]: task.inRead };
			const subjectTime = times.get(n.id); // the node's time, surfaced on hover + the "label as date" toggle, and the depth value under a time basis
			fgNode.note = n.note;
			fgNode.__t = subjectTime?.ms;
			fgNode.__tField = subjectTime?.field;
			const degree = degrees ? degreeOf(degrees, n.id) : undefined;
			fgNode.__degree = degree;
			// The depth value: under the "# connections" basis it is node degree (high degree → front, small z); otherwise
			// the recorded-time (sqrt-age) depth. A newcomer outside the cached age range (older than max → z>zMax behind the
			// camera, or newer than min → z<0) clamps to the plane until the next coarse-tick recompute re-fits the scale.
			// A node without a time reads as made at the cursor, the front plane.
			const timeDepth = subjectTime === undefined ? 0 : Math.min(TIME_DEPTH_MAX, timeZ(subjectTime.ms, cursorMs, zScale));
			const depthZ = degreeScale === undefined || degree === undefined ? timeDepth : TIME_DEPTH_MAX - spanZ(degree, degreeScale);
			// z is the time axis, which the mode reads the depth on. Flattening stands every node on the front plane, where a schema's
			// types, which have no time, always stand.
			fgNode.z = isSchemaType(n.type) || flatten ? 0 : mode.depthOf(n.id, depthZ);
			nextMap.set(n.id, fgNode);
			fgNodes.push(fgNode);
		}
		// Park positions of nodes leaving the visible set so they can re-enter in place.
		for (const [id, n] of this.nodeMap) {
			if (!nextMap.has(id) && n.x !== undefined && n.y !== undefined) this.parkedPositions.set(id, { x: n.x, y: n.y });
		}
		this.nodeMap = nextMap;
		const ids = new Set(fgNodes.map((n) => n.id));
		// Reuse existing FGLink objects so __label is never orphaned by a repaint, losing
		// that ref forces applyFocus to retry 30 frames before it can highlight incident edges.
		// Fresh = absent from the previous linkMap; detecting here avoids a second pass.
		const prevLinkMap = this.linkMap;
		const freshLinks: FGLink[] = [];
		const nextLinkMap = new Map<string, FGLink>();
		// X-DECISION: the boxes draw a container edge axis's edges, the boxes of the grouped view or the sections of a timeline, so the picture doesn't also draw them as lines.
		const boxAxis = grouped ? groupBy : this.sectionsDrawn;
		const edgeAxis = boxAxis !== undefined && this.deps.containerRels().includes(boxAxis) ? boxAxis : undefined;
		const source = (id: string): FGNode => {
			const n = nextMap.get(id);
			if (n === undefined) throw new Error(`data pipeline: an edge starts at node ${id}, which isn't among the visible nodes`);
			return n;
		};
		this.asGroups = new Set();
		const links: FGLink[] = edges
			.filter((ed) => ids.has(ed.from) && ids.has(ed.to))
			.map((ed) => {
				const k = linkKey({ source: ed.from, target: ed.to, predicate: ed.predicate });
				const reused = prevLinkMap.get(k);
				const src = source(ed.from);
				const dst = source(ed.to);
				// Resolve endpoints to live FGNode objects here because the library's own link force is removed,
				// so ELK (and any mode that skips force-layout's layoutInput) would otherwise leave string ids that
				// three-forcegraph skips in linkPositionUpdate.
				const l = reused === undefined ? { source: src, target: dst, predicate: ed.predicate } : reused;
				l.source = src;
				l.target = dst;
				nextLinkMap.set(k, l);
				const asGroup = edgeAxis !== undefined && drawnAsGroup(ed, src, edgeAxis, this.deps.relationOf);
				if (asGroup) this.asGroups.add(l);
				else if (welcomes && reused === undefined) freshLinks.push(l);
				return l;
			});
		this.linkMap = nextLinkMap;
		if (unseeded.length) this.seedNewcomers(unseeded, links);
		return { nodes: fgNodes, links, freshLinks };
	}

	/**
	 * Place newcomers next to where they belong so they ease in instead of flying from the origin (the "jiggling mess"
	 * when many of a type stream in): near a connected, already-placed neighbour; else near the centroid of placed
	 * same-type nodes; else left at the origin. A small jitter keeps coincident newcomers from exploding off each other.
	 */
	private seedNewcomers(newcomers: FGNode[], links: FGLink[]): void {
		const placed = (id: string): { x: number; y: number } | undefined => {
			const n = this.nodeMap.get(id);
			return n && n.x !== undefined && n.y !== undefined ? { x: n.x, y: n.y } : undefined;
		};
		const newIds = new Set(newcomers.map((n) => n.id));
		const neighbours = new Map<string, string[]>();
		const addNeighbour = (k: string, v: string): void => {
			const a = neighbours.get(k);
			if (a) a.push(v);
			else neighbours.set(k, [v]);
		};
		for (const l of links) {
			const s = linkEndId(l.source);
			const t = linkEndId(l.target);
			if (newIds.has(s)) addNeighbour(s, t);
			if (newIds.has(t)) addNeighbour(t, s);
		}
		const typeCentroids = new Map<string, { x: number; y: number; n: number }>();
		for (const n of this.nodeMap.values()) {
			if (newIds.has(n.id) || n.x === undefined || n.y === undefined) continue;
			const c = typeCentroids.get(n.type);
			if (c === undefined) typeCentroids.set(n.type, { x: n.x, y: n.y, n: 1 });
			else {
				c.x += n.x;
				c.y += n.y;
				c.n += 1;
			}
		}
		const jitter = (): number => (Math.random() - 0.5) * 2 * NEWCOMER_SEED_SPREAD;
		for (const n of newcomers) {
			const linked = neighbours.get(n.id);
			let base = linked?.map(placed).find((p) => p !== undefined);
			if (!base) {
				const c = typeCentroids.get(n.type);
				if (c) base = { x: c.x / c.n, y: c.y / c.n };
			}
			if (!base) continue; // isolated first-of-its-kind: the lib's default placement is fine
			n.x = base.x + jitter();
			n.y = base.y + jitter();
		}
	}
}
