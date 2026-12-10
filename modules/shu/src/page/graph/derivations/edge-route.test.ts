import { describe, expect, it } from "vitest";
import { arrowAt, edgeShape, laneEdgeEnds, laneElbow } from "./edge-route.js";
import { GANTT_ROW_H } from "./gantt-layout.js";

describe("an edge's route", () => {
	it("in a lane view, leaves the end of its source's bar and reaches the start of its target's bar", () => {
		const source = { x: 0, y: 10, z: 100, halfLength: 20 };
		const target = { x: 0, y: -5, z: 200, halfLength: 30 };
		expect(laneEdgeEnds(source, target)).toEqual({ start: { x: 0, y: 10, z: 120 }, end: { x: 0, y: -5, z: 170 } });
	});

	it("in a lane view, runs as an elbow out of the source's end, across to the target's row, and into the target's start", () => {
		expect(laneElbow({ x: 0, y: 10, z: 0 }, { x: 0, y: -4, z: 40 })).toEqual({
			kind: "elbow",
			corners: [
				{ x: 0, y: 10, z: 4 },
				{ x: 0, y: -4, z: 4 },
			],
		});
	});

	it("in a lane view, crosses back in the gap between the rows where the target starts before the source's run ends", () => {
		expect(laneElbow({ x: 0, y: 10, z: 20 }, { x: 0, y: -4, z: 0 })).toEqual({
			kind: "elbow",
			corners: [
				{ x: 0, y: 10, z: 24 },
				{ x: 0, y: 3, z: 24 },
				{ x: 0, y: 3, z: -4 },
				{ x: 0, y: -4, z: -4 },
			],
		});
		expect(laneElbow({ x: 0, y: 10, z: 20 }, { x: 0, y: 10, z: 0 }), "below a row both share").toMatchObject({
			corners: [{ y: 10 }, { y: 10 - GANTT_ROW_H / 2 }, { y: 10 - GANTT_ROW_H / 2 }, { y: 10 }],
		});
	});

	it("points its arrowhead at the target's start in a lane view, and past the middle in a free view", () => {
		expect(arrowAt(true)).toBe(1);
		expect(arrowAt(false)).toBeGreaterThan(0.5);
		expect(arrowAt(false)).toBeLessThan(1);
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
