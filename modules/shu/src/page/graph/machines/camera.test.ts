// @vitest-environment jsdom
/**
 * PolymorphicCamera.frame(fit) frames a time-DEEP but XY-clustered graph usably. The time axis (z) normalizes to fill its
 * full depth for ANY date range, so a multi-time graph is always a deep ribbon; framing by the 3D bounding-sphere radius
 * backed the camera so far the graph filled only ~20% of the view (right at the "graph fits the view" threshold, so it
 * flaked). Sizing the frustum to the XY extent and backing off by the z half-depth frames it far tighter while still
 * keeping the nearest-z node in front of the lens. This pins the distance the fit reaches.
 */
import { describe, it, expect } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { PolymorphicCamera, clearStripOffset, coveredTogether, type CameraDeps, type GanttExtent } from "./camera.js";
import { FRAME, REFRAME, type ReframeMode } from "../domains/views.js";
import type { TFramingCause } from "../../../domains/graph-blips.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { NDC_SPAN, ndcToClient, type TClientPoint } from "../derivations/project.js";
import { FRAMED_SPAN, screenShare, type TProjected } from "../../../test/screen-share.js";
import { settableVector } from "../../../test/scene-layout.js";

type XYZ = { x: number; y: number; z: number };

// Record the z the fit backs the camera to; the rest of the deps are inert stubs (only camera/controls/nodePositions
// are read by frame → fitBounds). fov 80, aspect 1 matches the fit math the test asserts.
function harness(nodes: Array<{ x: number; y: number; z: number }>) {
	let cameraZ = Number.NaN;
	const camera = { fov: 80, aspect: 1, updateProjectionMatrix: () => undefined, up: { x: 0, y: 0, z: 0, set: () => undefined } };
	const controls = {
		target: { set: () => undefined },
		object: {
			position: {
				set: (_x: number, _y: number, z: number) => {
					cameraZ = z;
				},
			},
		},
		update: () => undefined,
	};
	const deps: CameraDeps = {
		camera: () => camera as unknown as ReturnType<CameraDeps["camera"]>,
		controls: () => controls as unknown as ReturnType<CameraDeps["controls"]>,
		container: () => undefined,
		renderer: () => undefined,
		canvas: () => undefined,
		drawnPoints: () => nodes,
		hasNodes: () => nodes.length > 0,
		reframeMode: () => REFRAME.front,
		laneExtent: () => null,
		refreshPickBounds: () => undefined,
		draw: () => undefined,
		devicePixelRatio: () => 1,
		framed: () => undefined,
	};
	return { cam: new PolymorphicCamera(deps), getCameraZ: () => cameraZ };
}

describe("PolymorphicCamera.frame(fit), time-deep framing", () => {
	it("frames a z-deep, XY-clustered graph by its XY extent + z depth, not the loose 3D sphere", () => {
		// Tiny in XY (±1), deep in z ([0,400]): a wide date range. Centre z = 200, so the fit must back off past the
		// z half-depth (200) to keep the nearest-z node in front, but far LESS than the sphere fit (radius/sin(40°)+20 ≈
		// 331): which is what left the graph a thin ribbon.
		const { cam, getCameraZ } = harness([
			{ x: -1, y: 0, z: 0 },
			{ x: 1, y: 0, z: 400 },
			{ x: 0, y: 1, z: 200 },
			{ x: 0, y: -1, z: 200 },
		]);
		cam.frame(FRAME.fit);
		const distance = getCameraZ() - 200; // camera z minus the graph centre z
		expect(distance, "must clear the z half-depth so the nearest-z node is in front of the lens").toBeGreaterThan(200);
		expect(distance, "must be far tighter than the z-inflated sphere fit (~331) so the graph fills the view").toBeLessThan(300);
	});

	it("a flat, XY-spread graph frames on its XY extent (without a spurious z push)", () => {
		// Without z depth (halfD = 0): the distance is just the XY reach + breathing room + floor: the graph fills the view.
		const { cam, getCameraZ } = harness([
			{ x: -100, y: -100, z: 0 },
			{ x: 100, y: -100, z: 0 },
			{ x: 0, y: 100, z: 0 },
		]);
		cam.frame(FRAME.fit);
		const distance = getCameraZ() - 0;
		// XY reach = 100/tan(40°) ≈ 119; distance = 119*1.1 + 20 ≈ 151. A z term doesn't inflate it.
		expect(distance).toBeGreaterThan(120);
		expect(distance).toBeLessThan(200);
	});
});

/** A live target + position + up so the fit can read the orbit it must preserve; `camAt` places the camera pre-fit.
 *  `view` supplies a lane view's placed extent, so the lane frames are testable. */
function orbitedHarness(
	nodes: Array<{ x: number; y: number; z: number }>,
	camAt: { x: number; y: number; z: number },
	view?: { mode: ReframeMode; extent: { cy: number; cz: number; halfW: number; halfH: number } },
	drawnPoints: CameraDeps["drawnPoints"] = () => nodes,
) {
	const target = settableVector(0, 0, 0);
	const position = settableVector(camAt.x, camAt.y, camAt.z);
	const up = settableVector(0, 1, 0);
	const camera = { fov: 80, aspect: 1, up, position, updateProjectionMatrix: () => undefined };
	const deps = {
		camera: () => camera,
		controls: () => ({ target, object: { position }, update: () => undefined }),
		container: () => undefined,
		renderer: () => undefined,
		canvas: () => undefined,
		drawnPoints,
		hasNodes: () => nodes.length > 0,
		reframeMode: () => view?.mode ?? REFRAME.front,
		laneExtent: () => view?.extent ?? null,
		refreshPickBounds: () => undefined,
		devicePixelRatio: () => 1,
		framed: () => undefined,
	} as unknown as CameraDeps;
	const viewDir = () => {
		const d = { x: position.x - target.x, y: position.y - target.y, z: position.z - target.z };
		const len = Math.hypot(d.x, d.y, d.z);
		return { x: d.x / len, y: d.y / len, z: d.z / len };
	};
	return { cam: new PolymorphicCamera(deps), camera, target, position, up, viewDir };
}

describe("PolymorphicCamera.frame of a lane view, as it opens", () => {
	const lens = { fov: 79, aspect: 1.6 };
	/** Projects `p` through a camera at `eye` that looks along +x, time (z) reading right and the lanes (y) up. */
	const projectLane = (p: XYZ, eye: XYZ): TProjected => {
		const depth = p.x - eye.x;
		const tanV = Math.tan((lens.fov * Math.PI) / 360);
		return { x: (p.z - eye.z) / (depth * tanV * lens.aspect), y: (p.y - eye.y) / (depth * tanV), z: depth > 0 ? 0 : NDC_SPAN };
	};

	it.each([
		["a span far wider than its lanes", { cy: 0, cz: 0, halfW: 500, halfH: 10 }],
		["a span that fits", { cy: 0, cz: 40, halfW: 50, halfH: 10 }],
	])("frames all of %s, so a reader sees the whole chart before zooming in", (_, extent) => {
		const { cam, camera, position } = orbitedHarness([], { x: -300, y: 0, z: 0 }, { mode: REFRAME.gantt, extent });
		Object.assign(camera, lens);
		expect(cam.frame(FRAME.gantt)).toBe(true);
		const corners = [-1, 1].flatMap((sy) => [-1, 1].map((sz) => ({ x: 0, y: extent.cy + sy * extent.halfH, z: extent.cz + sz * extent.halfW })));
		const share = screenShare(corners.map((p) => projectLane(p, position)));
		expect(share.fraction, "every corner of the extent projects on screen").toBe(1);
		expect(share.span, `the chart spans ${share.span.toFixed(3)} of the view`).toBeGreaterThanOrEqual(FRAMED_SPAN);
	});
});

describe("PolymorphicCamera.frame, fit keeps the user's orbit, the view aims reset it", () => {
	const nodes = [
		{ x: -100, y: -50, z: 0 },
		{ x: 100, y: 50, z: 400 },
	]; // centre (0, 0, 200)

	it("a fit recentres and re-sizes but keeps the view direction the user orbited to", () => {
		// Camera off to +x of its target: the user orbited a quarter-turn away from the front aim.
		const { cam, target, up, viewDir } = orbitedHarness(nodes, { x: 300, y: 0, z: 0 });
		const before = viewDir();
		cam.frame(FRAME.fit);
		expect(target, "the fit recentres on the node bounds").toMatchObject({ x: 0, y: 0, z: 200 });
		const after = viewDir();
		expect(after.x).toBeCloseTo(before.x, 6);
		expect(after.y).toBeCloseTo(before.y, 6);
		expect(after.z).toBeCloseTo(before.z, 6);
		expect(up, "a fit never touches the up axis").toMatchObject({ x: 0, y: 1, z: 0 });
	});

	it("the front aim resets to straight down +z, upright", () => {
		const { cam, target, position, up } = orbitedHarness(nodes, { x: 300, y: 120, z: -40 });
		cam.frame(FRAME.front);
		expect(target).toMatchObject({ x: 0, y: 0, z: 200 });
		expect(position.x, "front aim: without a lateral offset").toBeCloseTo(0, 6);
		expect(position.y).toBeCloseTo(0, 6);
		expect(position.z, "the camera backs off down +z").toBeGreaterThan(200);
		expect(up).toMatchObject({ x: 0, y: 1, z: 0 });
	});

	it("the sequence frame restores the canonical lane plane from any orbit, over the PLACED extent", () => {
		// The user orbited away from the lane plane; a lane view has ONE canonical frame (fitMove routes its fit here):
		// look along +x with time reading DOWN, over the extent the view placed UNIONED WITH the node bounds on
		// the plane's own axes: the nodes are pinned to the plane, so y/z match, while x (the axis the camera looks
		// along) is never unioned: depth would inflate the frame and shrink the diagram to a speck.
		// extent y [-70,0] ∪ nodes y [-50,50] → [-70,50]; extent z [0,240] ∪ nodes z [0,400] → [0,400].
		const { cam, target, position, up } = orbitedHarness(nodes, { x: 80, y: 200, z: 500 }, { mode: REFRAME.sequence, extent: { cy: -35, cz: 120, halfW: 120, halfH: 35 } });
		cam.frame(FRAME.sequence);
		expect(target, "recentred on the union, taken on the plane's own axes").toMatchObject({ x: 0, y: -10, z: 200 });
		expect(position.x, "the camera looks along +x from -x").toBeLessThan(0);
		expect(position.y).toBeCloseTo(-10, 6);
		expect(position.z).toBeCloseTo(200, 6);
		expect(up, "the sequence roll: time reads DOWN and the lifelines stand").toMatchObject({ x: 0, y: 0, z: -1 });
	});

	it("an orbited fit backs off far enough that the whole box fits the frustum from that angle", () => {
		// Viewed from +x, the z depth (±200) is the LATERAL screen extent and the x spread (±100) is the depth.
		// Required distance ≈ 100 + 1.1 * 200/tan(40°) + 20 ≈ 382, past the front fit's ≈351, since the long axis
		// now spans the screen.
		const { cam, position, viewDir } = orbitedHarness(nodes, { x: 300, y: 0, z: 0 });
		cam.frame(FRAME.fit);
		expect(viewDir()).toMatchObject({ x: 1, y: 0, z: 0 });
		expect(position.x, "the projected z-span sizes the distance from this angle").toBeGreaterThan(380);
		expect(position.x).toBeLessThan(430);
	});
});

describe("PolymorphicCamera.frame(fit), a time-deep graph whose nearest nodes cluster on the plane", () => {
	// The node positions and lens of the polymorphic feature's load-time fit in actuality: five emails 550 to 700 deep and
	// within 65 of each other on the plane, and thirteen nodes at depth 0 spread 150 wide. Fitting the bounding box
	// drew this graph at 0.188 of the view, under FRAMED_SPAN.
	const at = {
		x: [84, 69, 36, 41, 71, 45, 68, 89, 64, 50, 111, 53, -19, 73, 28, 31, 132, 42],
		y: [13, 6, 15, 7, 69, 69, 94, -7, 50, 28, -32, 7, 39, 26, 98, 6, 53, -49],
		z: [550, 563, 629, 665, 700, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
	};
	const nodes = at.x.map((x, i) => ({ x, y: itemAt(at.y, i), z: itemAt(at.z, i) }));
	const lens = { fov: 79, aspect: 0.718 };

	/** Project `p` through a camera at `eye` that looks down -z. A point behind the camera projects past the far plane. */
	const projectFront = (p: XYZ, eye: XYZ): TProjected => {
		const depth = eye.z - p.z;
		const tanV = Math.tan((lens.fov * Math.PI) / 360);
		return { x: (p.x - eye.x) / (depth * tanV * lens.aspect), y: (p.y - eye.y) / (depth * tanV), z: depth > 0 ? 0 : NDC_SPAN };
	};

	it("places every node on screen and spans at least FRAMED_SPAN of the view", () => {
		const { cam, camera, position } = orbitedHarness(nodes, { x: 0, y: 0, z: 1000 });
		Object.assign(camera, lens);
		cam.frame(FRAME.fit);
		const share = screenShare(nodes.map((n) => projectFront(n, position)));
		expect(share.fraction, "every node projects on screen").toBe(1);
		expect(share.span, `the graph spans ${share.span.toFixed(3)} of the view`).toBeGreaterThanOrEqual(FRAMED_SPAN);
	});
});

describe("PolymorphicCamera.frame(fit), what the nodes draw about their points", () => {
	/** The corners of a chip that starts at each node's point and runs `width` right and `height` down on the screen, as a chip is drawn. */
	const chipsOf =
		(nodes: readonly XYZ[], width: number, height: number): CameraDeps["drawnPoints"] =>
		({ right, up }) =>
			nodes.flatMap((n) =>
				[0, width].flatMap((r) => [0, -height].map((u) => ({ x: n.x + right.x * r + up.x * u, y: n.y + right.y * r + up.y * u, z: n.z + right.z * r + up.z * u }))),
			);
	const single = [{ x: 0, y: 0, z: 0 }];
	const pair = [...single, { x: 12, y: -30, z: 260 }];

	it.each([
		["one node", single, FRAME.front],
		["two nodes at different depths", pair, FRAME.front],
		["two nodes seen along the layout's plane", pair, FRAME.side],
	])("holds the whole chip of %s inside the view, however long its text is", (_, nodes, move) => {
		const drawnPoints = chipsOf(nodes, 180, 6);
		const { cam, camera, position, target } = orbitedHarness(nodes, { x: 0, y: 0, z: 100 }, undefined, drawnPoints);
		expect(cam.frame(move)).toBe(true);
		const unit = (v: XYZ): XYZ => ({ x: v.x / Math.hypot(v.x, v.y, v.z), y: v.y / Math.hypot(v.x, v.y, v.z), z: v.z / Math.hypot(v.x, v.y, v.z) });
		const back = unit({ x: position.x - target.x, y: position.y - target.y, z: position.z - target.z });
		const right = unit({ x: back.z, y: 0, z: -back.x });
		const up = { x: back.y * right.z - back.z * right.y, y: back.z * right.x - back.x * right.z, z: back.x * right.y - back.y * right.x };
		const along = (p: XYZ, axis: XYZ): number => (p.x - position.x) * axis.x + (p.y - position.y) * axis.y + (p.z - position.z) * axis.z;
		const tanV = Math.tan((camera.fov * Math.PI) / 360);
		const share = screenShare(
			drawnPoints({ right, up }).map((p) => {
				const depth = -along(p, back);
				return { x: along(p, right) / (depth * tanV * camera.aspect), y: along(p, up) / (depth * tanV), z: depth > 0 ? 0 : NDC_SPAN };
			}),
		);
		expect(share.fraction, "every corner of every chip projects on screen").toBe(1);
		expect(share.span).toBeGreaterThanOrEqual(FRAMED_SPAN);
	});
});

describe("clearStripOffset, where a framing aims when an overlay covers the canvas centre", () => {
	const canvas = { left: 0, top: 0, right: 1000, bottom: 600 };

	it("aims at the strip right of a guide that covers the centre, at the canvas's vertical middle", () => {
		// The guide as it opens: top-left, 70% wide, 80% tall: the canvas centre (500, 300) is under it.
		const offset = clearStripOffset(canvas, { left: 20, top: 20, right: 700, bottom: 500 });
		expect(offset).toEqual({ dxPx: (700 + 1000) / 2 - 500, dyPx: 0 });
	});

	it("aims below a wide, short overlay, and screen-down is a negative dyPx", () => {
		const offset = clearStripOffset(canvas, { left: 0, top: 0, right: 990, bottom: 350 });
		expect(offset).toEqual({ dxPx: 0, dyPx: 300 - (350 + 600) / 2 });
	});

	it("leaves the aim alone when the overlay leaves the centre clear, or does not touch the canvas at all", () => {
		expect(clearStripOffset(canvas, { left: 0, top: 0, right: 300, bottom: 200 }), "a corner overlay doesn't occlude a centred node").toBeNull();
		expect(clearStripOffset(canvas, { left: 1200, top: 0, right: 1400, bottom: 600 }), "an overlay elsewhere on the page").toBeNull();
	});

	it("gives up when the overlay covers the whole canvas, since a clearer place doesn't exist", () => {
		expect(clearStripOffset(canvas, { left: -10, top: -10, right: 1010, bottom: 610 })).toBeNull();
	});
});

describe("PolymorphicCamera.centerOn with an aim offset: the followed node lands in the clear strip", () => {
	/** A live orbit + an identity matrixWorld (camera on +z looking down -z: screen right = +x, screen up = +y). */
	function centreHarness() {
		const target = settableVector(0, 0, 0);
		const position = settableVector(0, 0, 100);
		const camera = { fov: 80, aspect: 1, position, updateProjectionMatrix: () => undefined, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 100, 1] } };
		const deps = {
			camera: () => camera,
			controls: () => ({ target, object: { position }, update: () => undefined }),
			container: () => ({ clientHeight: 600, clientWidth: 1000 }),
			renderer: () => undefined,
			canvas: () => undefined,
			drawnPoints: () => [],
			hasNodes: () => true,
			reframeMode: () => REFRAME.front,
			laneExtent: () => null,
			refreshPickBounds: () => undefined,
			devicePixelRatio: () => 1,
			framed: () => undefined,
		} as unknown as CameraDeps;
		return { cam: new PolymorphicCamera(deps), target, position };
	}

	it("without an offset the node IS the target, as following always centred", () => {
		const { cam, target } = centreHarness();
		cam.centerOn({ x: 5, y: -3, z: 0 });
		expect(target).toMatchObject({ x: 5, y: -3, z: 0 });
	});

	it("with an offset the target is left of the node by world units equal to the offset, so the node projects right of centre", () => {
		const { cam, target, position } = centreHarness();
		cam.centerOn({ x: 0, y: 0, z: 0 }, { dxPx: 100, dyPx: 0 });
		// wpp at the node = 2·dist·tan(fov/2)/viewH = 2·100·tan(40°)/600; the target backs off -x by 100 px of it.
		const wpp = (2 * 100 * Math.tan((40 * Math.PI) / 180)) / 600;
		expect(target.x).toBeCloseTo(-100 * wpp, 6);
		expect(target.y).toBeCloseTo(0, 6);
		expect(position.x, "the camera slides with the target, so direction and distance hold").toBeCloseTo(-100 * wpp, 6);
		expect(position.z).toBeCloseTo(100, 6);
	});
});

describe("coveredTogether, what several overlays cover at once", () => {
	const canvas = { left: 0, top: 0, right: 1000, bottom: 600 };
	const guide = { left: 20, top: 20, right: 700, bottom: 500 };
	const bar = { left: 0, top: 400, right: 1000, bottom: 600 };

	it("boxes every overlay that reaches the canvas, so an aim clears all of them rather than one", () => {
		expect(coveredTogether(canvas, [guide, bar])).toEqual({ left: 0, top: 20, right: 1000, bottom: 600 });
	});

	it("ignores an overlay that never reaches the canvas", () => {
		const elsewhere = { left: 1200, top: 0, right: 1400, bottom: 600 };
		expect(coveredTogether(canvas, [guide, elsewhere])).toEqual(guide);
		expect(coveredTogether(canvas, [elsewhere]), "an overlay off the canvas doesn't cover it").toBeNull();
	});

	it("doesn't cover the canvas when an overlay isn't open, which leaves a framing aiming at the centre", () => {
		expect(coveredTogether(canvas, [])).toBeNull();
	});
});

describe("clearStripOffset, an overlay along the bottom of the canvas", () => {
	const canvas = { left: 0, top: 0, right: 1000, bottom: 600 };

	it("aims above a bar opened past the centre, the only place left to show anything", () => {
		// The actions bar expanded over half the height: the canvas doesn't have clear space right of it or below it, and a node left centred
		// would be under it.
		expect(clearStripOffset(canvas, { left: 0, top: 200, right: 1000, bottom: 600 })).toEqual({ dxPx: 0, dyPx: 300 - (0 + 200) / 2 });
	});

	it("leaves the aim alone while the bar is short of the centre, since a centred node is in the clear", () => {
		expect(clearStripOffset(canvas, { left: 0, top: 400, right: 1000, bottom: 600 })).toBeNull();
	});
});

/** A camera whose orbit, axes and canvas are live: its matrix is derived from where it stands and what it looks at, as three.js
 *  derives a camera's, so a pan reads the camera's own screen axes and a resize changes the height on which the zoom is measured. */
function liveHarness(nodes: XYZ[], view?: { mode: ReframeMode; extent: GanttExtent | null }) {
	const target = settableVector(0, 0, 0);
	const position = settableVector(0, 0, 400);
	const up = settableVector(0, 1, 0);
	const container = { clientWidth: 1000, clientHeight: 700 };
	const unit = (v: XYZ): XYZ => {
		const len = Math.hypot(v.x, v.y, v.z);
		return { x: v.x / len, y: v.y / len, z: v.z / len };
	};
	const cross = (a: XYZ, b: XYZ): XYZ => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
	const camera = {
		fov: 80,
		aspect: container.clientWidth / container.clientHeight,
		position,
		up,
		updateProjectionMatrix: () => undefined,
		get matrixWorld() {
			const z = unit({ x: position.x - target.x, y: position.y - target.y, z: position.z - target.z });
			const x = unit(cross(up, z));
			const y = cross(z, x);
			return { elements: [x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, position.x, position.y, position.z, 1] };
		},
	};
	const framings: { cause: TFramingCause; readerControlled: boolean }[] = [];
	const deps = {
		camera: () => camera,
		controls: () => ({ target, object: { position }, update: () => undefined }),
		container: () => container,
		renderer: () => undefined,
		canvas: () => undefined,
		drawnPoints: () => nodes,
		hasNodes: () => nodes.length > 0,
		reframeMode: () => view?.mode ?? REFRAME.front,
		laneExtent: () => view?.extent ?? null,
		refreshPickBounds: () => undefined,
		devicePixelRatio: () => 1,
		framed: (cause: TFramingCause, readerControlled: boolean) => framings.push({ cause, readerControlled }),
	} as unknown as CameraDeps;
	const cam = new PolymorphicCamera(deps);
	const distance = (): number => Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z);
	return { cam, camera, target, position, container, distance, framings };
}

const SPREAD_OUT: XYZ[] = [
	{ x: -120, y: -60, z: 0 },
	{ x: 110, y: 70, z: 300 },
	{ x: 20, y: -90, z: 150 },
	{ x: -40, y: 80, z: 600 },
];

describe("the gantt view's frame", () => {
	it("aims along x at the lane plane, so time reads across the view", () => {
		const { cam, position, target } = liveHarness(SPREAD_OUT, { mode: REFRAME.gantt, extent: { cy: 0, cz: 0, halfW: 110, halfH: 35 } });
		expect(cam.frame(FRAME.gantt), "the gantt frame applies once its bars are placed").toBe(true);
		expect(Math.abs(position.x - target.x), "the camera stands off along x").toBeGreaterThan(Math.abs(position.z - target.z));
		expect(position.x).toBeLessThan(target.x);
	});

	it("frames a window of the lanes on its centre, wherever the nodes outside it stand", () => {
		const window = { cy: -50, cz: 20, halfW: 110, halfH: 35 };
		const { cam, target } = liveHarness(SPREAD_OUT, { mode: REFRAME.gantt, extent: { ...window, window: true } });
		cam.frame(FRAME.gantt);
		expect({ y: target.y, z: target.z }).toEqual({ y: window.cy, z: window.cz });
		const whole = liveHarness(SPREAD_OUT, { mode: REFRAME.gantt, extent: window });
		whole.cam.frame(FRAME.gantt);
		expect({ y: whole.target.y, z: whole.target.z }, "a frame of every lane takes in the nodes").not.toEqual({ y: window.cy, z: window.cz });
	});
});

describe("the scale the camera draws a point at", () => {
	it("is the same for every point at one depth along the view, as a perspective camera draws them, so a pan doesn't change it", () => {
		const { cam, target } = liveHarness(SPREAD_OUT);
		cam.onContainerResize();
		cam.frame(FRAME.front);
		const centre = cam.worldPerPxAt(target) as number;
		expect(cam.worldPerPxAt({ x: target.x + 500, y: target.y - 300, z: target.z }) as number).toBeCloseTo(centre, 9);
	});
});

describe("what the camera doesn't change on its own", () => {
	it("keeps the zoom a reader sees when the canvas becomes shorter, by narrowing the lens as the height shrinks", () => {
		const { cam, container, target } = liveHarness(SPREAD_OUT);
		cam.onContainerResize();
		cam.frame(FRAME.front);
		const before = cam.worldPerPxAt(target) as number;
		container.clientHeight = 500;
		cam.onContainerResize();
		expect(cam.worldPerPxAt(target) as number).toBeCloseTo(before, 9);
	});

	it("builds the projection from the narrowed lens where the watchdog sized the drawing buffer before the resize was reported", () => {
		const { cam, camera, container } = liveHarness(SPREAD_OUT);
		cam.onContainerResize();
		let projected = camera.fov;
		camera.updateProjectionMatrix = () => {
			projected = camera.fov;
			return undefined;
		};
		container.clientHeight = 500;
		cam.onContainerResize();
		expect(camera.fov, "the lens narrowed").toBeLessThan(80);
		expect(projected).toBe(camera.fov);
	});

	it("keeps the graph fitted through its first load, so a rest after an arrival frames the arrival too", () => {
		const nodes = [...SPREAD_OUT];
		const { cam, position } = liveHarness(nodes);
		cam.keepFitted(false);
		const framed = { ...position };
		nodes.push({ x: 4000, y: 4000, z: 0 });
		cam.keepFitted(false);
		expect(position).not.toMatchObject({ x: framed.x, y: framed.y, z: framed.z });
	});

	it("leaves the camera where it is at a rest after the reader takes it", () => {
		const nodes = [...SPREAD_OUT];
		const { cam, position } = liveHarness(nodes);
		cam.keepFitted(false);
		cam.takeControl();
		const taken = { ...position };
		nodes.push({ x: 4000, y: 4000, z: 0 });
		cam.keepFitted(false);
		expect(position).toMatchObject({ x: taken.x, y: taken.y, z: taken.z });
	});

	it("applies a framing queued before the reader takes the camera as they take it, so the reader's move starts from the chart and the settle after it doesn't undo it", () => {
		const { cam, position, framings } = liveHarness(SPREAD_OUT, { mode: REFRAME.gantt, extent: { cy: 0, cz: 0, halfW: 110, halfH: 35, window: true } });
		cam.queueFrame(FRAME.gantt);
		cam.takeControl();
		expect(position.x, "the camera stands back along the axis the chart is flat on").toBeLessThan(0);
		expect({ y: position.y, z: position.z }).toEqual({ y: 0, z: 0 });
		position.z = 40;
		cam.applyPendingFrame();
		expect(position.z, "the settle leaves the reader's pan").toBe(40);
		expect(framings).toEqual([{ cause: "queued", readerControlled: false }]);
	});

	it("frames the first load as the reader takes the camera before the layout's first rest, and nothing where the scene already framed it", () => {
		const { cam, framings } = liveHarness(SPREAD_OUT);
		cam.takeControl();
		expect(framings).toEqual([{ cause: "queued", readerControlled: false }]);
		cam.takeControl();
		expect(framings).toHaveLength(1);
	});

	it("holds a framing that has nothing to frame yet until the bars are placed, though the reader took the camera", () => {
		const view: { mode: ReframeMode; extent: GanttExtent | null } = { mode: REFRAME.gantt, extent: null };
		const { cam, framings } = liveHarness(SPREAD_OUT, view);
		cam.takeControl();
		expect(framings).toEqual([]);
		view.extent = { cy: 0, cz: 0, halfW: 110, halfH: 35 };
		cam.applyPendingFrame();
		expect(framings).toEqual([{ cause: "queued", readerControlled: true }]);
	});

	it("applies a framing the reader queues after taking the camera, as a fit pressed while the layout moves", () => {
		const { cam, position, framings } = liveHarness(SPREAD_OUT, { mode: REFRAME.gantt, extent: { cy: 0, cz: 0, halfW: 110, halfH: 35 } });
		cam.takeControl();
		position.z = 40;
		cam.queueFrame(FRAME.gantt);
		cam.applyPendingFrame();
		expect(position.z, "the chart is framed again after the reader's pan").not.toBe(40);
		expect(framings.at(-1), "the move states it was queued after a reader took the camera").toEqual({ cause: "queued", readerControlled: true });
	});

	it("leaves the camera with the reader once they open a node, so the first layout's rest doesn't frame under them", () => {
		const { cam, position } = liveHarness(SPREAD_OUT);
		cam.takeControl();
		const before = { ...position };
		cam.keepFitted(false);
		expect(position).toMatchObject({ x: before.x, y: before.y, z: before.z });
	});
});

describe("PolymorphicCamera.syncViewport", () => {
	it("draws at the device's pixel ratio as it changes, as a browser zoom or another screen changes it", () => {
		let ratio = 1;
		const sized: number[][] = [];
		const renderer = { getPixelRatio: () => ratio, setPixelRatio: (r: number) => (ratio = r), setSize: (w: number, h: number) => sized.push([w, h]) };
		const canvas = { width: 400, height: 300 } as HTMLCanvasElement;
		const camera = { aspect: 1, view: null, updateProjectionMatrix: () => undefined, clearViewOffset: () => undefined };
		let device = 1;
		const cam = new PolymorphicCamera({
			camera: () => camera as unknown as ReturnType<CameraDeps["camera"]>,
			controls: () => undefined,
			container: () => ({ clientWidth: 400, clientHeight: 300 }) as HTMLElement,
			renderer: () => renderer,
			canvas: () => canvas,
			drawnPoints: () => [],
			hasNodes: () => false,
			reframeMode: () => REFRAME.front,
			laneExtent: () => null,
			refreshPickBounds: () => undefined,
			draw: () => undefined,
			devicePixelRatio: () => device,
			framed: () => undefined,
		});
		cam.syncViewport();
		expect(sized, "a buffer at the device's ratio isn't sized again").toEqual([]);
		device = 2;
		cam.syncViewport();
		expect(ratio).toBe(device);
		expect(sized).toEqual([[400, 300]]);
	});
});

describe("a view expanded in place", () => {
	/** The canvas of a graph embedded in a pane, and the canvas the same graph has in the whole window, under its head. */
	const INLINE = new DOMRect(618.5, 402.25, 617.5, 258.5);
	const WHOLE = new DOMRect(0, 41.5, 1400, 858.5);
	const SMALLER = new DOMRect(0, 41.5, 1100, 700);
	/** A host narrower than the nodes draw in `INLINE`, so a view fitted to it draws them closer together. */
	const NARROW = new DOMRect(20, 402.25, 60, 258.5);

	/** The scene's camera, a three.js one, over a container that a test gives another box of the page, with the pixel each node draws at. */
	function expanding() {
		let box = INLINE;
		const canvas = { width: 0, height: 0 };
		const camera = new PerspectiveCamera(80, Math.floor(INLINE.width) / Math.floor(INLINE.height), 0.1, 10_000);
		const controls = { target: new Vector3(), object: camera, panSpeed: 1, update: () => camera.lookAt(controls.target.x, controls.target.y, controls.target.z) };
		let drawn = 0;
		const cam = new PolymorphicCamera({
			camera: () => camera as unknown as ReturnType<CameraDeps["camera"]>,
			controls: () => controls as unknown as ReturnType<CameraDeps["controls"]>,
			container: () => ({ clientWidth: Math.floor(box.width), clientHeight: Math.floor(box.height), getBoundingClientRect: () => box }) as HTMLElement,
			renderer: () => ({ getPixelRatio: () => 1, setPixelRatio: () => undefined, setSize: (width, height) => Object.assign(canvas, { width, height }) }),
			canvas: () => canvas as HTMLCanvasElement,
			drawnPoints: () => SPREAD_OUT,
			hasNodes: () => true,
			reframeMode: () => REFRAME.front,
			laneExtent: () => null,
			refreshPickBounds: () => undefined,
			draw: () => void drawn++,
			devicePixelRatio: () => 1,
			framed: () => undefined,
		});
		const give = (next: DOMRect) => (): void => void (box = next);
		const pixels = (): TClientPoint[] => {
			camera.updateMatrixWorld(true);
			return SPREAD_OUT.map(({ x, y, z }) => ndcToClient(new Vector3(x, y, z).project(camera), box));
		};
		const scales = (): (number | null)[] => SPREAD_OUT.map((at) => cam.worldPerPxAt(at));
		cam.onContainerResize();
		cam.frame(FRAME.front);
		return { cam, camera, canvas, controls, give, pixels, scales, draws: () => drawn };
	}

	const expectSame = (now: readonly TClientPoint[], before: readonly TClientPoint[]): void => {
		for (const [at, { x, y }] of now.entries()) {
			const was = itemAt(before, at);
			expect(Math.hypot(x - was.x, y - was.y), `node ${at} at (${x}, ${y}), which drew at (${was.x}, ${was.y})`).toBeLessThan(0.01);
		}
	};

	it("keeps each node at its pixel on the page and at its scale, whatever its depth, as it expands and as it returns", () => {
		const { cam, canvas, give, pixels, scales } = expanding();
		const [at, scale] = [pixels(), scales()];
		cam.expandInPlace(give(WHOLE));
		expect(canvas, "the drawing buffer covers the whole canvas").toEqual({ width: 1400, height: 858 });
		expectSame(pixels(), at);
		expect(scales()).toEqual(scale);
		cam.collapseInPlace(give(INLINE), FRAME.fit);
		expect(canvas).toEqual({ width: 617, height: 258 });
		expectSame(pixels(), at);
		expect(scales()).toEqual(scale);
	});

	it("draws the scene as its drawing buffer takes a size, so the page doesn't show an empty canvas between two frames", () => {
		const { cam, give, draws } = expanding();
		const before = draws();
		cam.expandInPlace(give(WHOLE));
		expect(draws()).toBe(before + 1);
	});

	it("keeps the picture through a resize of the window, a column's settled resize and a rest of the layout", () => {
		const { cam, camera, give, pixels, scales } = expanding();
		const [at, scale] = [pixels(), scales()];
		cam.expandInPlace(give(WHOLE));
		give(SMALLER)();
		camera.aspect = SMALLER.width / SMALLER.height; // as A-Frame's own resize sets it
		cam.onContainerResize();
		cam.keepFitted(false);
		expectSame(pixels(), at);
		expect(scales()).toEqual(scale);
	});

	it("leaves the view to the scene's own fit after it returns, unless the reader moved the camera", () => {
		const fitsAgain = (moves: boolean): boolean => {
			const { cam, give, pixels } = expanding();
			cam.expandInPlace(give(WHOLE));
			if (moves) cam.takeControl();
			cam.collapseInPlace(give(INLINE), FRAME.fit);
			give(NARROW)();
			cam.syncViewport();
			const spread = (): number => Math.max(...pixels().map(({ x }) => x)) - Math.min(...pixels().map(({ x }) => x));
			const kept = spread();
			cam.keepFitted(false);
			return spread() < kept - 1;
		};
		expect([fitsAgain(false), fitsAgain(true)]).toEqual([true, false]);
	});

	it("pans by the pixels the pointer moves over", () => {
		const { cam, controls, give } = expanding();
		cam.expandInPlace(give(WHOLE));
		expect(controls.panSpeed, "the controls divide a drag by the canvas's height").toBeCloseTo(858 / 258, 6);
		cam.collapseInPlace(give(INLINE), FRAME.fit);
		expect(controls.panSpeed).toBe(1);
	});

	it("centres a followed node on the expanded canvas, at the zoom the reader set", () => {
		const { cam, controls, give, pixels, scales } = expanding();
		cam.expandInPlace(give(WHOLE));
		const zoom = cam.worldPerPxAt(controls.target) as number;
		cam.centerOn(itemAt(SPREAD_OUT, 0));
		const { x, y } = itemAt(pixels(), 0);
		expect(x).toBeCloseTo(WHOLE.x + WHOLE.width / 2, 0);
		expect(y).toBeCloseTo(WHOLE.y + WHOLE.height / 2, 0);
		expect(scales()[0]).toBeCloseTo(zoom, 9);
	});

	it("fits the whole canvas where the reader fits it, and is fitted to its host again as it returns", () => {
		const { cam, camera, give, pixels } = expanding();
		const at = pixels();
		cam.expandInPlace(give(WHOLE));
		cam.reframe(FRAME.fit, "fit");
		expect(camera.view?.enabled).toBe(false);
		expect(camera.aspect).toBeCloseTo(1400 / 858, 9);
		const across = pixels().map(({ x }) => x);
		expect((Math.max(...across) + Math.min(...across)) / 2, "the graph is centred on the whole canvas").toBeGreaterThan(WHOLE.width / 3);
		cam.collapseInPlace(give(INLINE), FRAME.fit);
		expect(camera.fov, "the lens is the one the view was made with").toBe(80);
		expectSame(pixels(), at);
	});
});
