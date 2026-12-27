/**
 * The pick controller of a graph scene: which node or edge a press, a click, a hover or a projection names, and a node's drag. A pick casts
 * a ray from the pointer through the camera, and reads where it crosses each node's mark, from the place and the size the graph holds for the node rather than from
 * what was drawn last, so it is right between two frames; a projection runs the
 * same camera the other way, so a pick lands on the node a projection names. The drag machine holds a drag's states and
 * pins; this controller owns the pointer's events and the ray geometry it hands that machine (SH21, CA3D5).
 */
import { NodeDrag, type NodeDragDeps } from "../machines/node-drag.js";
import { DRAG_THRESHOLD_PX } from "../../../domains/elements.js";
import type { TReachingRay } from "../derivations/edge-curve.js";
import { cameraBasis, clientToNdc, ndcToClient, type TClientPoint } from "../derivations/project.js";
import { drawnK, isPlaced, type FGLink, type FGNode } from "../domains/graph-types.js";
import type { TWakeCause } from "../../../domains/graph-blips.js";
import type { RenderContext } from "../components/render-context.js";

type Vec3 = { x: number; y: number; z: number };
type TPlane = { setFromNormalAndCoplanarPoint(normal: Vec3, point: Vec3): unknown };
type TRay = {
	setFromCamera(coords: { x: number; y: number }, camera: unknown): void;
	ray: { origin: Vec3; direction: Vec3; intersectPlane(plane: TPlane, target: Vec3): Vec3 | null };
};
/** The slice of A-Frame's THREE a pick constructs: a ray from the pointer, the plane a drag slides along, and the points
 *  a projection carries through the camera. */
export type TPickThree = {
	Raycaster: new () => TRay;
	Plane: new () => TPlane;
	Vector2: new (x?: number, y?: number) => { x: number; y: number };
	Vector3: new (x?: number, y?: number, z?: number) => Vec3 & { set(x: number, y: number, z: number): void; project(camera: unknown): Vec3 };
};

/** The multiplier the node's mark rests at: as large as the resting picture draws it for its label to be read. */
const restingK = (n: FGNode): number => (n.__baseScale === undefined ? 1 : drawnK(n, n.__restK ?? 1));
/** The render order the node's mark is drawn at. */
const drawnAt = ({ __visual }: FGNode): number => __visual?.object.renderOrder ?? 0;
/** The plane of the lanes, whose right is later time (z) and whose up is y. */
const LANES = { right: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } } as const;
/** How far from an edge's line, in client pixels, a pointer still picks it, since a line is often thinner than a pixel. */
const EDGE_REACH_PX = 3;
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** What the pointer is on: a node, or an edge where it is on no node. */
export type TPicked = { node?: FGNode; edge?: FGLink };

type TPickControllerDeps = {
	world: RenderContext<FGNode, FGLink>;
	three: () => TPickThree | undefined;
	/** The drag's hooks into the scene: the engine, the gantt reschedule, and the pins a drop leaves. */
	drag: Omit<NodeDragDeps, "pick" | "makePlane" | "planeHit" | "nodes" | "setControlsEnabled">;
	/** Whether a layout tween owns the nodes, so a press doesn't start a drag. */
	tweening: () => boolean;
	/** A click that didn't move past the drag threshold: on the node or the edge the press picked, or on empty space. */
	clicked: (picked: TPicked, e: MouseEvent) => void;
	/** The pointer moved, on a node, or on empty space or during a drag when undefined. */
	hovered?: (node: FGNode | undefined, e?: PointerEvent) => void;
	/** The pointer came onto an edge, or left it for none. */
	edgeHovered: (edge: FGLink | undefined) => void;
	/** The pointer left the canvas, so a hover it caused ends. */
	left: () => void;
	markDirty: (cause: TWakeCause) => void;
	teardown: (end: () => void) => void;
};

export class PickController {
	readonly drag: NodeDrag;
	#hoveredEdge: FGLink | undefined;
	#lastCanvasSize: { width: number; height: number } | undefined;

	constructor(private readonly deps: TPickControllerDeps) {
		this.drag = new NodeDrag({
			...deps.drag,
			pick: (e) => this.pickAt(e).node,
			makePlane: (n) => this.#dragPlaneFor(n),
			planeHit: (e, plane) => (plane ? this.#pointerPlaneHit(e, plane as TPlane) : null),
			nodes: () => deps.world.nodeMap.values(),
			setControlsEnabled: (on) => {
				const controls = deps.world.controls;
				if (controls) controls.enabled = on;
			},
		});
	}

	/** Attach the pointer's events to the canvas: a click opens the node its press picked, and a press on a node drags it. */
	attach(canvas: HTMLCanvasElement): void {
		let pressed: { x: number; y: number; picked: TPicked } | null = null;
		// The pick runs at the press, because document click listeners run before this one and can move the camera.
		const onPress = (e: PointerEvent) => {
			pressed = { x: e.clientX, y: e.clientY, picked: this.pickAt(e) };
		};
		const onClick = (e: MouseEvent) => {
			const press = pressed;
			pressed = null;
			if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_THRESHOLD_PX) return;
			this.deps.clicked(press.picked, e);
		};
		// Ctrl/meta is the camera's modifier: a modified press orbits, even over a chip, so a dense graph leaves a pixel from
		// which the camera rotates. A press during a tween or a drag is ignored.
		const onDown = (e: PointerEvent) => {
			if (e.button !== 0 || this.deps.tweening() || this.drag.dragging || e.ctrlKey || e.metaKey) return;
			this.drag.down(e);
			if (this.drag.pendingId === null) return;
			try {
				canvas.setPointerCapture(e.pointerId); // keeps moves flowing outside the canvas
			} catch {
				// A synthetic pointer lacks a capturable id; the drag then stays within the canvas.
			}
		};
		const onMove = (e: PointerEvent) => {
			this.deps.markDirty("pointer");
			// A mark at the picture's edge is drawn over the nodes, so what the pointer is on changes while the node under it doesn't.
			const held = this.drag.dragging || this.deps.tweening();
			const { node, edge } = held ? {} : this.pickAt(e);
			this.#hoverEdge(edge);
			this.deps.hovered?.(node, held ? undefined : e);
			this.drag.move(e);
		};
		const onUp = () => this.drag.up();
		const onEnter = () => this.deps.markDirty("pointer");
		const onLeave = () => {
			this.#hoverEdge(undefined);
			this.deps.markDirty("focus"); // draw the hover magnify easing out after the pointer leaves
			this.deps.left();
		};
		// Capture phase: a press on a node disables the controls before OrbitControls' own pointerdown starts a pan.
		const listeners: Array<[string, (e: never) => void, boolean]> = [
			["pointerdown", onPress, false],
			["click", onClick, false],
			["pointerdown", onDown, true],
			["pointermove", onMove, false],
			["pointerup", onUp, false],
			["pointercancel", onUp, false],
			["pointerenter", onEnter, false],
			["pointerleave", onLeave, false],
		];
		for (const [type, listener, capture] of listeners) canvas.addEventListener(type, listener as EventListener, capture);
		this.deps.teardown(() => {
			for (const [type, listener, capture] of listeners) canvas.removeEventListener(type, listener as EventListener, capture);
		});
	}

	/** The pixel a node is drawn at, through the camera with its matrix current, as the pick's ray is, and whether it is in front of the camera. Null before the scene
	 *  holds a camera and a canvas, or for an id the graph lacks. */
	project(id: string): (TClientPoint & { inFront: boolean }) | null {
		const T = this.deps.three();
		const { camera, canvas, nodeMap } = this.deps.world;
		const n = nodeMap.get(id);
		if (!T || !camera || !canvas || n === undefined || !isPlaced(n)) return null;
		camera.updateMatrixWorld?.(true);
		const ndc = new T.Vector3(n.x, n.y, n.z).project(camera);
		return { ...ndcToClient(ndc, canvas.getBoundingClientRect()), inFront: Math.abs(ndc.z) < 1 };
	}

	/**
	 * Compare the canvas's place with the last sample, in whole pixels so subpixel jitter doesn't refresh in a loop. A move
	 * (a strip scrolled, a column opened) needs nothing, since a pick reads the canvas's place itself. Returns whether the size changed, which the
	 * scene draws again at its new aspect.
	 */
	canvasResized(): boolean {
		const canvas = this.deps.world.canvas;
		if (!canvas) return false;
		const b = canvas.getBoundingClientRect();
		const r = { width: Math.round(b.width), height: Math.round(b.height) };
		const prev = this.#lastCanvasSize;
		this.#lastCanvasSize = r;
		return prev !== undefined && (prev.width !== r.width || prev.height !== r.height);
	}

	/** A ray from the pointer through the camera, built from a current camera matrix: a pick can run between frames, after
	 *  a reframe the render hasn't drawn, and a stale matrix misses every node. */
	#pointerRay(e: TClientPoint): TRay | null {
		const T = this.deps.three();
		const { canvas, camera } = this.deps.world;
		if (!T || !canvas || !camera) return null;
		camera.updateMatrixWorld?.(true);
		const n = clientToNdc(e, canvas.getBoundingClientRect());
		const ray = new T.Raycaster();
		ray.setFromCamera(new T.Vector2(n.x, n.y), camera);
		return ray;
	}

	/** Where the pointer ray crosses the plane, in graph coordinates, or null when the ray misses it at a grazing angle. */
	#pointerPlaneHit(e: MouseEvent, plane: TPlane): Vec3 | null {
		const T = this.deps.three();
		const ray = this.#pointerRay({ x: e.clientX, y: e.clientY });
		return T && ray ? ray.ray.intersectPlane(plane, new T.Vector3()) : null;
	}

	/** Where the pointer is on the plane a flat map is drawn on, `z = 0`, or null when its ray misses the plane. */
	groundAt(e: MouseEvent): Vec3 | null {
		const T = this.deps.three();
		if (!T) return null;
		const ground = new T.Plane();
		ground.setFromNormalAndCoplanarPoint(new T.Vector3(0, 0, 1), new T.Vector3());
		return this.#pointerPlaneHit(e, ground);
	}

	#hoverEdge(edge: FGLink | undefined): void {
		if (edge === this.#hoveredEdge) return;
		this.#hoveredEdge = edge;
		this.deps.edgeHovered(edge);
	}

	/** What the pointer is on, read at the press so a drag or an orbit never waits on a hover: the node whose mark is under it, or else the edge whose line it is on. */
	pickAt(e: MouseEvent): TPicked {
		const at = { x: e.clientX, y: e.clientY };
		const [ray, beside] = [this.#pointerRay(at)?.ray, this.#pointerRay({ ...at, x: at.x + EDGE_REACH_PX })?.ray];
		if (ray === undefined || beside === undefined) return {};
		const node = this.#nodeOn(ray.origin, ray.direction);
		if (node !== undefined) return { node };
		const share = dot(beside.direction, ray.direction);
		const edge = this.#edgeOn({ origin: ray.origin, along: ray.direction, reach: Math.sqrt(Math.max(0, 1 - share * share)) / share });
		return edge === undefined ? {} : { edge };
	}

	/** The node whose mark the ray crosses at the size the mark rests at, so a focused node's pop never widens its grab zone, and an enlarged label is
	 *  picked where it is drawn. The scene draws its marks by their render order, whatever their depth, so the mark on top is the one picked: of one order, the nearest. */
	#nodeOn(origin: Vec3, along: Vec3): FGNode | undefined {
		const matrix = this.deps.world.camera?.matrixWorld;
		if (matrix === undefined) return undefined;
		const planes = [cameraBasis(matrix.elements), LANES].map(({ right, up }) => {
			const normal = cross(right, up);
			return { right, up, normal, closing: dot(normal, along) };
		});
		let top: { node: FGNode; order: number; at: number } | undefined;
		for (const node of this.deps.world.nodeMap.values()) {
			const { __visual: visual } = node;
			const plane = planes[visual?.onLanes ? 1 : 0];
			if (visual === undefined || !isPlaced(node) || plane === undefined || plane.closing === 0) continue;
			const { right, up, normal, closing } = plane;
			const [x, y, z] = [origin.x - node.x, origin.y - node.y, origin.z - node.z];
			const at = -(x * normal.x + y * normal.y + z * normal.z) / closing;
			const order = drawnAt(node);
			if (at <= 0 || (top !== undefined && (order < top.order || (order === top.order && at >= top.at)))) continue;
			const [hx, hy, hz] = [x + along.x * at, y + along.y * at, z + along.z * at];
			if (visual.covers(hx * right.x + hy * right.y + hz * right.z, hx * up.x + hy * up.y + hz * up.z, restingK(node))) top = { node, order, at };
		}
		return top?.node;
	}

	/** The nearest edge whose line the ray is on. */
	#edgeOn(ray: TReachingRay): FGLink | undefined {
		let nearest: { edge: FGLink; at: number } | undefined;
		for (const edge of this.deps.world.currentLinks) {
			const at = edge.__edge?.passedAt(ray);
			if (at !== undefined && (nearest === undefined || at < nearest.at)) nearest = { edge, at };
		}
		return nearest?.edge;
	}

	/** The camera-facing plane through a node, fixed at the press: the surface a drag slides the node along. Null before the
	 *  scene holds THREE and a camera, so a drag doesn't start. */
	#dragPlaneFor(node: FGNode): TPlane | null {
		const T = this.deps.three();
		const dir = T && this.deps.world.camera?.getWorldDirection?.(new T.Vector3());
		if (!T || !dir || !isPlaced(node)) return null;
		const plane = new T.Plane();
		plane.setFromNormalAndCoplanarPoint(dir, new T.Vector3(node.x, node.y, node.z));
		return plane;
	}
}
