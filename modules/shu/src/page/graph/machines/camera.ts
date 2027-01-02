/// <reference path="../components/three-controls.d.ts" />
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { FRAME, type FrameMove, type ReframeMode } from "../domains/views.js";
import type { TMatrix4Elements, TPictureView } from "../ports.js";
import { extentCorners, type TCameraPose, type XYZ } from "../domains/graph-types.js";
import type { TFramingCause } from "../../../domains/graph-blips.js";

/** Sole owner of camera CONTROL for the polymorphic view: every framing, viewport, and navigation move that mutates the
 * three.js camera + OrbitControls is here, so the zoom has one owner. The component keeps the leaf
 * refs (camera/controls/canvas/renderer/container, set late at scene-load and read by the drag and the compass)
 * and hands them in as accessors read at call time; this controller only READS them and is the only thing that moves
 * the camera. It also owns the load-time auto-fit state (the growth-gated frame that ends the moment the user takes
 * the camera) and the queued view-type re-aim. The decomposition's first subsystem (see lovely-finding-babbage). */

type Vec3 = { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
type Bbox = { x: [number, number]; y: [number, number]; z: [number, number] };

type FgCamera = {
	aspect: number;
	fov: number;
	position?: { x: number; y: number; z: number };
	up: Vec3; // the view's up vector, +y for every view except the sequence, which stands time (z) up
	updateProjectionMatrix(): void;
	updateMatrixWorld?(force?: boolean): void;
	matrixWorld?: { elements: TMatrix4Elements };
	projectionMatrix: { elements: TMatrix4Elements };
	/** The part of a larger picture the camera draws, null or disabled where it draws the whole of its own. */
	view: TPictureView | null;
	setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
	clearViewOffset(): void;
};

/** The picture a camera draws on its canvas: where the canvas stands on the page, in CSS pixels, the camera's aspect ratio, and the height the zoom is measured by. */
export type TPicture = { x: number; y: number; width: number; height: number; aspect: number; zoomHeight: number };
type FgRenderer = { setSize(w: number, h: number, updateStyle: boolean): void; getPixelRatio(): number; setPixelRatio(ratio: number): void; xr?: { isPresenting?: boolean } };
/** The placed-gantt extent the camera frames, computed by the active gantt view from its bars, kept out of here so
 *  the controller never reads the scene's mode. */
const RAD_PER_DEG = Math.PI / 180;

/** The extent a lane view frames. A `window` frames part of the lanes, which a reader pans along, so the nodes outside it don't widen it. */
export type GanttExtent = { cy: number; cz: number; halfH: number; halfW: number; window?: true };

/** The screen's right and up directions in the world, for a camera that aims one way. */
export type TScreenAxes = { right: XYZ; up: XYZ };
/** Returns the points a framing holds inside the view, as they stand on a screen with these axes: a chip faces the camera, so what it
 *  draws about its node's point depends on them. */
export type TFramedPoints = (axes: TScreenAxes) => readonly XYZ[];

/** Live refs + queries the component exposes; every getter is read at CALL time so a ref set late (scene-load) or a
 *  collection mutated each repaint (nodeMap) is always current, never copied. */
export type CameraDeps = {
	camera: () => FgCamera | undefined;
	controls: () => OrbitControls | undefined;
	container: () => HTMLElement | undefined;
	renderer: () => FgRenderer | undefined;
	canvas: () => HTMLCanvasElement | undefined;
	/** The corners of what each node that a fit takes in draws, and of what stands behind the nodes. */
	drawnPoints: TFramedPoints;
	hasNodes: () => boolean;
	reframeMode: () => ReframeMode; // the active mode's camera aim, gantt looks down +x (time flat), front the default
	/** The extent of the active lane view's plane, which its interval model states; null off a lane view or with nothing placed. */
	laneExtent: () => GanttExtent | null;
	/** Draws the scene now: a drawing buffer that takes a size is cleared, so the page would show an empty canvas until the next frame. */
	draw: () => void;
	/** The device's pixels per CSS pixel, which a browser zoom and a move to another screen change. */
	devicePixelRatio: () => number;
	/** The camera moved without a reader's gesture, for `cause`; `readerControlled` states whether a reader had taken the camera. */
	framed: (cause: TFramingCause, readerControlled: boolean) => void;
};

/** A fit places the drawn corner with the widest projection at 1/FIT_MARGIN of the way from the canvas centre to its edge. */
const FIT_MARGIN = 1.1;
/** The world distance a fit keeps between the lens and the nearest drawn corner. */
const LENS_CLEARANCE = 20;

/** The sides of the part of a picture a camera draws. */
const PICTURE_SIDES = ["fullWidth", "fullHeight", "offsetX", "offsetY", "width", "height"] as const;

/** Every camera write passes this check: a single non-finite coordinate bricks EVERY later move (each computes from the
 *  previous position), showing up as a camera that cannot zoom or pan and never recovers. Throwing names the culprit
 *  (a NaN node position, a zero-height container) at the write instead of leaving a silently stuck camera. */
function finite(move: string, values: Record<string, number>): void {
	for (const [name, value] of Object.entries(values)) {
		if (!Number.isFinite(value))
			throw new Error(`camera ${move}: ${name} is ${value}, not a finite number. The move was stopped because it would leave the camera unable to zoom or pan.`);
	}
}

const cross = (a: XYZ, b: XYZ): XYZ => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: XYZ, b: XYZ): number => a.x * b.x + a.y * b.y + a.z * b.z;

/** The axis-aligned bounds of `points`, or null for an empty set. */
function boundsOf(points: readonly XYZ[]): Bbox | null {
	const [first, ...rest] = points;
	if (!first) return null;
	const b: Bbox = { x: [first.x, first.x], y: [first.y, first.y], z: [first.z, first.z] };
	for (const p of rest) {
		b.x = [Math.min(b.x[0], p.x), Math.max(b.x[1], p.x)];
		b.y = [Math.min(b.y[0], p.y), Math.max(b.y[1], p.y)];
		b.z = [Math.min(b.z[0], p.z), Math.max(b.z[1], p.z)];
	}
	return b;
}

export type TRect = { left: number; top: number; right: number; bottom: number };

/** What several overlays cover together: the box around the ones that reach the canvas at all, so a framing aims clear
 *  of all of them at once rather than out from under one and under the next. Null when the overlays don't reach it. */
export function coveredTogether(canvas: TRect, overlays: readonly TRect[]): TRect | null {
	const over = overlays.filter((o) => o.right > canvas.left && o.left < canvas.right && o.bottom > canvas.top && o.top < canvas.bottom);
	if (over.length === 0) return null;
	return {
		left: Math.min(...over.map((o) => o.left)),
		top: Math.min(...over.map((o) => o.top)),
		right: Math.max(...over.map((o) => o.right)),
		bottom: Math.max(...over.map((o) => o.bottom)),
	};
}

/**
 * Where a framing should aim when an overlay covers part of the canvas: the centre of the widest clear strip on any
 * side of the overlay, as a right/up pixel offset from the canvas centre. Null when the overlay doesn't cover the canvas (centre
 * is fine) or when the overlay doesn't leave a strip to aim at (a better place doesn't exist). Screen y grows downward, so a strip
 * below the canvas centre is a negative dyPx. Every side counts: a guide down one side leaves the strip beside it, and
 * a bar across the bottom leaves the strip above it, which is the only place its reader can be shown anything.
 */
export function clearStripOffset(canvas: TRect, overlay: TRect): { dxPx: number; dyPx: number } | null {
	// The overlay's edges clamped to the canvas: the strips are measured from where it ends on screen.
	const overlayLeft = Math.max(overlay.left, canvas.left);
	const overlayTop = Math.max(overlay.top, canvas.top);
	const overlayRight = Math.min(overlay.right, canvas.right);
	const overlayBottom = Math.min(overlay.bottom, canvas.bottom);
	if (overlayRight - overlayLeft <= 0 || overlayBottom - overlayTop <= 0) return null;
	const cx = (canvas.left + canvas.right) / 2;
	const cy = (canvas.top + canvas.bottom) / 2;
	const inX = overlay.left < cx && overlay.right > cx;
	const inY = overlay.top < cy && overlay.bottom > cy;
	if (!(inX && inY)) return null; // the overlay leaves the centre clear: an aimed node lands beside it already
	// The widest strip wins, read in this order so a tie keeps the framing a reader is used to: beside it before under
	// it, and either before the strips behind it.
	const strips = [
		{ size: canvas.right - overlayRight, offset: { dxPx: (overlayRight + canvas.right) / 2 - cx, dyPx: 0 } },
		{ size: canvas.bottom - overlayBottom, offset: { dxPx: 0, dyPx: cy - (overlayBottom + canvas.bottom) / 2 } },
		{ size: overlayLeft - canvas.left, offset: { dxPx: (canvas.left + overlayLeft) / 2 - cx, dyPx: 0 } },
		{ size: overlayTop - canvas.top, offset: { dxPx: 0, dyPx: cy - (canvas.top + overlayTop) / 2 } },
	];
	const widest = strips.reduce((best, strip) => (strip.size > best.size ? strip : best));
	return widest.size > 0 ? widest.offset : null;
}

/** The aim that preserves the camera's current direction and up axis. */
const KEEP_AIM = "keep";
/** A point of the plane x = 0, which a lane view places its marks on. */
const LANE_PLANE: XYZ = { x: 0, y: 0, z: 0 };
/** An explicit camera aim: the target→camera direction and the up axis the fit establishes; KEEP_AIM preserves both. */
type TAimed = { dir: XYZ; up: XYZ };
type Aim = typeof KEEP_AIM | TAimed;
const FRONT_AIM: TAimed = { dir: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } }; // face the xy layout plane, upright
const LANE_AIM: TAimed = { dir: { x: -1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } }; // gantt: look along +x, z (time) reading left to right and y (the task rows) stacked
const SEQUENCE_AIM: TAimed = { dir: { x: -1, y: 0, z: 0 }, up: { x: 0, y: 0, z: -1 } }; // the same plane, quarter-turned: time reads DOWN and the lifelines stand, as a sequence diagram is read

const aimForMode = (mode: ReframeMode): TAimed => (mode === "gantt" ? LANE_AIM : mode === "sequence" ? SEQUENCE_AIM : FRONT_AIM);

/** Pure camera pose placing `worldPt` at exact screen pixel `targetPx` under the given aim, at `dist` from the camera plane. `projection` is the camera's own, so the
 *  pose holds for the picture the camera draws, whose aspect ratio is of whole pixels, and which an expanded view continues off its axis. */
export function cameraPoseKeepingPointAtPixel(
	worldPt: XYZ,
	targetPx: { readonly x: number; readonly y: number },
	canvasRect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
	projection: TMatrix4Elements,
	dist: number,
	mode: ReframeMode,
): TCameraPose {
	const { dir, up } = aimForMode(mode);
	const right = cross(up, dir);
	const ndcX = ((targetPx.x - canvasRect.left) / canvasRect.width) * 2 - 1;
	const ndcY = 1 - ((targetPx.y - canvasRect.top) / canvasRect.height) * 2;
	/** How far the pixel is from the camera's axis at the distance, along the screen's right and up. */
	const [across, above] = [((ndcX + projection[8]) * dist) / projection[0], ((ndcY + projection[9]) * dist) / projection[5]];
	const t: XYZ = { x: worldPt.x - right.x * across - up.x * above, y: worldPt.y - right.y * across - up.y * above, z: worldPt.z - right.z * across - up.z * above };
	const p: XYZ = { x: t.x + dir.x * dist, y: t.y + dir.y * dist, z: t.z + dir.z * dist };
	return { p, t };
}

export class PolymorphicCamera {
	private lastViewH = 0; // genuine viewport height baseline (onContainerResize only), adjusts fov on a height change to hold the zoom level. Per-instance (resets on reload) so a transient boot height never seeds a wrong fov.
	private userControlled = false; // a reader's pan, zoom, orbit, node open or node drag latches this, from then on only the reader (or the fit button) re-frames; a hover never latches.
	private pendingFrame: FrameMove | null = null;
	/** The picture an expanded view keeps where it was drawn, until the view collapses or a framing fits the whole canvas. */
	private held: TPicture | null = null;
	private unframed = true; // no move has framed the scene, so the camera stands where it was made, from which a view's plane may not show

	constructor(private deps: CameraDeps) {}

	/** Hand the camera to the reader (a pan, a zoom, an orbit, a node open or a node's drag), which ends the load-time fit. What is still to be
	 *  framed, a queued framing or the first fit of a load, is framed now, where the nodes are: the reader's move then starts from
	 *  the view the scene frames, and the settle that follows doesn't undo it. */
	takeControl(): void {
		this.frameDue();
		this.userControlled = true;
	}

	/** Frames now what is still to be framed: a queued framing, or the first fit of a load. */
	private frameDue(): void {
		if (this.unframed) this.pendingFrame ??= this.deps.reframeMode();
		this.applyPendingFrame();
	}

	/** Queue a framing move to apply once the layout settles: a view re-aim on a view switch, or a fit pressed while
	 *  the layout still moves. Framing now would frame where the nodes are, not where they stop. */
	queueFrame(move: FrameMove | null): void {
		this.pendingFrame = move;
	}

	/**
	 * Re-assert the drawing buffer + camera ASPECT to the column box, aspect ONLY, never fov. The every-15-frame
	 * watchdog calls this, so when A-Frame transiently sizes the canvas to document.body the buffer is corrected
	 * without ever slipping in a fov change, worldPerPx ∝ tan(fov/2)/viewH, so a watchdog fov rewrite IS a zoom.
	 * Idempotent: no-ops unless the buffer drifted. Never touches lastViewH: that fov baseline is the
	 * genuine-resize path alone, so a transient body-size can't corrupt it.
	 */
	syncViewport(): void {
		const c = this.deps.container();
		const r = this.deps.renderer();
		const cam = this.deps.camera();
		if (!c || !r || !cam || r.xr?.isPresenting) return;
		const w = c.clientWidth;
		const h = c.clientHeight;
		if (!w || !h) return;
		// The drawing buffer follows the device's pixel ratio as it changes, so text is drawn at the resolution the screen shows it.
		const pr = this.deps.devicePixelRatio();
		if (r.getPixelRatio() !== pr) r.setPixelRatio(pr);
		const canvas = this.deps.canvas();
		const sized = canvas?.width === Math.round(w * pr) && canvas.height === Math.round(h * pr);
		if (!sized) r.setSize(w, h, false);
		if (!this.setFrustum(cam, c) && sized) return;
		this.deps.draw();
	}

	/** Sets the camera to draw on the container `c`: a frustum centred on it, or, while the view holds a picture, that picture's own frustum
	 *  continued over the container, off its axis, so each point keeps its pixel on the page. Returns whether the camera changed. */
	private setFrustum(cam: FgCamera, c: HTMLElement): boolean {
		const { held } = this;
		const aspect = held?.aspect ?? c.clientWidth / c.clientHeight;
		const box = held === null ? null : c.getBoundingClientRect();
		const view =
			held === null || box === null
				? null
				: { fullWidth: held.width, fullHeight: held.height, offsetX: box.x - held.x, offsetY: box.y - held.y, width: box.width, height: box.height };
		const drawn = cam.view?.enabled ? cam.view : null;
		if (cam.aspect === aspect && (view === null ? drawn === null : drawn !== null && PICTURE_SIDES.every((side) => drawn[side] === view[side]))) return false;
		if (view === null) cam.clearViewOffset();
		else cam.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX, view.offsetY, view.width, view.height);
		cam.aspect = aspect; // the camera takes the aspect ratio of the box its picture is given in, which the page rounds to whole pixels for the buffer
		cam.updateProjectionMatrix();
		const controls = this.deps.controls();
		// The reader's controls measure a pan by the canvas's height, and a held picture is drawn at the height it had.
		if (controls !== undefined) controls.panSpeed = held === null ? 1 : c.clientHeight / held.zoomHeight;
		return true;
	}

	/** The picture the camera draws now, or null before the scene has a camera and a sized container. */
	private picture(): TPicture | null {
		const [cam, c] = [this.deps.camera(), this.deps.container()];
		if (cam === undefined || c === undefined || !c.clientHeight) return null;
		const { x, y, width, height } = c.getBoundingClientRect();
		return { x, y, width, height, aspect: cam.aspect, zoomHeight: c.clientHeight };
	}

	/** Whether the view holds the picture it was expanded from. */
	get holdsPicture(): boolean {
		return this.held !== null;
	}

	// C-DECISION: expanding doesn't hand the camera to the reader, as the row's design states. A held picture isn't framed, and a view that returns is fitted to
	// its host again as the host changes its size, unless the reader moved the camera.
	/** Expands the view in place: `grow` gives the scene's container more of the page, and the camera draws the rest of the same picture on it.
	 *  The camera keeps its place, its direction and its lens, so every point stays at its pixel on the page, whatever its depth. A rest
	 *  of the layout doesn't frame a held picture. */
	expandInPlace(grow: () => void): void {
		this.frameDue();
		const picture = this.picture();
		grow();
		this.held = picture;
		this.syncViewport();
	}

	/** Returns the view to the container `shrink` gives the scene back. A view that still holds its picture draws the part of it the container
	 *  shows, each point at its pixel. A view that was framed anew while expanded is framed again by `move`, for the container it returned to. */
	collapseInPlace(shrink: () => void, move: FrameMove): void {
		const kept = this.holdsPicture;
		shrink();
		this.centreFrustum();
		if (!kept) this.reframe(move, "fit");
	}

	/** Ends the hold of a picture: the camera draws its own picture, centred on the container, with the lens it has. */
	private centreFrustum(): void {
		this.held = null;
		this.lastViewH = this.deps.container()?.clientHeight ?? this.lastViewH;
		this.syncViewport();
	}

	/**
	 * A genuine container resize, only the real ResizeObserver and the initial scene-load fire this. Preserve the
	 * zoom LEVEL across a HEIGHT change by tracking fov to height (worldPerPx ∝ tan(fov/2)/viewH, so fov ∝ height keeps
	 * it constant), so a sibling column or the actions bar resizing never silently rescales the graph; a WIDTH change
	 * stays aspect-only. lastViewH is the genuine-height baseline, updated only here: the per-frame watchdog can't
	 * move it, so a transient A-Frame body-size never seeds a wrong fov. Resets per instance on reload.
	 */
	onContainerResize(): void {
		const cam = this.deps.camera();
		const container = this.deps.container();
		if (container === undefined) return;
		if (this.holdsPicture) return this.syncViewport(); // a held picture keeps its zoom whatever the container's size
		const h = container.clientHeight;
		if (h && this.lastViewH && h !== this.lastViewH && this.deps.hasNodes() && cam?.fov) {
			cam.fov = (2 * Math.atan(Math.tan((cam.fov * RAD_PER_DEG) / 2) * (h / this.lastViewH))) / RAD_PER_DEG;
			// The watchdog sizes the drawing buffer where it runs before this report, and syncViewport then returns early.
			cam.updateProjectionMatrix();
		}
		if (h) this.lastViewH = h;
		this.syncViewport();
	}

	/** The orbit target + camera position as mutable Vec3s (or null when controls aren't ready): the shared preamble
	 *  for the framing/nav moves. The runtime objects are full three Vector3s; the local Vec3 type only declares set/x/y/z. */
	private orbitRefs(): { t: Vec3; p: Vec3 } | null {
		const controls = this.deps.controls();
		const t = controls?.target as Vec3 | undefined;
		const p = controls?.object.position as Vec3 | undefined;
		return controls && t && p ? { t, p } : null;
	}

	/** Execute one framing move for `cause`, as `frame` does, and report it where it applied. */
	reframe(move: FrameMove, cause: TFramingCause): boolean {
		const applied = this.frame(move);
		if (applied) this.framed(cause);
		return applied;
	}

	/** Report a move the scene made for `cause`, after which the camera shows what the scene framed. */
	private framed(cause: TFramingCause): void {
		this.unframed = false;
		this.deps.framed(cause, this.userControlled);
	}

	/** Execute one framing move: the ONE dispatcher every framing path funnels through: the fit button (via the render
	 *  type's view-relative `fitMove`), a queued view reframe, the load-time auto-fit, and the head's rotate control.
	 *  Every move shows every node: the lane frames (gantt/sequence) re-establish their canonical aim and roll over the
	 *  lane extent UNIONED with the node bounds, and every move reports whether it applied (false until nodes or bars are placed).
	 *  `fit` recentres on the node bounds and backs off ALONG THE CURRENT VIEW DIRECTION: a fit sets centre and
	 *  distance, never the orientation the user orbited to, while `front` and `side` reset the aim. */
	frame(move: FrameMove): boolean {
		if (move === FRAME.gantt) return this.frameLane(this.deps.laneExtent(), LANE_AIM);
		if (move === FRAME.sequence) return this.frameLane(this.deps.laneExtent(), SEQUENCE_AIM);
		return this.fitPoints(this.deps.drawnPoints, move === FRAME.side ? LANE_AIM : move === FRAME.front ? FRONT_AIM : KEEP_AIM);
	}

	/** Look at `pos` from where the camera already is: the target slides to the point, the camera slides with it, so the
	 *  direction AND the distance are untouched. That is what following a node needs: the zoom level is the reader's,
	 *  and it must not change as the active node moves, or a label readable on one node is unreadable on the next.
	 *  `offsetPx` places the point that many pixels right/up of the canvas centre instead of at it, for a reader whose
	 *  centre is under an overlay, the clear part of the canvas is where "showing" happens. Where the point would be drawn with
	 *  more than `mostPerPx` of the world in a pixel, the camera comes near enough along its direction to draw it with that. */
	centerOn(pos: XYZ, offsetPx?: { dxPx: number; dyPx: number }, mostPerPx = Number.POSITIVE_INFINITY): void {
		const refs = this.orbitRefs();
		const { x, y, z } = pos;
		if (!refs) return;
		finite("center", { x, y, z });
		const { t, p } = refs;
		const perPx = this.worldPerPxAt(t); // the point comes to the target's distance, whatever its depth was
		const nearer = perPx === null ? 1 : Math.min(1, mostPerPx / perPx);
		// Aiming the point away from where the target projects is aiming the target the same distance the other way, along the camera's own screen axes (matrixWorld columns 0/1, as a pan reads them).
		// The matrix is forced current first: between a redraw's reframe and the next rendered frame it is stale, and
		// stale axes aim the offset along an orientation the camera no longer has (the pickNodeAt lesson).
		let ox = 0;
		let oy = 0;
		let oz = 0;
		const { dxPx, dyPx } = this.fromTarget(offsetPx ?? { dxPx: 0, dyPx: 0 });
		if (dxPx !== 0 || dyPx !== 0) {
			const cam = this.deps.camera();
			cam?.updateMatrixWorld?.(true);
			const m = cam?.matrixWorld?.elements;
			if (m && perPx !== null) {
				const wpp = perPx * nearer;
				ox = (m[0] * dxPx + m[4] * dyPx) * wpp;
				oy = (m[1] * dxPx + m[5] * dyPx) * wpp;
				oz = (m[2] * dxPx + m[6] * dyPx) * wpp;
			}
		}
		finite("center offset", { ox, oy, oz });
		p.set(x - ox + (p.x - t.x) * nearer, y - oy + (p.y - t.y) * nearer, z - oz + (p.z - t.z) * nearer);
		t.set(x - ox, y - oy, z - oz);
		this.deps.controls()?.update();
		this.framed("follow");
	}

	/** Returns a place on the canvas, given right and up of its centre, as its distance from where the orbit's target projects: the centre of the
	 *  camera's own picture, which is the canvas's centre unless the view holds a picture drawn on another. */
	private fromTarget({ dxPx, dyPx }: { dxPx: number; dyPx: number }): { dxPx: number; dyPx: number } {
		const view = this.deps.camera()?.view;
		if (!view?.enabled) return { dxPx, dyPx };
		return { dxPx: dxPx + view.offsetX + (view.width - view.fullWidth) / 2, dyPx: dyPx - view.offsetY - (view.height - view.fullHeight) / 2 };
	}

	/** The target→camera unit vector, or the front default (+z) when the controls aren't live or the offset degenerates. */
	private viewDir(): XYZ {
		const refs = this.orbitRefs();
		const d = refs ? { x: refs.p.x - refs.t.x, y: refs.p.y - refs.t.y, z: refs.p.z - refs.t.z } : null;
		const len = d ? Math.hypot(d.x, d.y, d.z) : 0;
		return d && Number.isFinite(len) && len > 1e-9 ? { x: d.x / len, y: d.y / len, z: d.z / len } : { x: 0, y: 0, z: 1 };
	}

	/** Frame exactly these points, keeping the aim: what a search frames when it frames the nodes it found. */
	frameSubjects(points: TFramedPoints): void {
		if (this.fitPoints(points, KEEP_AIM)) this.framed("search");
	}

	/** The orbit target and camera position now, so a framing can be undone. */
	capturePose(): TCameraPose | null {
		const refs = this.orbitRefs();
		return refs === null ? null : { t: { ...refs.t }, p: { ...refs.p } };
	}

	/** Put the camera back where capturePose held it. */
	restorePose(pose: TCameraPose, cause: TFramingCause): void {
		const refs = this.orbitRefs();
		if (refs === null) return;
		refs.t.set(pose.t.x, pose.t.y, pose.t.z);
		refs.p.set(pose.p.x, pose.p.y, pose.p.z);
		this.deps.controls()?.update();
		this.framed(cause);
	}

	/** The ONE fit kernel every framing move runs through: recentre on the points' bounds and back the camera off along
	 *  the view direction: the current one for KEEP_AIM, the explicit aim's otherwise (which also owns the roll: an
	 *  explicit aim writes its up axis, undoing the sequence's z-up). Each point is projected onto the camera's screen
	 *  axes, so one formula frames ANY orientation. The distance is the least one at which every point projects inside
	 *  the frustum at its own depth, plus the lens clearance.
	 *  The points are the corners of what the nodes draw, since a chip runs right and down from its node's point: a fit of the nodes'
	 *  points alone cut the chips of a graph of one or two nodes at the edge of the view.
	 *  The fit reads the points, not the corners of their bounding box. The nodes at one end of the time axis are nearest
	 *  the camera. A box corner at that depth and at the plane's widest extent doesn't hold a node, and fitting it placed
	 *  the camera so far back that a time-deep graph drew at under a fifth of the view. */
	private fitPoints(framed: TFramedPoints, aim: Aim): boolean {
		const controls = this.deps.controls();
		const cam = this.deps.camera();
		if (!controls || !cam) return false;
		const dir = aim !== KEEP_AIM ? aim.dir : this.viewDir();
		const up = aim !== KEEP_AIM ? aim.up : { x: cam.up.x, y: cam.up.y, z: cam.up.z };
		let right = cross(up, dir);
		// A degenerate up (unset, or parallel to the view direction) can't span the screen plane, pick a world axis that can.
		if (Math.hypot(right.x, right.y, right.z) < 1e-6) right = cross(Math.abs(dir.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 }, dir);
		const rl = Math.hypot(right.x, right.y, right.z);
		right = { x: right.x / rl, y: right.y / rl, z: right.z / rl };
		const upv = cross(dir, right);
		const points = framed({ right, up: upv });
		const bbox = boundsOf(points);
		if (!bbox) return false;
		if (this.holdsPicture) this.centreFrustum(); // a framing fits the whole canvas, so it ends the hold of a picture
		const center = { x: (bbox.x[0] + bbox.x[1]) / 2, y: (bbox.y[0] + bbox.y[1]) / 2, z: (bbox.z[0] + bbox.z[1]) / 2 };
		if (aim !== KEEP_AIM) cam.up.set(aim.up.x, aim.up.y, aim.up.z);
		const tanV = Math.tan((cam.fov * RAD_PER_DEG) / 2);
		const tanH = tanV * cam.aspect;
		// A point's `reach` is the distance along the view axis at which its offset from the axis reaches the frustum's
		// edge. The fit places the camera FIT_MARGIN * reach beyond the point's depth.
		let farthest = 0;
		for (const p of points) {
			const o = { x: p.x - center.x, y: p.y - center.y, z: p.z - center.z };
			const reach = Math.max(Math.abs(dot(o, right)) / tanH, Math.abs(dot(o, upv)) / tanV);
			farthest = Math.max(farthest, dot(o, dir) + FIT_MARGIN * reach);
		}
		const distance = farthest + LENS_CLEARANCE;
		finite("fit", { x: center.x, y: center.y, z: center.z, distance });
		controls.target.set(center.x, center.y, center.z);
		controls.object.position.set(center.x + dir.x * distance, center.y + dir.y * distance, center.z + dir.z * distance);
		controls.update();
		return true;
	}

	/** Frame a lane view: its canonical aim (gantt upright, the sequence quarter-turned so time reads down) over the
	 *  placed lane extent, taken together with what the nodes draw ON THE PLANE. A lane view places every node
	 *  it shows, so the extent and the bounds match in the lane axis and time; only x: the axis the camera looks along:
	 *  is left out, since depth would inflate the frame and shrink the diagram to a speck.
	 *  False until the extent is placed: the caller keeps the move pending for the settle that has the placements. */
	private frameLane(ext: GanttExtent | null, aim: TAimed): boolean {
		if (!ext) return false;
		// The extent is where the view PUT things; the node bounds are where they ended up. Union them ON THE PLANE only
		// (the lane axis and time), never across it: a lane view pins every node it shows to the plane, so the two match
		// in y and z, while x is the axis the camera looks along, unioning that would let depth inflate the frame.
		const span = (lo: number, hi: number, other: [number, number] | undefined): [number, number] => (other ? [Math.min(lo, other[0]), Math.max(hi, other[1])] : [lo, hi]);
		// A window frames its part of the lanes alone: the nodes outside it, which a reader pans to, don't widen it.
		const along = (lo: number, hi: number, other: [number, number] | undefined): [number, number] => (ext.window ? [lo, hi] : span(lo, hi, other));
		return this.fitPoints((axes) => {
			const b = boundsOf(this.deps.drawnPoints(axes));
			return extentCorners(LANE_PLANE, { x: [0, 0], y: along(ext.cy - ext.halfH, ext.cy + ext.halfH, b?.y), z: along(ext.cz - ext.halfW, ext.cz + ext.halfW, b?.z) });
		}, aim);
	}

	/** Called on every engine stop and every settled resize. Frames the whole graph as the active view defines fit, until the
	 *  reader takes the camera, so the graph is fitted after its first load whatever arrives during that load: a snapshot, the
	 *  records that stream in after it, a selected record's neighbours, or a column that resizes as others open. A running tween
	 *  suppresses it, since its layout doesn't rest. */
	// U-DECISION: the load-time fit holds until the reader takes the camera, rather than firing once at the first rest. The first
	// rest frames the first part of a load alone, and a record that arrives later drew outside the canvas.
	keepFitted(tweenActive: boolean): void {
		if (!this.deps.hasNodes() || this.userControlled || this.holdsPicture || tweenActive) return;
		this.reframe(this.deps.reframeMode(), "load");
	}

	/** Position the camera under `mode`'s aim so `worldPt` projects to exact client pixel `targetPx`, keeping current camera distance. */
	frameHoldingPointAtPixel(worldPt: XYZ, targetPx: { readonly x: number; readonly y: number }, mode: ReframeMode): boolean {
		this.syncViewport();
		const cam = this.deps.camera();
		const controls = this.deps.controls();
		const canvas = this.deps.canvas();
		const refs = this.orbitRefs();
		if (!cam || !controls || !canvas || !refs) return false;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return false;
		const { up } = aimForMode(mode);
		const dist = Math.max(LENS_CLEARANCE, Math.hypot(refs.p.x - refs.t.x, refs.p.y - refs.t.y, refs.p.z - refs.t.z));
		const pose = cameraPoseKeepingPointAtPixel(worldPt, targetPx, rect, cam.projectionMatrix.elements, dist, mode);
		finite("hold-anchor", { x: pose.p.x, y: pose.p.y, z: pose.p.z, tx: pose.t.x, ty: pose.t.y, tz: pose.t.z });
		cam.up.set(up.x, up.y, up.z);
		refs.t.set(pose.t.x, pose.t.y, pose.t.z);
		refs.p.set(pose.p.x, pose.p.y, pose.p.z);
		controls.update();
		return true;
	}

	/** Apply a queued framing move (set in queueFrame) once the new layout has settled. A no-op when a move isn't queued,
	 *  so it's safe to call on every settle. */
	applyPendingFrame(): void {
		if (!this.pendingFrame) return;
		// Keep the pending move if a lane frame no-ops (its extent is not computed yet); the next settle, which has the
		// placements, then applies it: an early settle before the data feed no longer consumes the aim as a no-op.
		if (this.reframe(this.pendingFrame, "queued")) this.pendingFrame = null;
	}

	/** World units per screen pixel at `pos`: the zoom signal. A function of fov, the depth of `pos` along the camera's view, and the
	 *  viewport height. A perspective camera draws every point at one depth at one scale, so a point away from the picture's centre is
	 *  drawn as large as one at its centre; null where `pos` is behind the camera. */
	worldPerPxAt(pos: XYZ): number | null {
		return this.worldPerPx()(pos);
	}

	/** Returns `worldPerPxAt` for the camera as it stands now, which reads the camera and the page once for however many points it is asked. */
	worldPerPx(): (pos: XYZ) => number | null {
		const [cam, height] = [this.deps.camera(), this.deps.container()?.clientHeight];
		if (!cam?.position || !height) return () => null;
		const [{ x, y, z }, view, perDepth] = [cam.position, this.viewDir(), (2 * Math.tan((cam.fov * RAD_PER_DEG) / 2)) / (this.held?.zoomHeight ?? height)];
		return (pos) => {
			const depth = (x - pos.x) * view.x + (y - pos.y) * view.y + (z - pos.z) * view.z;
			return depth <= 0 ? null : depth * perDepth;
		};
	}
}
