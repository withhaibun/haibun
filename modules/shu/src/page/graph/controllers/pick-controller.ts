/**
 * The pick controller of a graph scene: which node or edge a press, a click, a hover or a projection names, and a node's drag. A pick casts
 * a ray from the pointer through the camera, and reads where it crosses each node's mark, from the place and the size the graph holds for the node rather than from
 * what was drawn last, so it is right between two frames; a projection runs the
 * same camera the other way, so a pick lands on the node a projection names. The drag machine holds a drag's states and
 * pins; this controller owns the pointer's events and the ray geometry it hands that machine (SH21, CA3D5).
 */
import { NodeDrag, type NodeDragDeps } from "../machines/node-drag.js";
import { DRAG_THRESHOLD_PX } from "../../../domains/elements.js";
import { drawnOver, rankOf, type TDrawnRank } from "../derivations/draw-order.js";
import type { TReachingRay } from "../derivations/edge-curve.js";
import { cameraBasis, clientToNdc, ndcToClient, type TClientPoint, type TDrawnAt } from "../derivations/project.js";
import { drawnK, isPlaced, type FGLink, type FGNode, type TLitMark } from "../domains/graph-types.js";
import type { TWakeCause } from "../../../domains/graph-blips.js";
import type { RenderContext } from "../components/render-context.js";

type Vec3 = { x: number; y: number; z: number };
type TPlane = { setFromNormalAndCoplanarPoint(normal: Vec3, point: Vec3): unknown };
type TAlong = { origin: Vec3; direction: Vec3 };
type TRay = { setFromCamera(coords: { x: number; y: number }, camera: unknown): void; ray: TAlong & { intersectPlane(plane: TPlane, target: Vec3): Vec3 | null } };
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
/** The plane of the lanes, whose right is later time (z) and whose up is y. */
const LANES = { right: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } } as const;
/** How far from an edge's line, in client pixels, a pointer still picks it, since a line is often thinner than a pixel. */
const EDGE_REACH_PX = 3;
// C-DECISION: about half a degree, which a hand holds a laser to.
/** How far from an edge's line a laser still picks it, as a share of the distance to it. */
const LASER_REACH = 0.01;
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Whether a mark or an edge may be picked: a dark one, as one the reader put away is until the next repaint, isn't seen. */
const isLit = ({ opacity }: TLitMark): boolean => opacity > 0;

/** What the pointer is on: a node, or an edge where it is on no node. */
export type TPicked = { node?: FGNode; edge?: FGLink };

type TPickControllerDeps = {
	world: RenderContext<FGNode, FGLink>;
	three: () => TPickThree | undefined;
	/** The drag's hooks into the scene: the engine, the gantt reschedule, and the pins a drop leaves. */
	drag: Omit<NodeDragDeps, "pick" | "makePlane" | "planeHit" | "nodes" | "setControlsEnabled">;
	/** Whether a layout tween moves the nodes, so what the pointer is on changes without it, and a hover isn't stated. A press still takes the node under it. */
	tweening: () => boolean;
	/** A click that didn't move past the drag threshold: on the node or the edge the press picked, or on empty space. */
	clicked: (picked: TPicked, e: MouseEvent) => void;
	/** The pointer moved, and is on what a press there would pick; on nothing, without its event, during a drag. */
	hovered: (picked: TPicked, e?: PointerEvent) => void;
	/** The pointer left the canvas, so a hover it caused ends. */
	left: () => void;
	/** Runs `read` at the next frame, unless what it returns is called first. */
	nextFrame: (read: () => void) => () => void;
	/** How far along the ray the ground of a globe is drawn over what lies behind it, undefined where the ray meets none. */
	groundAlong: (origin: Vec3, along: Vec3) => number | undefined;
	markDirty: (cause: TWakeCause) => void;
	teardown: (end: () => void) => void;
};

export class PickController {
	readonly drag: NodeDrag;
	/** The pointer's last move, which the next frame reads: a pick of a large graph takes longer than the time between two moves. */
	#moved: { e: PointerEvent; callOff: () => void } | undefined;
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
			const picked = this.pickAt(e);
			pressed = { x: e.clientX, y: e.clientY, picked };
			if (this.#stopMove() !== undefined) this.#hover(e, picked);
		};
		const onClick = (e: MouseEvent) => {
			const press = pressed;
			pressed = null;
			if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_THRESHOLD_PX) return;
			this.deps.clicked(press.picked, e);
		};
		// Ctrl/meta is the camera's modifier: a modified press orbits, even over a chip, so a dense graph leaves a pixel from
		// which the camera rotates. A press during a drag is ignored.
		const onDown = (e: PointerEvent) => {
			if (e.button !== 0 || this.drag.dragging || e.ctrlKey || e.metaKey) return;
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
			if (this.#moved === undefined) this.#moved = { e, callOff: this.deps.nextFrame(() => this.#readMove()) };
			else this.#moved.e = e;
			this.drag.move(e);
		};
		const onUp = () => this.drag.up();
		const onEnter = () => this.deps.markDirty("pointer");
		const onLeave = () => {
			this.#stopMove();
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
			this.#stopMove();
			for (const [type, listener, capture] of listeners) canvas.removeEventListener(type, listener as EventListener, capture);
		});
	}

	/** The pixel a node is drawn at, through the camera with its matrix current, as the pick's ray is, and whether it is in front of the camera. Null before the scene
	 *  holds a camera and a canvas, or for an id the graph lacks. */
	project(id: string): TDrawnAt | null {
		return this.projection()(id);
	}

	/** Returns `project` for the camera as it stands now, which reads the camera and the page once for however many nodes it is asked. */
	projection(): (id: string) => TDrawnAt | null {
		const T = this.deps.three();
		const { camera, canvas, nodeMap } = this.deps.world;
		if (!T || !camera || !canvas) return () => null;
		camera.updateMatrixWorld?.(true);
		const rect = canvas.getBoundingClientRect();
		return (id) => {
			const n = nodeMap.get(id);
			if (n === undefined || !isPlaced(n)) return null;
			const ndc = new T.Vector3(n.x, n.y, n.z).project(camera);
			return { ...ndcToClient(ndc, rect), inFront: Math.abs(ndc.z) < 1 };
		};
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

	/** Calls off the reading of the pointer's last move, and returns the move, undefined where none waits. */
	#stopMove(): PointerEvent | undefined {
		const moved = this.#moved;
		moved?.callOff();
		this.#moved = undefined;
		return moved?.e;
	}

	#readMove(): void {
		const e = this.#stopMove();
		if (e !== undefined) this.#hover(e);
	}

	/** States what the pointer is on. It is stated again where that is the same, since a mark at the picture's edge is drawn over the nodes and may come or go under a pointer at rest on a node. */
	#hover(e: PointerEvent, picked?: TPicked): void {
		if (this.drag.dragging || this.deps.tweening()) this.deps.hovered({});
		else this.deps.hovered(picked ?? this.pickAt(e), e);
	}

	/** What the pointer is on, read at the press so a drag or an orbit never waits on a hover: the node whose mark is under it, or else the edge whose line it is on. */
	pickAt(e: MouseEvent): TPicked {
		const at = { x: e.clientX, y: e.clientY };
		const [ray, beside] = [this.#pointerRay(at)?.ray, this.#pointerRay({ ...at, x: at.x + EDGE_REACH_PX })?.ray];
		if (ray === undefined || beside === undefined) return {};
		const share = dot(beside.direction, ray.direction);
		return this.pickAlong(ray, Math.sqrt(Math.max(0, 1 - share * share)) / share);
	}

	/** What the ray is on, a mouse's or a laser's. An edge is picked as far beside its line as `reach` states, a share of the distance to it. */
	pickAlong({ origin, direction }: TAlong, reach = LASER_REACH): TPicked {
		const node = this.#nodeOn(origin, direction);
		if (node !== undefined) return { node };
		const edge = this.#edgeOn({ origin, along: direction, reach });
		return edge === undefined ? {} : { edge };
	}

	/** The node whose mark the ray crosses at the size the mark rests at, so a focused node's pop never widens its grab zone, and an enlarged label is
	 *  picked where it is drawn. Of marks that lie over each other, it is the one drawn on top. */
	#nodeOn(origin: Vec3, along: Vec3): FGNode | undefined {
		const matrix = this.deps.world.camera?.matrixWorld;
		if (matrix === undefined) return undefined;
		const facing = cameraBasis(matrix.elements);
		const forward = { x: -facing.back.x, y: -facing.back.y, z: -facing.back.z };
		const planes = [facing, LANES].map(({ right, up }) => {
			const normal = cross(right, up);
			return { right, up, normal, closing: dot(normal, along) };
		});
		let top: { node: FGNode; rank: TDrawnRank } | undefined;
		for (const node of this.deps.world.nodeMap.values()) {
			const { __visual: visual } = node;
			const plane = planes[visual?.onLanes ? 1 : 0];
			if (visual === undefined || !isLit(visual) || !isPlaced(node) || plane === undefined || plane.closing === 0) continue;
			const { right, up, normal, closing } = plane;
			const [x, y, z] = [origin.x - node.x, origin.y - node.y, origin.z - node.z];
			const at = -(x * normal.x + y * normal.y + z * normal.z) / closing;
			const rank = rankOf(visual, node, forward);
			if (at <= 0 || (top !== undefined && !drawnOver(rank, top.rank))) continue;
			const [hx, hy, hz] = [x + along.x * at, y + along.y * at, z + along.z * at];
			if (visual.covers(hx * right.x + hy * right.y + hz * right.z, hx * up.x + hy * up.y + hz * up.z, restingK(node))) top = { node, rank };
		}
		return top?.node;
	}

	/** The nearest edge of those drawn whose line the ray is on, unless a globe is drawn over it there. A mark is drawn over a globe, so it is picked wherever it lies. */
	#edgeOn(ray: TReachingRay): FGLink | undefined {
		let nearest: { edge: FGLink; at: number } | undefined;
		const ground = this.deps.groundAlong(ray.origin, ray.along) ?? Infinity;
		for (const edge of this.deps.world.drawnLinks) {
			const { __edge: line } = edge;
			const at = line !== undefined && isLit(line) ? line.passedAt(ray) : undefined;
			if (at !== undefined && at < (nearest?.at ?? ground)) nearest = { edge, at };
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
