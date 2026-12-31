import { describe, expect, it } from "vitest";
import { arcRoute, edgeShape, freeRoute, laneEdgeEnds, laneElbow, laneRoute, rowRoute } from "./edge-route.js";
import { GANTT_ROW_H } from "./gantt-layout.js";

describe("an edge's route", () => {
	it("in a lane view, leaves the end of its source's bar and reaches the start of its target's bar where the target follows", () => {
		const source = { x: 0, y: 10, z: 100, halfLength: 20 };
		const target = { x: 0, y: -5, z: 200, halfLength: 30 };
		expect(laneEdgeEnds(source, target)).toEqual({ start: { x: 0, y: 10, z: 120 }, end: { x: 0, y: -5, z: 170 }, along: 1 });
	});

	it("in a lane view, leaves the start of its source's bar and reaches the end of its target's bar where the target precedes, as a prerequisite does", () => {
		const source = { x: 0, y: 10, z: 200, halfLength: 30 };
		const target = { x: 0, y: -5, z: 100, halfLength: 20 };
		expect(laneEdgeEnds(source, target)).toEqual({ start: { x: 0, y: 10, z: 170 }, end: { x: 0, y: -5, z: 120 }, along: -1 });
	});

	it("in a lane view, runs as an elbow across the rows in the gap along time between its marks", () => {
		expect(laneElbow({ start: { x: 0, y: 10, z: 0 }, end: { x: 0, y: -4, z: 40 }, along: 1 })).toEqual({
			kind: "elbow",
			corners: [
				{ x: 0, y: 10, z: 4 },
				{ x: 0, y: -4, z: 4 },
			],
		});
		expect(laneElbow({ start: { x: 0, y: 10, z: 40 }, end: { x: 0, y: -4, z: 0 }, along: -1 }), "toward a target that precedes").toEqual({
			kind: "elbow",
			corners: [
				{ x: 0, y: 10, z: 36 },
				{ x: 0, y: -4, z: 36 },
			],
		});
	});

	it("in a lane view, crosses back in the gap between the rows where the marks overlap in time", () => {
		expect(laneElbow({ start: { x: 0, y: 10, z: 20 }, end: { x: 0, y: -4, z: 0 }, along: 1 })).toEqual({
			kind: "elbow",
			corners: [
				{ x: 0, y: 10, z: 24 },
				{ x: 0, y: 3, z: 24 },
				{ x: 0, y: 3, z: -4 },
				{ x: 0, y: -4, z: -4 },
			],
		});
		expect(laneElbow({ start: { x: 0, y: 10, z: 20 }, end: { x: 0, y: 10, z: 0 }, along: 1 }), "below a row both share").toMatchObject({
			corners: [{ y: 10 }, { y: 10 - GANTT_ROW_H / 2 }, { y: 10 - GANTT_ROW_H / 2 }, { y: 10 }],
		});
	});

	it("points its arrowhead at the target's side in a lane view, and past the middle in a free view, whose line ends under the mark", () => {
		const [start, end] = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: -4, z: 40 },
		];
		expect(laneRoute({ ...start, halfLength: 0 }, { ...end, halfLength: 0 })).toMatchObject({ start, end, shape: { kind: "elbow" }, arrowAt: 1 });
		const free = freeRoute(start, end, 0);
		expect(free).toMatchObject({ start, end, shape: { kind: "line" } });
		expect(free.arrowAt).toBeGreaterThan(0.5);
		expect(free.arrowAt).toBeLessThan(1);
	});

	it("runs a message straight to the target's lane at the row it was sent in, wherever the target's own mark stands", () => {
		expect(rowRoute({ x: 0, y: 10, z: 24 }, { x: 0, y: -60, z: 200 })).toEqual({
			start: { x: 0, y: 10, z: 24 },
			end: { x: 0, y: -60, z: 24 },
			shape: { kind: "line" },
			arrowAt: 1,
		});
	});

	it("is straight without curvature", () => {
		expect(edgeShape({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0)).toEqual({ kind: "line" });
	});

	it("bends off its midpoint at a right angle to the line, by its curvature times its length", () => {
		expect(edgeShape({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0.25)).toEqual({ kind: "bend", control: { x: 5, y: -2.5, z: 0 } });
		expect(edgeShape({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }, 0.25), "a line along z bends in the y/z plane's normal").toEqual({
			kind: "bend",
			control: { x: -2.5, y: 0, z: 5 },
		});
	});

	it("loops where its two ends are one point", () => {
		expect(edgeShape({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }, 0.25)).toMatchObject({ kind: "loop" });
	});
});

describe("an arc between two marks of a tree that grows to the right", () => {
	const at = (x: number, y: number) => ({ x, y, z: 0 });
	const arc = (end: ReturnType<typeof at>) => arcRoute(at(0, 0), end, { x: 1, y: 0 }, { start: 10, end: 5 });
	const sides = ({ start, end }: ReturnType<typeof arc>) => [start.x, end.x];

	it("joins the sides that face each other where one mark stands past the other", () => {
		expect(sides(arc(at(100, 40)))).toEqual([10, 95]);
		expect(sides(arc(at(-100, 40)))).toEqual([-10, -95]);
	});

	it("leaves and enters on the right where they stand one above the other, and bends clear of what is between them", () => {
		const { shape, ...route } = arc(at(2, 100));
		expect(sides({ shape, ...route })).toEqual([10, 7]);
		expect(shape.kind === "loop" && shape.controls.every(({ x }) => x > 40)).toBe(true);
	});
});
