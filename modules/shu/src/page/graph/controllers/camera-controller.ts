/// <reference path="../components/three-controls.d.ts" />
/**
 * The camera controller of a graph scene: the reader's orbit controls, the fitting of the frame to the column, following
 * the active node, the framing of a fit or of a node's neighbourhood, and the nudges of a control step or a key. The camera
 * machine owns the arithmetic of every move; this controller starts each move, on what the page and the reader do (SH21,
 * CA3D5).
 */
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { pageClock } from "../../root.js";
import { SHU_ATTR } from "../../../domains/elements.js";
import { FRAME, type FrameMove, type ReframeMode } from "../domains/views.js";
import { isPlaced, type FGLink, type FGNode, type TCameraPose, type XYZ } from "../domains/graph-types.js";
import { PolymorphicCamera, clearStripOffset, coveredTogether, type GanttExtent, type TRect, type TScreenAxes } from "../machines/camera.js";
import type { TClientPoint, TDrawnAt } from "../derivations/project.js";
import type { TFramingCause, TWakeCause } from "../../../domains/graph-blips.js";
import { chipTextHeight } from "../derivations/layout-forces.js";
import { READABLE_LABEL_PX } from "../derivations/readable-labels.js";
import type { TSceneCamera } from "../ports.js";
import type { RenderContext } from "../components/render-context.js";

/** How long the camera holds still before a reader's pan or zoom counts as finished: longer than the damping's last visible easing. */
const CAMERA_REST_MS = 150;
/** How long a column's resize settles before the frame takes its size: a column opening animates over many frames. */
const FIT_FRAME_MS = 100;
// three.js MOUSE enum values for OrbitControls.mouseButtons (ROTATE=0, DOLLY=1, PAN=2).
const ORBIT_ROTATE = 0;
const ORBIT_DOLLY = 1;
const ORBIT_PAN = 2;

const within = (at: TClientPoint, r: TRect): boolean => at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;

/** The a-scene slice the controls attach to: its camera, its renderer's canvas, and the camera and rig entities. */
type TControlsScene = HTMLElement & { camera?: TSceneCamera; renderer?: { domElement: HTMLCanvasElement } };
/** An A-Frame entity, which sets one property of a component it carries. */
type TAframeEntity = HTMLElement & { setAttribute(component: string, prop: string, value: unknown): void };

type TCameraControllerDeps = {
	world: RenderContext<FGNode, FGLink>;
	/** What fit means for the active view, and where it aims. */
	fitMove: () => FrameMove;
	reframeMode: () => ReframeMode;
	laneExtent: () => GanttExtent | null;
	/** The corners of what a placed node draws, on a screen with the given axes. */
	drawnCorners: (n: FGNode & XYZ, axes: TScreenAxes) => readonly XYZ[];
	/** Whether a fit of the active view takes in the node. */
	frames: (id: string) => boolean;
	/** The corners of what the active view draws apart from its nodes, such as a map or an arc, which a fit frames with them. */
	backdropCorners: () => readonly XYZ[];
	/** Whether the layout rests and every chip's text is measured, so a framing now frames the marks where they stop, at the size they are drawn. */
	layoutRests: () => boolean;
	/** The selected node where the graph shows it, else null. */
	activeId: () => string | null;
	follows: () => boolean;
	reducedMotion: () => boolean;
	/** Returns what states where a node is drawn as the camera stands now, or null before the scene can project it. */
	projection: () => (id: string) => TDrawnAt | null;
	/** The scene's reading guide, which covers the canvas while it shows. */
	guide: () => HTMLElement | null;
	/** Draws the scene now, as its drawing buffer takes a size. */
	draw: () => void;
	markDirty: (cause: TWakeCause, grace?: number) => void;
	/** The camera rested after it moved, or the canvas or what covers it changed, so what the picture shows changed. */
	rested: () => void;
	/** The camera moved without a reader's gesture. */
	framed: (cause: TFramingCause, readerControlled: boolean) => void;
	/** Called when the WebXR session starts (`true`) or ends (`false`) so overlays can resize WebGL labels. */
	vrChanged?: (presenting: boolean) => void;
	teardown: (end: () => void) => void;
};

/** Returns where the camera at `position` looking at `target` looks at the plane through `was.target` that faced the camera at
 *  `was.position`: the target on that plane, or `target` where the camera looks along the plane or away from it. */
export function targetOnPlane(was: { position: XYZ; target: XYZ }, position: XYZ, target: XYZ): XYZ {
	const sub = (a: XYZ, b: XYZ): XYZ => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
	const dot = (a: XYZ, b: XYZ): number => a.x * b.x + a.y * b.y + a.z * b.z;
	const [normal, forward] = [sub(was.target, was.position), sub(target, position)];
	const along = dot(forward, normal);
	const share = along > 0 ? dot(sub(was.target, position), normal) / along : 0;
	return share > 0 ? { x: position.x + forward.x * share, y: position.y + forward.y * share, z: position.z + forward.z * share } : target;
}

// C-DECISION: 4, so that what stands three times as far behind the point the camera looks at as the camera stands before it is drawn, which holds a picture that was fitted from the front as a reader orbits it.
/** How far the camera's depths reach, as a share of its distance to the point it looks at. */
const DEPTHS_REACH = 4;

/** The reader's controls of `camera` over `canvas`, the same in every view: a drag pans in the screen's plane, a modified drag
 *  orbits, and a wheel zooms toward the point under the cursor. A zoom toward the orbit's target stalls at that point, so a reader
 *  couldn't zoom into a part of the graph away from the frame's centre; toward the cursor, the target moves with the zoom. The
 *  controls place the target in front of the camera at the distance the zoom scales, which falls short of the plane the camera looked
 *  at where the cursor is off the centre, so a series of zooms stalled short of it; each update places the target back on that plane,
 *  so every zoom scales the camera's distance to what it shows, without a limit. The camera draws what lies between two depths, so an update keeps those
 *  about the point it looks at: with depths of one size, a picture of tens of thousands of records was framed from beyond the farther one and drawn empty. */
export function readerControls(camera: TSceneCamera, canvas: HTMLCanvasElement, reducedMotion: boolean): OrbitControls {
	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = !reducedMotion;
	controls.dampingFactor = 0.12;
	controls.screenSpacePanning = true;
	controls.zoomToCursor = true;
	// Ctrl/meta/shift-to-orbit is OrbitControls' own behaviour: with LEFT mapped to PAN, a modified press rotates.
	controls.mouseButtons = { LEFT: ORBIT_PAN, MIDDLE: ORBIT_DOLLY, RIGHT: ORBIT_ROTATE };
	const update = controls.update.bind(controls);
	const { near, far } = camera;
	controls.update = () => {
		const { position, target } = { position: controls.object.position, target: controls.target };
		const was = { position: { x: position.x, y: position.y, z: position.z }, target: { x: target.x, y: target.y, z: target.z } };
		const changed = update();
		const on = targetOnPlane(was, position, target);
		target.set(on.x, on.y, on.z);
		// The depths double as the camera leaves, both ends alike, since the share of one end in the other is what tells two depths apart.
		const doubled = 2 ** Math.max(0, Math.ceil(Math.log2((DEPTHS_REACH * Math.hypot(position.x - on.x, position.y - on.y, position.z - on.z)) / far)));
		if (camera.far !== far * doubled) {
			[camera.near, camera.far] = [near * doubled, far * doubled];
			camera.updateProjectionMatrix();
		}
		return changed;
	};
	return controls;
}

export class CameraController {
	/** The arithmetic of every framing, viewport and navigation move. */
	readonly camera: PolymorphicCamera;
	#controls: OrbitControls | undefined;
	/** The node following last aimed at, so a subject that arrives after it was chosen is centred once. */
	#aimedAt: string | null = null;
	#fitFrameTimer: (() => void) | undefined;
	/** The wait for the camera to rest after a reader's pan or zoom, after which following checks the node is in view. */
	#restTimer: (() => void) | undefined;
	/** The followed node that the reader moved out of the picture, which stays there until it is chosen again or comes back into the picture. */
	#leftOutside: string | null = null;
	/** Whether the reader is moving the camera: from a gesture's start until the camera rests after it. */
	#readerMoves = false;
	/** The view the reader had before the camera showed them a node they point at elsewhere, which returns as they point away. */
	#pointedFrom: TCameraPose | undefined;
	/** The node a reader points at elsewhere, which the camera shows again where the layout moves it. */
	#pointed: string | null = null;

	constructor(private readonly deps: TCameraControllerDeps) {
		const { world } = deps;
		this.camera = new PolymorphicCamera({
			camera: () => world.camera,
			controls: () => this.#controls,
			container: () => world.container,
			renderer: () => world.renderer,
			canvas: () => world.canvas,
			drawnPoints: (axes) => [
				...[...world.nodeMap.values()]
					.filter(isPlaced)
					.filter(({ id }) => deps.frames(id))
					.flatMap((n) => deps.drawnCorners(n, axes)),
				...deps.backdropCorners(),
			],
			hasNodes: () => world.nodeMap.size > 0,
			reframeMode: deps.reframeMode,
			laneExtent: deps.laneExtent,
			draw: deps.draw,
			devicePixelRatio: () => window.devicePixelRatio,
			framed: deps.framed,
		});
	}

	/** The scene is leaving the page: cancel the waits for a column's resize and for the camera to rest. */
	end(): void {
		this.#fitFrameTimer?.();
		this.#restTimer?.();
	}

	get controls(): OrbitControls | undefined {
		return this.#controls;
	}

	update(): void {
		const controls = this.#controls;
		if (controls === undefined) throw new Error("CameraController: attach the scene's controls before updating them");
		controls.enableDamping = !this.deps.reducedMotion();
		controls.update();
	}

	/** Whether the camera moved and hasn't rested, or the column resized and the frame hasn't taken its size, so following
	 *  hasn't checked the node is still in view. */
	get pending(): boolean {
		return this.#restTimer !== undefined || this.#fitFrameTimer !== undefined;
	}

	/**
	 * Desktop navigation: drag pans, Ctrl+drag spins, wheel zooms. A-Frame's look, wasd and movement controls are removed and
	 * the camera rig is flattened to the origin, so OrbitControls moves the camera in world space; WebXR drives the camera
	 * inside a VR session.
	 */
	attach(scene: TControlsScene): OrbitControls {
		const { camera, renderer } = scene;
		const cameraEl = scene.querySelector("[camera]");
		const rigEl = scene.querySelector<TAframeEntity>("[movement-controls]");
		if (!cameraEl || !camera?.position || !renderer?.domElement) throw new Error("CameraController: the scene lacks the camera or the renderer the controls attach to");
		cameraEl.removeAttribute("look-controls");
		cameraEl.removeAttribute("wasd-controls");
		// Disable rather than remove: movement-controls' own loaded/tick handlers still run and crash on a removed component.
		rigEl?.setAttribute("movement-controls", "enabled", false);
		rigEl?.setAttribute("position", "0 0 0");
		camera.position.set(0, 0, 300);
		const controls = readerControls(camera, renderer.domElement, this.deps.reducedMotion());
		this.#controls = controls;
		// Camera motion wakes the on-demand loop: `change` fires each frame the camera still moves, so the scene draws through
		// the damping, then idles. Following checks the node is in view once the camera rests, never during a gesture.
		let gesturing = false;
		controls.addEventListener("start", () => {
			[gesturing, this.#readerMoves] = [true, true];
			[this.#pointedFrom, this.#pointed] = [undefined, null]; // the view is the reader's from here, so none returns
			this.camera.takeControl();
			this.deps.markDirty("camera");
		});
		controls.addEventListener("end", () => {
			gesturing = false;
			if (this.#restTimer === undefined) this.#cameraRested();
		});
		controls.addEventListener("change", () => {
			this.deps.markDirty("camera", 4);
			this.#restTimer?.();
			this.#restTimer = pageClock().after(CAMERA_REST_MS, () => {
				this.#restTimer = undefined;
				if (!gesturing) this.#cameraRested();
				this.deps.rested();
			});
		});
		const enterVr = () => {
			controls.enabled = false;
			this.deps.vrChanged?.(true);
		};
		const exitVr = () => {
			controls.enabled = true;
			this.deps.vrChanged?.(false);
		};
		scene.addEventListener("enter-vr", enterVr);
		scene.addEventListener("exit-vr", exitVr);
		this.deps.teardown(() => {
			scene.removeEventListener("enter-vr", enterVr);
			scene.removeEventListener("exit-vr", exitVr);
			controls.dispose();
		});
		return controls;
	}

	/** The column's size changed: once its animation settles, keep the load-time fit where the reader
	 *  hasn't taken the camera, and keep the followed node in view, since a resize moves where the reader can see. A view that holds
	 *  the picture it was expanded from isn't framed. */
	fitFrame(): void {
		this.#fitFrameTimer?.();
		this.#fitFrameTimer = pageClock().after(FIT_FRAME_MS, () => {
			this.#fitFrameTimer = undefined;
			if (!this.camera.holdsPicture) {
				if (this.deps.layoutRests()) this.keepFitted(false);
				this.keepFollowedInView();
			}
			this.deps.rested();
		});
	}

	/** Expands the scene in place, as `grow` gives its container more of the page: what it draws keeps its place on the page. */
	expandInPlace(grow: () => void): void {
		this.camera.expandInPlace(grow);
		this.deps.markDirty("resize");
	}

	/** Returns the scene to the container `shrink` gives it back, as it was drawn there. */
	collapseInPlace(shrink: () => void): void {
		this.camera.collapseInPlace(shrink, this.deps.fitMove());
		this.deps.markDirty("resize");
	}

	/** Keep the load-time fit, apart from while the graph follows a node, which frames that node instead. */
	keepFitted(tweenActive: boolean): void {
		if (!this.deps.follows()) this.camera.keepFitted(tweenActive);
	}

	/** The camera rested. Where the reader moved the followed node out of the picture, the move stands, and the node is marked at the picture's edge. */
	#cameraRested(): void {
		const [moved, id] = [this.#readerMoves, this.deps.activeId()];
		this.#readerMoves = false;
		if (moved && id !== null && this.#aimedAt === id && !this.shows(id)) this.#leftOutside = id;
		this.keepFollowedInView();
	}

	/**
	 * Hold the followed node where a reader can see it: inside the canvas and clear of whatever covers it, at the zoom the
	 * reader set. A node already in view stays where it is, so a pan that keeps it on screen stands; a subject chosen
	 * before the graph held it is centred once it arrives. The camera doesn't move while the reader moves it, nor to a node that
	 * the reader moved out of the picture.
	 */
	keepFollowedInView(): void {
		const id = this.deps.activeId();
		if (this.#readerMoves || this.#pointed !== null || !this.deps.follows() || id === null) return;
		const shown = this.shows(id);
		if (shown) this.#leftOutside = null;
		if (this.#aimedAt !== id || (!shown && this.#leftOutside !== id)) this.follow(id);
	}

	/** Centre a node, holding the reader's zoom level, in the clear part of the canvas. A node the layout hasn't placed is
	 *  followed once it is. */
	follow(nodeId: string): void {
		const n = this.deps.world.nodeMap.get(nodeId);
		if (this.#pointedFrom !== undefined || n === undefined || !isPlaced(n)) return; // a node chosen while the reader points at one is followed as they point away
		[this.#aimedAt, this.#leftOutside] = [nodeId, null];
		this.#centre(n);
	}

	/** Shows the node a reader points at outside the graph, while the graph follows: in the clear part of the canvas, near enough to read its label. A node that reads where it is stays there. Null, as
	 *  they point away, returns the view they had, where they didn't move it themselves, and follows the active node from it. */
	point(nodeId: string | null): void {
		const n = nodeId === null || !this.deps.follows() ? undefined : this.deps.world.nodeMap.get(nodeId);
		const wasPointed = this.#pointed !== null;
		this.#pointed = n?.id ?? null;
		if (n === undefined) {
			const from = this.#pointedFrom;
			this.#pointedFrom = undefined;
			if (from !== undefined) this.camera.restorePose(from, "follow");
			if (wasPointed && this.deps.layoutRests()) this.keepFollowedInView();
			return;
		}
		if (!isPlaced(n) || !this.deps.layoutRests()) return; // the node is shown where the layout brings it, once it rests
		const readAt = chipTextHeight(n) / READABLE_LABEL_PX;
		const drawnAt = this.camera.worldPerPxAt(n);
		if (this.shows(n.id) && drawnAt !== null && drawnAt <= readAt) return;
		this.#pointedFrom ??= this.camera.capturePose() ?? undefined;
		this.#centre(n, readAt);
	}

	/** Centres a node in the clear part of the canvas, at the reader's zoom, or nearer where that draws more of the world in a pixel than `mostPerPx`. */
	#centre(n: FGNode & XYZ, mostPerPx?: number): void {
		const canvas = this.deps.world.canvas?.getBoundingClientRect();
		const covered = canvas === undefined ? null : this.#coveredRect(canvas);
		this.camera.centerOn(n, canvas === undefined || covered === null ? undefined : (clearStripOffset(canvas, covered) ?? undefined), mostPerPx);
	}

	/** An overlay opened or closed, which changes the clear part of the canvas: aim the followed node there again. */
	coverChanged(): void {
		const id = this.deps.activeId();
		if (this.deps.follows() && id !== null && this.#leftOutside !== id) this.follow(id);
		this.deps.rested();
	}

	/** The layout came to rest, or a chip's measured text arrived: apply a queued framing once both have, and keep the followed node in
	 *  view, since the layout may have moved it or brought it into the graph. */
	settled(): void {
		if (this.deps.layoutRests()) this.camera.applyPendingFrame();
		if (this.#pointed !== null) this.point(this.#pointed);
		this.keepFollowedInView();
	}

	/** Frame exactly the named nodes, plus the `extra` points a caller holds (a search's own node, which stands clear of the marks
	 *  it links), keeping the aim: what a search frames when it frames the nodes it found. */
	frameSubjects(ids: readonly string[], extra: readonly XYZ[] = []): void {
		const wanted = new Set(ids);
		const found = [...this.deps.world.nodeMap.values()].filter(isPlaced).filter(({ id }) => wanted.has(id));
		this.camera.frameSubjects((axes) => [...found.flatMap((n) => this.deps.drawnCorners(n, axes)), ...extra]);
	}

	/** The camera's pose now, so a framing can be undone when the search clears. */
	capturePose(): TCameraPose | null {
		return this.camera.capturePose();
	}

	/** Put the camera back where capturePose held it. */
	restorePose(pose: TCameraPose): void {
		this.camera.restorePose(pose, "search");
	}

	/** Aim the camera under `mode` so `worldPt` projects to exact client pixel `targetPx` (used for hold-to-morph). */
	holdPointAtPixel(worldPt: XYZ, targetPx: { readonly x: number; readonly y: number }, mode: ReframeMode): boolean {
		return this.camera.frameHoldingPointAtPixel(worldPt, targetPx, mode);
	}

	/** Fit the whole graph as the active view defines fit. While the layout moves the fit waits for the settle, since
	 *  framing now would frame where the nodes are, not where they stop. */
	fit(): void {
		const move = this.deps.fitMove();
		if (this.deps.layoutRests()) this.camera.reframe(move, "fit");
		else this.camera.queueFrame(move);
	}

	/** Rotate to a head-on aim: `xy` faces the layout plane, `z` faces the depth axis, so time reads left to right. */
	rotateTo(aim: "xy" | "z"): void {
		this.camera.takeControl(); // the aim is the reader's, so a layout that comes to rest later doesn't fit the graph from the front again
		this.camera.reframe(aim === "xy" ? FRAME.front : FRAME.side, "rotate");
	}

	/** Whether the picture shows a node now (`picture`). */
	shows(id: string): boolean {
		return this.picture()(id);
	}

	/** Returns what states whether the picture shows a node: it draws in front of the camera, inside the canvas and outside each thing that covers it, as
	 *  the page is laid out now. A node the scene can't project yet counts as shown, so the camera doesn't move. */
	picture(): (id: string) => boolean {
		const [canvas, covers, project] = [this.deps.world.canvas?.getBoundingClientRect(), this.covers(), this.deps.projection()];
		return (id) => {
			const at = project(id);
			return !at || !canvas || (at.inFront && within(at, canvas) && !covers.some((cover) => within(at, cover)));
		};
	}

	/** Returns the pixel the canvas draws a node at, also where something covers it, or null where the node is outside the canvas or isn't placed. The camera takes the canvas's size and place first,
	 *  since a control that appears beside the canvas moves it before the next frame does. */
	pixelOf(id: string): TClientPoint | null {
		this.camera.syncViewport();
		const [at, canvas] = [this.deps.projection()(id), this.deps.world.canvas?.getBoundingClientRect()];
		return at !== null && canvas !== undefined && at.inFront && within(at, canvas) ? at : null;
	}

	/** What covers the canvas: the reading guide while it shows, and every overlay on the page that declares it covers the views. */
	covers(): TRect[] {
		const guide = this.deps.guide();
		const showing = guide && (guide.hasAttribute("data-shown") || guide.matches(":focus-within")) ? [guide] : [];
		return [...showing, ...document.querySelectorAll<HTMLElement>(`[${SHU_ATTR.DATA_COVERS_VIEWS}]`)].map((el) => el.getBoundingClientRect());
	}

	/** The part of the canvas the things that cover it take, boxed together, which a framing aims beside. */
	#coveredRect(canvas: DOMRect): ReturnType<typeof coveredTogether> {
		return coveredTogether(canvas, this.covers());
	}
}
