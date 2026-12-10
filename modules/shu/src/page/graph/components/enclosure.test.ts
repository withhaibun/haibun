import { describe, expect, it } from "vitest";
import { titleCorner } from "./enclosure.js";

const box = { cx: 10, cy: 20, cz: 30, sx: 4, sy: 6, sz: 8 };

describe("a group box's title", () => {
	it("stands at the box's upper left as a camera facing the layout plane shows it", () => {
		expect(titleCorner(box)).toEqual({ x: 8, y: 23, z: 30 });
	});

	it("stands at the start of the time axis, the screen's left, as a lane view's camera shows it", () => {
		expect(titleCorner(box, { right: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } })).toEqual({ x: 10, y: 23, z: 26 });
	});
});
