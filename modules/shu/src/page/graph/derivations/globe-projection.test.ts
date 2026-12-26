import { describe, expect, it } from "vitest";
import { cellKeyOf } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import {
	applyQuaternion,
	collectGlobeGeoJsonSegments,
	DEFAULT_GLOBE_RADIUS,
	globeCellColumnTransform,
	globeGraticuleSegments,
	globeGreatCircleArcSegments,
	latLonToSphere,
	quaternionFacingLatLon,
	quaternionFromUpTo,
} from "./globe-projection.js";
import { coastline } from "./world-lines.js";

describe("globe-projection", () => {
	it("places WGS84 points on the sphere radius across hemispheres and the antimeridian", () => {
		for (const [lat, lon] of [
			[0, 0],
			[43.6532, -79.3832],
			[48.8566, 2.3522],
			[-33.8688, 151.2093],
			[35.6762, 139.6503],
			[-17.7134, 178.065],
			[64.1466, -179.5],
		] as const) {
			const p = latLonToSphere(lat, lon, DEFAULT_GLOBE_RADIUS);
			expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(DEFAULT_GLOBE_RADIUS, 6);
		}
		expect(latLonToSphere(90, 0, DEFAULT_GLOBE_RADIUS).y).toBeCloseTo(DEFAULT_GLOBE_RADIUS, 6);
		expect(latLonToSphere(-90, 0, DEFAULT_GLOBE_RADIUS).y).toBeCloseTo(-DEFAULT_GLOBE_RADIUS, 6);
		expect(latLonToSphere(0, 0, DEFAULT_GLOBE_RADIUS).z).toBeCloseTo(DEFAULT_GLOBE_RADIUS, 6);
	});

	it("rotates any held record to face +z with north upright", () => {
		for (const [lat, lon] of [
			[43.6532, -79.3832],
			[-33.8688, 151.2093],
			[35.6762, 139.6503],
			[10, 179.2],
			[-10, -179.2],
		] as const) {
			const q = quaternionFacingLatLon(lat, lon);
			const rotated = applyQuaternion(q, latLonToSphere(lat, lon, DEFAULT_GLOBE_RADIUS));
			expect(rotated.x).toBeCloseTo(0, 5);
			expect(rotated.y).toBeCloseTo(0, 5);
			expect(rotated.z).toBeCloseTo(DEFAULT_GLOBE_RADIUS, 5);
			const north = applyQuaternion(q, latLonToSphere(90, 0, 1));
			expect(north.y).toBeGreaterThan(0);
		}
	});

	it("aligns +y onto radial normals including the exact south pole", () => {
		for (const dir of [
			{ x: 0, y: 1, z: 0 },
			{ x: 0, y: -1, z: 0 },
			{ x: 1, y: 0, z: 0 },
			{ x: 0, y: 0, z: 1 },
			{ x: 0.6, y: 0.8, z: 0 },
		]) {
			const q = quaternionFromUpTo(dir);
			const out = applyQuaternion(q, { x: 0, y: 1, z: 0 });
			expect(out.x).toBeCloseTo(dir.x, 5);
			expect(out.y).toBeCloseTo(dir.y, 5);
			expect(out.z).toBeCloseTo(dir.z, 5);
		}
	});

	it("routes great-circle arcs the short way across the 180th meridian", () => {
		const pts = globeGreatCircleArcSegments(0, 175, 0, -175, 100, 20);
		expect(pts.length).toBe(20 * 6);
		for (let i = 0; i < pts.length; i += 3) {
			const z = pts[i + 2] ?? 0;
			// Both endpoints lie near (0, 0, -100); the short arc stays in the negative-z hemisphere.
			expect(z).toBeLessThan(-95);
		}
	});

	it("lifts an arc's midpoint by how far apart its ends are, so two records at one place have no arc above it", () => {
		const highest = (toLon: number): number => {
			const pts = globeGreatCircleArcSegments(0, 0, 0, toLon, 100, 20, 0.25);
			return Math.max(...Array.from({ length: pts.length / 3 }, (_, at) => Math.hypot(...pts.slice(at * 3, at * 3 + 3))));
		};
		expect(highest(0)).toBeCloseTo(100, 6);
		expect(highest(60)).toBeCloseTo(112.5, 6);
		expect(highest(180)).toBeCloseTo(125, 6);
	});

	it("projects the coastline and graticule as finite spherical line segments", () => {
		const borders = collectGlobeGeoJsonSegments(coastline(), 100.1);
		const grat = globeGraticuleSegments(100);
		expect(borders.length).toBeGreaterThan(1000);
		expect(grat.length).toBeGreaterThan(100);
		expect(borders.length % 6).toBe(0);
		expect(grat.length % 6).toBe(0);
		for (let i = 0; i < 600; i += 3) {
			const r = Math.hypot(borders[i] ?? 0, borders[i + 1] ?? 0, borders[i + 2] ?? 0);
			expect(r).toBeCloseTo(100.1, 2);
		}
	});

	it("subdivides long region/box edges so every point stays on the sphere surface", () => {
		const widePolygon = {
			type: "Polygon" as const,
			coordinates: [
				[
					[0, 0],
					[60, 0],
					[60, 30],
					[0, 30],
					[0, 0],
				],
			],
		};
		const segments = collectGlobeGeoJsonSegments(widePolygon, 100);
		// 4 long edges (each >= 30°) must subdivide well beyond 4 line segments (4 * 6 = 24 floats).
		expect(segments.length).toBeGreaterThan(24 * 4);
		for (let i = 0; i < segments.length; i += 3) {
			const r = Math.hypot(segments[i] ?? 0, segments[i + 1] ?? 0, segments[i + 2] ?? 0);
			expect(r).toBeCloseTo(100, 4);
		}
	});

	it("computes radial cell columns outside the sphere surface", () => {
		const cell = cellKeyOf(43.6532, -79.3832).slice(0, 3);
		const low = globeCellColumnTransform(cell, 5, 100, 100);
		const high = globeCellColumnTransform(cell, 100, 100, 100);
		expect(high.scale.y).toBeGreaterThan(low.scale.y);
		expect(Math.hypot(high.position.x, high.position.y, high.position.z)).toBeGreaterThan(100);
	});
});
