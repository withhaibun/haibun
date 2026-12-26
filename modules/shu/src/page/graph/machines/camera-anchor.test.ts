import { describe, expect, it, vi } from "vitest";
import { PolymorphicCamera, cameraPoseKeepingPointAtPixel } from "./camera.js";

function projectWithAim(
	worldPt: { x: number; y: number; z: number },
	pose: { p: { x: number; y: number; z: number }; t: { x: number; y: number; z: number } },
	rect: { left: number; top: number; width: number; height: number },
	fovDeg: number,
	aim: "front" | "gantt" | "sequence",
): { x: number; y: number } {
	const dir = aim === "front" ? { x: 0, y: 0, z: 1 } : { x: -1, y: 0, z: 0 };
	const up = aim === "sequence" ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 };
	const right = { x: up.y * dir.z - up.z * dir.y, y: up.z * dir.x - up.x * dir.z, z: up.x * dir.y - up.y * dir.x };
	const dx = worldPt.x - pose.t.x;
	const dy = worldPt.y - pose.t.y;
	const dz = worldPt.z - pose.t.z;
	const depth = (pose.p.x - worldPt.x) * dir.x + (pose.p.y - worldPt.y) * dir.y + (pose.p.z - worldPt.z) * dir.z;
	const halfH = depth * Math.tan((fovDeg * Math.PI) / 360);
	const halfW = halfH * (rect.width / rect.height);
	const ndcX = (dx * right.x + dy * right.y + dz * right.z) / halfW;
	const ndcY = (dx * up.x + dy * up.y + dz * up.z) / halfH;
	return { x: rect.left + ((ndcX + 1) / 2) * rect.width, y: rect.top + ((1 - ndcY) / 2) * rect.height };
}

describe("cameraPoseKeepingPointAtPixel", () => {
	it("locks a world point to the exact client pixel across front, gantt, and sequence aims", () => {
		const rect = { left: 120, top: 60, width: 800, height: 600 };
		const targetPx = { x: 410, y: 275 };
		const worldPt = { x: -79.4, y: 43.7, z: 12 };
		for (const aim of ["front", "gantt", "sequence"] as const) {
			const pose = cameraPoseKeepingPointAtPixel(worldPt, targetPx, rect, 50, 320, aim);
			const projected = projectWithAim(worldPt, pose, rect, 50, aim);
			expect(projected.x).toBeCloseTo(targetPx.x, 4);
			expect(projected.y).toBeCloseTo(targetPx.y, 4);
		}
	});

	it("syncs viewport aspect and projection matrix before framing a held point after a container resize", () => {
		const container = { clientWidth: 600, clientHeight: 400, getBoundingClientRect: () => ({ left: 40, top: 20, width: 600, height: 400 }) };
		const canvas = { width: 800, height: 600, getBoundingClientRect: () => ({ left: 40, top: 20, width: 600, height: 400 }) };
		const setSize = vi.fn((w: number, h: number) => {
			canvas.width = w;
			canvas.height = h;
		});
		const updateProjectionMatrix = vi.fn();
		const cam = {
			aspect: 800 / 600,
			fov: 50,
			up: {
				x: 0,
				y: 1,
				z: 0,
				set(x: number, y: number, z: number) {
					this.x = x;
					this.y = y;
					this.z = z;
				},
			},
			updateProjectionMatrix,
			view: null,
			setViewOffset: vi.fn(),
			clearViewOffset: vi.fn(),
		};
		const makeVec = (x: number, y: number, z: number) => ({
			x,
			y,
			z,
			set(nx: number, ny: number, nz: number) {
				this.x = nx;
				this.y = ny;
				this.z = nz;
			},
		});
		const target = makeVec(0, 0, 0);
		const position = makeVec(0, 0, 300);
		const controls = { target, object: { position }, update: vi.fn() };
		const renderer = { setSize, getPixelRatio: () => 1, setPixelRatio: vi.fn() };

		const controller = new PolymorphicCamera({
			camera: () => cam,
			controls: () => controls as never,
			container: () => container as unknown as HTMLElement,
			renderer: () => renderer,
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

		const worldPt = { x: -45, y: 30, z: 10 };
		const targetPx = { x: 280, y: 190 };
		expect(controller.frameHoldingPointAtPixel(worldPt, targetPx, "front")).toBe(true);
		expect(setSize).toHaveBeenCalledWith(600, 400, false);
		expect(cam.aspect).toBeCloseTo(1.5, 6);
		expect(updateProjectionMatrix).toHaveBeenCalled();

		const projected = projectWithAim(worldPt, { p: position, t: target }, canvas.getBoundingClientRect(), cam.fov, "front");
		expect(Math.hypot(projected.x - targetPx.x, projected.y - targetPx.y)).toBeLessThan(0.5);
	});
});
