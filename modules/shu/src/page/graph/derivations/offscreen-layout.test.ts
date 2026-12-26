import { describe, expect, it } from "vitest";
import {
	MAX_MARKED,
	neighbourhoodOf,
	OFFSCREEN_CHIP_HEIGHT,
	OFFSCREEN_MARGIN,
	offscreenChipWidth,
	offscreenScale,
	placeOffscreen,
	type TOffscreenObject,
	type TOffscreenPlaced,
	type TOffscreenView,
} from "./offscreen-layout.js";
import type { FGLink, FGNode, XYZ } from "../domains/graph-types.js";

const RECORD: FGNode & XYZ = { id: "c0", name: "Record", type: "Email", x: 100, y: 50, z: 200 };
const at = (id: string, x: number, y: number, z = 200): FGNode & XYZ => ({ id, name: `Object ${id}`, type: "Item", x, y, z });
const joined = (...nodes: Array<FGNode & XYZ>): TOffscreenObject[] =>
	nodes.map((node) => ({ node, joined: { link: { source: "c0", target: node.id, predicate: "rel" }, direction: "out" } }));
/** A camera that looks down z at (100, 50): 200 world units from there reach the picture's edge. */
const VIEW: TOffscreenView = {
	basis: { right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } },
	project: (p) => ({ x: (p.x - 100) / 200, y: (p.y - 50) / 200, inFront: true }),
	shows: (id) => id.startsWith("vis"),
	half: { width: 200, height: 200 },
	covers: [],
	unit: 1,
};
/** How far a sum of a chip's place and its half may be from its exact value. */
const ROUNDING = 1e-9;
/** The sides of the chip that `placed` is marked with, as shares of the picture's half extents. */
const sidesOf = ({ node, pos, scale }: TOffscreenPlaced, unit = 1) => {
	const [{ x, y }, w, h] = [VIEW.project(pos), (offscreenChipWidth(node.name) * unit * scale) / 400, (OFFSCREEN_CHIP_HEIGHT * unit * scale) / 400];
	return { left: x - w, right: x + w, bottom: y - h, top: y + h };
};

describe("neighbourhoodOf", () => {
	const nodeMap = new Map<string, FGNode>([RECORD, at("n1", 200, 150), at("n2", -50, -20)].map((n) => [n.id, n]));

	it("reads each neighbour once, by the direction of its first link", () => {
		const links: FGLink[] = [
			{ source: "c0", target: "n1", predicate: "sender" },
			{ source: "n2", target: "c0", predicate: "about" },
			{ source: "n1", target: "c0", predicate: "replyTo" },
		];
		const objects = neighbourhoodOf("c0", nodeMap, links);
		expect(objects.map(({ node, joined: { direction } }) => [node.id, direction])).toEqual([
			["n1", "out"],
			["n2", "in"],
		]);
	});
});

describe("placeOffscreen", () => {
	it("doesn't mark an object inside the picture", () => {
		expect(placeOffscreen(RECORD, joined(at("vis1", 110, 60), at("vis2", 90, 40)), VIEW)).toEqual({ placed: [], more: 0 });
	});

	it("marks the first MAX_MARKED objects outside the picture and counts the rest of those", () => {
		const [inside, beyond] = [Array.from({ length: 3 }, (_, i) => at(`vis${i}`, 110, 60)), Array.from({ length: MAX_MARKED + 2 }, (_, i) => at(`far${i}`, 900 + i, 60))];
		const { placed, more } = placeOffscreen(RECORD, joined(...inside, ...beyond), VIEW);
		expect([placed.map(({ node }) => node.id), more]).toEqual([beyond.slice(0, MAX_MARKED).map(({ id }) => id), 2]);
	});

	it("marks a joined object within the margin, on its link's curve, with a spoke from the record", () => {
		const [far] = placeOffscreen(RECORD, joined(at("far1", 900, 650)), VIEW).placed;
		if (far?.spoke === undefined) throw new Error("the object isn't marked with a spoke");
		const ndc = VIEW.project(far.pos);
		expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y))).toBeLessThanOrEqual(OFFSCREEN_MARGIN);
		expect(far.spoke.points[0]).toEqual({ x: 100, y: 50, z: 200 });
		expect(far.spoke.points.at(-1)).toEqual(far.pos);
	});

	it.each([
		["right", at("east", 900, 50), { x: OFFSCREEN_MARGIN, y: 0 }],
		["left", at("west", -700, 50), { x: -OFFSCREEN_MARGIN, y: 0 }],
		["above", at("north", 100, 900), { x: 0, y: OFFSCREEN_MARGIN }],
	])("marks an object that stands alone at the edge on its side of the picture, without a spoke: %s", (_side, node, { x, y }) => {
		const [mark] = placeOffscreen({ x: 100, y: 50, z: 200 }, [{ node }], VIEW).placed;
		if (mark === undefined) throw new Error("the object isn't marked");
		expect(mark.spoke).toBeUndefined();
		expect(Math.sign(Math.round(VIEW.project(mark.pos).x * 100))).toBe(Math.sign(x));
		expect(VIEW.project(mark.pos).y).toBeCloseTo(y);
	});

	it("marks a farther object smaller, joined or alone, and none below the scale at which its text can be read", () => {
		const row = [at("near", 320, 50), at("far", 1200, 50), at("farthest", 90_000, 50)];
		for (const objects of [joined(...row), row.map((node) => ({ node }))]) {
			const [near, far, farthest] = placeOffscreen(RECORD, objects, VIEW).placed.map(({ scale }) => scale);
			if (near === undefined || far === undefined || farthest === undefined) throw new Error("an object isn't marked");
			expect([near > far, far > farthest, farthest >= 1]).toEqual([true, true, true]);
		}
		expect(offscreenScale(0, VIEW.half), "an object behind the camera, in the middle of the picture").toBe(offscreenScale(Math.hypot(200, 200), VIEW.half));
	});

	it("marks the object at the edge where the record it is joined to is itself near that edge", () => {
		const record = { ...RECORD, x: 285 };
		const [mark] = placeOffscreen(record, joined(at("beyond", 5000, 50)), VIEW).placed;
		if (mark === undefined) throw new Error("the object isn't marked");
		expect(sidesOf(mark).right).toBeLessThanOrEqual(1);
	});

	it("draws the spoke and its predicate inside the picture where the link leaves the picture close to the record", () => {
		const [mark] = placeOffscreen(RECORD, joined(at("distant", 9000, 50)), VIEW).placed;
		if (mark?.spoke === undefined) throw new Error("the object isn't marked with a spoke");
		for (const point of [mark.spoke.predicatePos, ...mark.spoke.points]) expect(Math.max(...[VIEW.project(point).x, VIEW.project(point).y].map(Math.abs))).toBeLessThanOrEqual(1);
	});

	it("marks an object straight behind the record at a finite point", () => {
		const [behind] = placeOffscreen(RECORD, joined(at("behind", 100, 50, -900)), { ...VIEW, project: (p) => ({ ...VIEW.project(p), inFront: p.z > 0 }) }).placed;
		expect([behind?.pos.x, behind?.pos.y, behind?.pos.z].every(Number.isFinite)).toBe(true);
	});

	it("keeps every chip clear of what covers a corner of the picture, and inside the picture", () => {
		// The cover takes the bottom left corner: 120 by 40 world units of the picture's 400 by 400.
		const cover = { sx: -140, sy: -180, w: 120, h: 40 };
		const crowd = Array.from({ length: 4 }, (_, i) => at(`corner-${i}`, -2000 + i, -1900 + i));
		const marks = placeOffscreen(RECORD, joined(...crowd), { ...VIEW, covers: [cover] }).placed.map((mark) => sidesOf(mark));
		expect(marks).toHaveLength(4);
		for (const { left, right, bottom, top } of marks) {
			expect(Math.max(-left, right, -bottom, top)).toBeLessThanOrEqual(1);
			expect(left >= -0.4 || bottom >= -0.8, "beside the cover or above it").toBe(true);
		}
	});

	it.each([1, 2.5])("draws every chip whole inside the picture and clear of the others, all toward one corner, at %s world units to a chip's", (unit) => {
		const crowd = Array.from({ length: MAX_MARKED }, (_, i) => at(`crowded-object-${i}`, 1000 + i, 900 + i));
		const boxes = placeOffscreen(RECORD, joined(...crowd), { ...VIEW, unit }).placed.map((mark) => sidesOf(mark, unit));
		expect(boxes).toHaveLength(MAX_MARKED);
		for (const { left, right, bottom, top } of boxes) expect(Math.max(-left, right, -bottom, top)).toBeLessThanOrEqual(1 + ROUNDING);
		const overlapping = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top));
		expect(overlapping).toEqual([]);
	});
});
