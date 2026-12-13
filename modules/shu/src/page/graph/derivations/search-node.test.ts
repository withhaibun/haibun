import { describe, expect, it } from "vitest";
import { SEARCH_LINK_PREDICATE, SEARCH_NODE_ID, SEARCH_NODE_TYPE, searchNodeOf, type TChipBox, type TDrawnMark, type TSearchScreen } from "./search-node.js";
import { centredExtent } from "./grouping.js";
import type { FGNode, XYZ } from "../domains/graph-types.js";

const record = (id: string, x: number, y = 0, z = 100): FGNode => ({ id, name: `Node ${id}`, type: "Person", x, y, z });
const MAP = new Map<string, FGNode>([record("trail-a", 0), record("trail-b", 40), record("dock-c", 900)].map((n) => [n.id, n]));
const settling = (id: string): FGNode => ({ id, name: `Node ${id}`, type: "Person" });
const CANVAS = { left: 0, top: 0, width: 1000, height: 700 };
/** What a mark draws about its place, and what the search's chip draws: world units, of which one is one pixel on the screens below. */
const HALF = { rx: 5, ry: 3, rz: 0 };
const CHIP = { width: 20, height: 4 };

/** A camera facing a graph's layout plane: its right and up are the world's x and y. It draws one world unit as one pixel, a point
 *  at its own place about the canvas's centre, so a node's place and the pixels it draws at read straight off each other. */
const FRONT: TSearchScreen = {
	right: { x: 1, y: 0, z: 0 },
	up: { x: 0, y: 1, z: 0 },
	drawsAt: (at) => ({ x: CANVAS.width / 2 + at.x, y: CANVAS.height / 2 - at.y }),
	worldPerPxAt: () => 1,
	canvas: CANVAS,
};
/** A camera facing a lane view's plane: time is the world's z axis and reads across, the lane axis y reads down. */
const LANE: TSearchScreen = {
	right: { x: 0, y: 0, z: 1 },
	up: { x: 0, y: 1, z: 0 },
	drawsAt: (at) => ({ x: CANVAS.width / 2 + at.z, y: CANVAS.height / 2 - at.y }),
	worldPerPxAt: () => 1,
	canvas: CANVAS,
};

/** What each placed node of `nodes` draws, as the scene hands its marks over. */
const marksOf = (nodes: readonly FGNode[], half = HALF): TDrawnMark[] =>
	nodes.flatMap((n) => (n.x === undefined || n.y === undefined || n.z === undefined ? [] : [{ at: { x: n.x, y: n.y, z: n.z }, extent: centredExtent(half) }]));

/** A box in client pixels. */
type TBox = { x: readonly [number, number]; y: readonly [number, number] };
const overlaps = (a: TBox, b: TBox): boolean => a.x[0] < b.x[1] && b.x[0] < a.x[1] && a.y[0] < b.y[1] && b.y[0] < a.y[1];
/** The box a node's mark draws on `screen`, and the box the search's chip draws for a node standing at `at`. */
const markBox = (n: FGNode, screen: TSearchScreen, half = HALF): TBox => {
	const at = screen.drawsAt({ x: n.x ?? 0, y: n.y ?? 0, z: n.z ?? 0 });
	return { x: [at.x - half.rx, at.x + half.rx], y: [at.y - half.ry, at.y + half.ry] };
};
const chipBox = (at: XYZ, screen: TSearchScreen, chip: TChipBox = CHIP): TBox => {
	const here = screen.drawsAt(at);
	const [hw, hh] = [chip.width / 2, chip.height / 2];
	return { x: [here.x - hw, here.x + hw], y: [here.y - hh, here.y + hh] };
};
const liesWholeOn = (box: TBox): boolean => box.x[0] >= CANVAS.left && box.x[1] <= CANVAS.left + CANVAS.width && box.y[0] >= CANVAS.top && box.y[1] <= CANVAS.top + CANVAS.height;
/** Where the search's node stands: a search that drew no node draws no chip to measure, so the test measuring it has failed. */
const standsAt = (found: { node: FGNode & XYZ } | undefined): XYZ => {
	if (found === undefined) throw new Error("the search drew no node to measure");
	return found.node;
};
/** The record `MAP` holds of `id`, whose mark the tests below measure the chip against. */
const held = (id: string): FGNode => {
	const node = MAP.get(id);
	if (node === undefined) throw new Error(`${id} isn't a node the map holds`);
	return node;
};

describe("the node a search draws", () => {
	it("states the search's words as one node, linked to each node it found, with its chip clear of every mark it links", () => {
		const found = searchNodeOf("trail map", ["trail-a", "trail-b"], MAP, { marks: marksOf([...MAP.values()]), chip: CHIP, screen: FRONT });
		expect(found?.links, "one link to each node the search found").toEqual([
			{ source: SEARCH_NODE_ID, target: "trail-a", predicate: SEARCH_LINK_PREDICATE },
			{ source: SEARCH_NODE_ID, target: "trail-b", predicate: SEARCH_LINK_PREDICATE },
		]);
		expect(found?.node.name, "the node states the search's words").toBe("trail map");
		expect(found?.node.type, "the node is scene content, which no type colours").toBe(SEARCH_NODE_TYPE);
		const chip = chipBox(standsAt(found), FRONT);
		for (const id of ["trail-a", "trail-b"]) {
			expect(overlaps(chip, markBox(held(id), FRONT)), `the chip lies over no found mark (${id})`).toBe(false);
		}
		expect(liesWholeOn(chip), "the chip stands whole inside the picture").toBe(true);
	});

	it("keeps its chip clear of the one node a search found, whose place it would otherwise cover", () => {
		const found = searchNodeOf("dock", ["dock-c"], MAP, { marks: marksOf([...MAP.values()]), chip: CHIP, screen: FRONT });
		const chip = chipBox(standsAt(found), FRONT);
		expect(overlaps(chip, markBox(held("dock-c"), FRONT)), "the chip lies clear of the mark the reader searched for").toBe(false);
		expect(liesWholeOn(chip), "the chip stands whole inside the picture").toBe(true);
	});

	it("keeps its chip clear of the marks the view draws that the search left out, as well as those it found", () => {
		const marks = [record("found-1", -30), record("found-2", 30), record("out-1", 120, 60), record("out-2", -120, -60), record("out-3", 0, 90)];
		const found = searchNodeOf("found", ["found-1", "found-2"], new Map(marks.map((n) => [n.id, n])), { marks: marksOf(marks), chip: CHIP, screen: FRONT });
		const chip = chipBox(standsAt(found), FRONT);
		for (const n of marks) expect(overlaps(chip, markBox(n, FRONT)), `the chip lies over no drawn mark (${n.id})`).toBe(false);
	});

	it("keeps its chip clear of every mark in a lane view, where time reads across the picture", () => {
		const bars = [record("task-1", 0, 0, -60), record("task-2", 0, 20, 60), record("task-3", 0, -20, 0)];
		const found = searchNodeOf("task", ["task-1", "task-2", "task-3"], new Map(bars.map((n) => [n.id, n])), {
			marks: marksOf(bars, { rx: 0, ry: 3, rz: 20 }),
			chip: CHIP,
			screen: LANE,
		});
		const chip = chipBox(standsAt(found), LANE);
		for (const n of bars) expect(overlaps(chip, markBox(n, LANE, { rx: 0, ry: 3, rz: 20 })), `the chip lies over no bar (${n.id})`).toBe(false);
	});

	it("keeps its chip clear of the marks whatever room the framing leaves, holding them off it even when they fill the picture", () => {
		const marks = [record("wide-1", -420, 0), record("wide-2", 420, 0), record("wide-3", 0, 300), record("wide-4", 0, -300)];
		const found = searchNodeOf("wide", ["wide-1"], new Map(marks.map((n) => [n.id, n])), { marks: marksOf(marks, { rx: 120, ry: 100, rz: 0 }), chip: CHIP, screen: FRONT });
		const chip = chipBox(standsAt(found), FRONT);
		for (const n of marks) expect(overlaps(chip, markBox(n, FRONT, { rx: 120, ry: 100, rz: 0 })), `the chip lies over no drawn mark (${n.id})`).toBe(false);
	});

	it("takes the found nodes that have a place, where others are still settling", () => {
		const found = searchNodeOf("trail map", ["trail-a", "trail-b"], new Map([...MAP, ["trail-b", settling("trail-b")]]), {
			marks: marksOf([...MAP.values()]),
			chip: CHIP,
			screen: FRONT,
		});
		expect(found?.links.map((l) => l.target)).toEqual(["trail-a"]);
	});

	it("draws no node where no found node has a place yet", () => {
		const fresh = new Map<string, FGNode>([
			["trail-a", settling("trail-a")],
			["trail-b", settling("trail-b")],
		]);
		expect(searchNodeOf("trail map", ["trail-a", "trail-b"], fresh, { marks: [], chip: CHIP, screen: FRONT })).toBeUndefined();
	});

	it("draws no node where the camera can't yet measure the screen the node keeps clear of the marks on", () => {
		const blind: TSearchScreen = { ...FRONT, worldPerPxAt: () => null };
		expect(searchNodeOf("dock", ["dock-c"], MAP, { marks: marksOf([...MAP.values()]), chip: CHIP, screen: blind })).toBeUndefined();
	});
});
