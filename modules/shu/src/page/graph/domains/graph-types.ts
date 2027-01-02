// The polymorphic graph's node/link shapes and the minimal three.js object slices they carry. Shared by the view and the
// DataPipeline subsystem so both speak the same FGNode/FGLink without a circular import through the component.

import type { TNodeNote } from "../../../domains/graph-model.js";
import type { TReachingRay } from "../derivations/edge-curve.js";
import type { TBurn } from "../derivations/highlight.js";

/** A scene object as this view drives it: position, scale, draw order and (where the mark has one) a material that
 *  dims it. Declared structurally so the layout, focus and pick subsystems never import a 3D library: the concrete
 *  implementations satisfy it. */
type V3 = { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
export type Obj3D = {
	position: V3;
	scale: V3;
	renderOrder: number;
	quaternion?: { copy(q: unknown): void };
	material?: { opacity: number; transparent: boolean };
	children?: unknown[];
	/** Parent another object to this one, as a group does its parts. */
	add?(child: unknown): void;
	remove?(child: unknown): void;
};
/**
 * A node's render object behind ONE uniform handle, so pick, billboard, focus dimming and the opacity readback never
 * branch on the kind of mark. A chip and a bar each present this same face.
 */
export interface NodeVisual {
	readonly object: Obj3D; // the scene object that holds the mark's labels, which the lib places + the magnifier scales
	readonly onLanes: boolean; // whether it stands on the plane of the lanes, rather than facing the camera
	readonly hasHighlight: boolean; // wearing the active-node glow right now: the one observable tests read
	readonly labels: readonly MarkLabel[]; // the texts that stand on the mark, which its light also draws
	/** Wear or drop the glow that marks the ACTIVE node, `glow` carrying how it burns right now (strength and colour,
	 *  driven per frame). `hasHighlight` tracks `on` alone, so it stays true through the dimmest part of the breath. */
	setHighlighted(on: boolean, glow: TBurn): void;
	opacity: number; // effective opacity, get for the readback, set for the focus dim
	faceCamera(q: TQuat4): void; // orient to the camera (a chip turns, and a bar on the lanes turns its labels alone)
	/** Whether the mark, drawn `k` times its size, covers the point `right` and `up` of its own on the plane it stands on. */
	covers(right: number, up: number, k: number): boolean;
	/** What the visual draws on the plane it faces, about its point, its labels included. */
	drawn(): TPlaneExtent;
}

/** A reach along one axis about a point, from the lower side to the upper. */
export type TReach = readonly [number, number];

/** What a mark draws about its position on each axis, which a mark that doesn't stand centred on its position reaches unevenly. */
export type TExtent = { x: TReach; y: TReach; z: TReach };

/** Returns the eight corners of the extent `extent` drawn about `at`. */
export const extentCorners = (at: XYZ, { x, y, z }: TExtent): XYZ[] => x.flatMap((dx) => y.flatMap((dy) => z.map((dz) => ({ x: at.x + dx, y: at.y + dy, z: at.z + dz }))));

/** What is drawn on the plane a mark faces, about the mark's point: from left to right, and from bottom to top. */
export type TPlaneExtent = { right: TReach; up: TReach };

/** A text label's render object behind one handle: the label text the scene writes, its colour and opacity, its measured
 *  bounds, and how it faces the camera. troika draws every label (SH28), so a label is a mesh the scene turns each frame. */
export interface LabelVisual {
	text: string;
	color: string;
	/** The colour of the outline that sets the text apart from what it stands on, where the label was drawn with one; undefined otherwise.
	 *  A label drawn without one refuses a halo. */
	halo: string | undefined;
	opacity: number;
	/** The measured bounds of the drawn text about its position, left, bottom, right and top, undefined until its layout has landed. */
	readonly bounds: readonly [number, number, number, number] | undefined;
	faceCamera(q: TQuat4): void;
	/** Release what the label's text holds on the GPU. */
	dispose(): void;
}

/** A label of a mark or an edge, which the scene draws only while the picture has room for it, and whose size is known whether or not it is drawn. */
export interface MarkLabel extends LabelVisual {
	readonly bounds: readonly [number, number, number, number];
	readonly at: XYZ; // where it stands on what holds it
	readonly turns: boolean; // it faces the camera itself, rather than lying on a mark that does
	readonly laying: boolean; // its text is still to be laid out
	readonly stands: boolean; // what holds it stands in a scene
	place(at: XYZ): void;
	show(on: boolean): void; // takes it off the picture with its text kept for its return
}

/** A label that is drawn for as long as it is there, whose object a group parents and positions. */
export type DrawnLabel = LabelVisual & { readonly object: Obj3D };

export type FGNode = {
	id: string;
	name: string;
	/** What the view states on the node beside its record. */
	note?: TNodeNote;
	type: string;
	isCluster?: boolean;
	x?: number;
	y?: number;
	z?: number;
	vx?: number;
	vy?: number;
	vz?: number;
	// The pins that hold a node in the plane through the simulation. Its depth has none: the data states it, and a pin would draw the node at the depth it had before a change.
	fx?: number;
	fy?: number;
	__t?: number; // the z-basis time (epoch ms; see __tField for its source), depth is the time axis: z maps to when the object happened
	/** The field __t came from (the valid-time field, or generatedAtTime on fallback/indexed basis): the hover's unit label. */
	__tField?: string;
	__degree?: number; // number of incident visible links: the depth value under the "# connections" z basis
	__visual?: NodeVisual; // the uniform handle for pick/billboard/focus/opacity: the one place that names the render object's type
	__baseScale?: { x: number; y: number }; // the visual's object's scale as built; magnify multiplies it
	__k?: number; // current magnify multiplier
	__mostK?: number; // the greatest multiplier the mark is drawn at, below 1 where a map drawn near would show its label too large. Undefined where the view sets no limit
	__restK?: number; // the multiplier the mark rests at: above 1 where the resting picture enlarges its label. A pick reads the mark at this size, so a focus's pop never widens it
	properties?: Record<string, unknown>; // carried from the model node, including the merged HypermediaRole that groupKeyOf(n, "role") reads
};

export type FGLink = {
	source: string | FGNode;
	target: string | FGNode;
	predicate: string;
	__label?: MarkLabel; // the edge's predicate, drawn at its midpoint
	__edge?: TEdgeVisual; // the edge's drawn line and arrowhead
	__curve?: TEdgeCurve; // the route the edge was last drawn along, which the library's particles follow
};

/** How an edge's line runs between its ends: straight, a bend through one control point, a loop that leaves and returns to one point, or
 *  an elbow of straight runs through its corners. */
export type TEdgeShape = { kind: "line" } | { kind: "bend"; control: XYZ } | { kind: "loop"; controls: [XYZ, XYZ] } | { kind: "elbow"; corners: XYZ[] };

/** Where an edge's line starts and ends, how it runs between, and where along it (0 to 1) the point of its arrowhead stands. */
export type TEdgeRoute = { start: XYZ; end: XYZ; shape: TEdgeShape; arrowAt: number };

/** An edge's colour and opacity under the focus. */
export type TEdgeColor = { color: string; opacity: number };

/** An edge's route, as THREE's curves state one: a point at a share of its length, and its length. */
export type TEdgeCurve = { getPoint(u: number): XYZ; getLength(): number };

/** The handle the scene holds for an edge's drawn parts. */
export type TEdgeVisual = {
	/** Draws the edge along `route`, and returns the curve it runs on. */
	place(route: TEdgeRoute): TEdgeCurve;
	/** Draws the line and its arrowhead in `color`. */
	paint(color: string): void;
	/** The light of the line and its arrowhead. */
	opacity: number;
	/** Returns how far along `ray` it passes the edge's line, or undefined where it doesn't. */
	passedAt(ray: TReachingRay): number | undefined;
};

/** Returns the multiplier the mark of `n` is drawn at, which is `k` within the greatest that its view draws it at. */
export const drawnK = (n: Pick<FGNode, "__k" | "__mostK">, k = n.__k ?? 1): number => Math.min(k, n.__mostK ?? k);

/** What the scene lights: a node's visual, an edge, a label, or a material. */
export type TLitMark = { opacity: number };

/** The neutral outputs the scene emits; the host re-dispatches or acts on each. */
export const GRAPH_SCENE_EVENT = {
	/** A cluster node was clicked to expand its type: {type}. */
	CLUSTER_EXPAND: "graph-cluster-expand",
	/** A gantt-bar drag committed: {updates: RescheduleUpdate[]} for the host to persist and refetch. */
	RESCHEDULE_REQUEST: "graph-reschedule-request",
	/** Emitted at each repaint end so the host can re-render its control bar. */
	SCENE_CHANGED: "graph-scene-changed",
	/** What of the graph's drawing failed changed: the refusals that stand (`TPageRefusal[]`), each with the control that lays the graph out again. */
	REFUSED: "graph-scene-refused",
	/** The scene started to place its nodes, or ended: how many it places, or undefined once it ended. */
	PLACING: "graph-scene-placing",
	/** An edge a reader chose: its linkKey, stored predicate, and the type that declares the relation. */
	EDGE_CHOSEN: "graph-edge-chosen",
	/** The reader pressed the empty space of the graph. */
	GROUND_PRESSED: "graph-ground-pressed",
	/** An embed scope that shows the schema chips: {types}. */
	SCOPE_REVEALED: "graph-scope-revealed",
} as const;

export type TGraphEdgeChosen = { key: string; predicate: string; declaredBy: string };

export const linkEndId = (e: string | FGNode): string => (typeof e === "string" ? e : e.id);

/** The id-set of a node plus its 1-hop neighbours (the node itself included): every node one link away. One linear pass
 *  over the links; frames or focuses a node's local context. */
export const neighboursOf = (nodeId: string, links: Iterable<FGLink>): Set<string> => {
	const ids = new Set<string>([nodeId]);
	for (const l of links) {
		const s = linkEndId(l.source);
		const t = linkEndId(l.target);
		if (s === nodeId) ids.add(t);
		else if (t === nodeId) ids.add(s);
	}
	return ids;
};

/** Unit quaternion (`x, y, z, w`). */
export type TQuat4 = { readonly x: number; readonly y: number; readonly z: number; readonly w: number };

/** Identity unit quaternion (no rotation). */
export const IDENTITY_QUAT: TQuat4 = { x: 0, y: 0, z: 0, w: 1 };

/** Whether two unit quaternions are the same turn. */
export const isSameTurn = (a: TQuat4, b: TQuat4): boolean => a.x === b.x && a.y === b.y && a.z === b.z && a.w === b.w;

/** A position on the three axes. */
export type XYZ = { x: number; y: number; z: number };

/** The camera's framing: where its orbit looks from, and at what. */
export type TCameraPose = { t: XYZ; p: XYZ };

/** Whether the layout has placed a node: it holds a position on every axis. */
export const isPlaced = <N extends { x?: number; y?: number; z?: number }>(n: N): n is N & XYZ => n.x !== undefined && n.y !== undefined && n.z !== undefined;
