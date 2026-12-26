import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { ndcToClient, type TCanvasRect, type TClientPoint } from "../derivations/project.js";
import type { XYZ } from "../domains/graph-types.js";
import { PolymorphicCamera, cameraPoseKeepingPointAtPixel } from "./camera.js";

/** The pixel `camera` draws `at` at on the canvas `rect`, once it stands at `p` and looks at `t`. */
function drawnFrom(camera: PerspectiveCamera, { p, t }: { p: XYZ; t: XYZ }, at: XYZ, rect: TCanvasRect): TClientPoint {
	camera.position.set(p.x, p.y, p.z);
	camera.lookAt(t.x, t.y, t.z);
	camera.updateMatrixWorld(true);
	return ndcToClient(new Vector3(at.x, at.y, at.z).project(camera), rect);
}
const UPS = { front: [0, 1, 0], gantt: [0, 1, 0], sequence: [0, 0, -1] } as const;
const AIMS = Object.keys(UPS) as (keyof typeof UPS)[];
const HELD_AT = { x: -79.4, y: 43.7, z: 12 };

describe("cameraPoseKeepingPointAtPixel", () => {
	const camera = (aspect: number) => new PerspectiveCamera(50, aspect, 0.1, 10_000);
	const expanded = camera(620 / 340);
	expanded.setViewOffset(620, 340, -310, -240, 1280, 720);
	it.each([
		["the picture fills the canvas", camera(800 / 600), { left: 120, top: 60, width: 800, height: 600 }, { x: 410, y: 275 }],
		[
			"the canvas is a part of a pixel wider than the picture, and the point is far outside it",
			camera(800 / 600),
			{ left: 120, top: 60, width: 800.5, height: 600 },
			{ x: 9000, y: -4000 },
		],
		["the view is expanded in place, so its camera draws more of the same picture", expanded, { left: 0, top: 0, width: 1280, height: 720 }, { x: 200, y: 650 }],
	])("keeps a point at its pixel in every aim where %s", (_name, drawn, rect, targetPx) => {
		for (const aim of AIMS) {
			const pose = cameraPoseKeepingPointAtPixel(HELD_AT, targetPx, rect, drawn.projectionMatrix.elements, 320, aim);
			const [x, y, z] = UPS[aim];
			drawn.up.set(x, y, z);
			const at = drawnFrom(drawn, pose, HELD_AT, rect);
			expect(Math.hypot(at.x - targetPx.x, at.y - targetPx.y), aim).toBeLessThan(1e-6);
		}
	});

	it("takes the container's size before it holds a point, after a resize", () => {
		const rect = { left: 40, top: 20, width: 600, height: 400 };
		const container = { clientWidth: 600, clientHeight: 400, getBoundingClientRect: () => rect };
		const canvas = { width: 800, height: 600, getBoundingClientRect: () => rect };
		const setSize = vi.fn((w: number, h: number) => void Object.assign(canvas, { width: w, height: h }));
		const cam = camera(800 / 600);
		cam.position.set(0, 0, 300);
		const target = new Vector3();
		const controller = new PolymorphicCamera({
			camera: () => cam as never,
			controls: () => ({ target, object: cam, update: vi.fn() }) as never,
			container: () => container as unknown as HTMLElement,
			renderer: () => ({ setSize, getPixelRatio: () => 1, setPixelRatio: vi.fn() }),
			canvas: () => canvas as unknown as HTMLCanvasElement,
			drawnPoints: () => [],
			hasNodes: () => true,
			reframeMode: () => "front",
			laneExtent: () => null,
			refreshPickBounds: vi.fn(),
			draw: vi.fn(),
			devicePixelRatio: () => 1,
			framed: vi.fn(),
		});

		const targetPx = { x: 280, y: 190 };
		expect(controller.frameHoldingPointAtPixel(HELD_AT, targetPx, "front")).toBe(true);
		expect(setSize).toHaveBeenCalledWith(600, 400, false);
		expect(cam.aspect).toBeCloseTo(1.5, 6);
		const at = drawnFrom(cam, { p: cam.position, t: target }, HELD_AT, rect);
		expect(Math.hypot(at.x - targetPx.x, at.y - targetPx.y)).toBeLessThan(1e-6);
	});
});
