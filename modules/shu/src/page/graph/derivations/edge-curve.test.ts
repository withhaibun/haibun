import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { TEdgeShape, XYZ } from "../domains/graph-types.js";
import { EdgeCurve, type TReachingRay } from "./edge-curve.js";
import { edgeShape } from "./edge-route.js";

const at = (x: number, y: number, z = 0): XYZ => ({ x, y, z });
const curve = (start: XYZ, end: XYZ, shape: TEdgeShape): EdgeCurve => new EdgeCurve({ start, end, shape, arrowAt: 1 });
const vector = ({ x, y, z }: XYZ) => new THREE.Vector3(x, y, z);
const near = (a: XYZ, b: XYZ, within: number) => expect(vector(a).distanceTo(vector(b))).toBeLessThan(within);

describe("an edge's curve", () => {
	it("runs where three.js's own curves of the same points run: a bend, a loop and an elbow", () => {
		const [start, end] = [at(0, 0), at(40, 30, 12)];
		const bend = edgeShape(start, end, 0.25);
		if (bend.kind !== "bend") throw new Error("a curvature bends the edge");
		const drawn = curve(start, end, bend);
		const theirs = new THREE.QuadraticBezierCurve3(vector(start), vector(bend.control), vector(end));
		expect(drawn.getLength()).toBeCloseTo(theirs.getLength(), 0);
		for (const u of [0, 0.25, 0.5, 0.9, 1]) near(drawn.getPoint(u), theirs.getPointAt(u), 0.1);
		const loop = edgeShape(start, start, 0.25);
		if (loop.kind !== "loop") throw new Error("an edge to its own node is a loop");
		const around = new THREE.CubicBezierCurve3(vector(start), vector(loop.controls[0]), vector(loop.controls[1]), vector(start));
		for (const u of [0, 0.5, 1]) near(curve(start, start, loop).getPoint(u), around.getPointAt(u), 0.1);
		const elbow = curve(at(0, 0), at(10, 10), { kind: "elbow", corners: [at(10, 0)] });
		expect([elbow.getLength(), elbow.getPoint(0.25), elbow.getPoint(0.75)]).toEqual([20, at(5, 0), at(10, 5)]);
	});

	it("has a length of nothing, and its point, where its ends are one", () => {
		const none = curve(at(3, 4), at(3, 4), { kind: "line" });
		expect([none.getLength(), none.getPoint(0.5)]).toEqual([0, at(3, 4)]);
	});

	const down = (x: number, y: number, reach = 0): TReachingRay => ({ origin: at(x, y, 100), along: at(0, 0, -1), reach });
	it("is passed by a ray through its line, as wide as it is drawn or as far as the ray reaches there, and by none beside it or behind the ray", () => {
		const line = curve(at(0, 0), at(40, 0), { kind: "line" });
		expect(line.passedAt(down(20, 0.4), 1)).toBeCloseTo(100);
		expect(line.passedAt(down(20, 0.6), 1)).toBeUndefined();
		expect(line.passedAt(down(20, 0.6, 0.01), 1), "one hundredth of the way, a hundred away").toBeCloseTo(100);
		expect(line.passedAt(down(41, 0), 1)).toBeUndefined();
		expect(line.passedAt({ origin: at(20, 0, 100), along: at(0, 0, 1), reach: 0 }, 1)).toBeUndefined();
	});

	it("is passed on the bend and not on the straight line between its ends", () => {
		const [start, end] = [at(0, 0), at(40, 0)];
		const bent = curve(start, end, edgeShape(start, end, 0.25));
		const middle = bent.getPoint(0.5);
		expect(bent.passedAt(down(middle.x, middle.y), 0.5)).toBeCloseTo(100);
		expect(bent.passedAt(down(20, 0), 0.5)).toBeUndefined();
	});
});
