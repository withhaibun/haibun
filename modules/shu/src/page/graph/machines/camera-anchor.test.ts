import { describe, expect, it } from "vitest";
import { cameraPoseKeepingPointAtPixel } from "./camera.js";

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
});
