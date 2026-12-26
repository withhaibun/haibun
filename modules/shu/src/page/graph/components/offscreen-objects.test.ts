import { EFFECT_MS } from "../domains/effects.js";
import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";

const originalDocument = globalThis.document;

beforeAll(() => {
	globalThis.document = {
		createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => undefined }), fillRect: () => undefined }) }),
	} as unknown as Document;
});

afterAll(() => {
	globalThis.document = originalDocument;
});

const landings: (() => void)[] = [];
/** Every chip and label the marks have built, which states what its text reads. */
const texts: Array<{ text?: string }> = [];
/** Each line's points the marks have drawn, as one flat list of world coordinates. */
const lines: number[][] = [];
vi.mock("troika-three-text", () => ({
	configureTextBuilder: () => undefined,
	Text: class {
		constructor() {
			texts.push(this as { text?: string });
		}
		material = {};
		position = { x: 0, y: 0, z: 0, set: (x: number, y: number, z: number) => undefined };
		scale = { x: 1, y: 1, z: 1, set: () => undefined };
		textRenderInfo = { blockBounds: [0, -1, 4, 0] };
		sync(landed: () => void) {
			landings.push(landed);
		}
		dispose() {
			/* noop */
		}
	},
}));

import { OffscreenObjects, type OffscreenThree } from "./offscreen-objects.js";
import { MAX_MARKED, NEAR_ENLARGEMENT, neighbourhoodOf } from "../derivations/offscreen-layout.js";
import { FOCUS_RENDER_ORDER } from "../controllers/focus-controller.js";
import { SEARCH_NODE_ID, SEARCH_NODE_TYPE, SEARCH_LINK_PREDICATE } from "../derivations/search-node.js";
import type { TSceneCamera } from "../ports.js";
import type { FGLink, FGNode, Obj3D, XYZ } from "../domains/graph-types.js";

/** The scene's projection in these tests: 50 world units from (10, 20) reach the viewport's edge. */
const ndcOf = (p: XYZ) => ({ x: (p.x - 10) / 50, y: (p.y - 20) / 50, z: 0.5 });
const disposed = { geometries: 0 };

function makePart(): Obj3D & { children: unknown[]; add: (child: unknown) => void; remove: (child: unknown) => void; computeLineDistances: () => void } {
	return {
		renderOrder: 0,
		children: [],
		scale: {
			x: 1,
			y: 1,
			z: 1,
			set: function (this: { x: number; y: number; z: number }, x: number, y: number, z: number) {
				[this.x, this.y, this.z] = [x, y, z];
			},
		},
		position: {
			x: 0,
			y: 0,
			z: 0,
			set: function (this: { x: number; y: number; z: number }, x: number, y: number, z: number) {
				this.x = x;
				this.y = y;
				this.z = z;
			},
		},
		material: { opacity: 1, transparent: true },
		add: function (this: { children: unknown[] }, child: unknown) {
			this.children.push(child);
			(child as { parent?: unknown }).parent = this;
		},
		remove: function (this: { children: unknown[] }, child: unknown) {
			this.children = this.children.filter((c) => c !== child);
		},
		computeLineDistances: () => undefined,
	};
}

function makeVector3(x = 0, y = 0, z = 0) {
	return {
		x,
		y,
		z,
		set(nx: number, ny: number, nz: number) {
			this.x = nx;
			this.y = ny;
			this.z = nz;
		},
		project() {
			return ndcOf(this);
		},
	};
}

const mockThree = {
	Group: makePart,
	Mesh: makePart,
	PlaneGeometry: makePart,
	CanvasTexture: class {},
	Sprite: makePart,
	SpriteMaterial: class {},
	MeshBasicMaterial: class {
		opacity = 1;
		transparent = true;
	},
	BufferGeometry: class {
		setAttribute() {
			/* noop */
		}
		dispose() {
			disposed.geometries++;
		}
	},
	Float32BufferAttribute: class {
		constructor(array: number[]) {
			lines.push(array);
		}
	},
	LineSegments: makePart,
	LineLoop: makePart,
	LineBasicMaterial: class {
		opacity = 1;
		transparent = true;
		dispose() {
			/* noop */
		}
	},
	LineDashedMaterial: class {
		opacity = 1;
		transparent = true;
		dispose() {
			/* noop */
		}
	},
	Vector3: makeVector3,
};

const RECT = { left: 0, top: 0, width: 1000, height: 800 };
const CAMERA = { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } } as unknown as TSceneCamera;
const AIM: XYZ = { x: 10, y: 20, z: 100 };
const record: FGNode & XYZ = { id: "c1", name: "Record", type: "Email", x: 10, y: 20, z: 100 };
/** The ids of the nodes that `node` placed last past the picture's edge. */
const outsideIds = new Set<string>();
/** Returns a node at `x`, which the picture shows where `x` is within its edge. */
const node = (id: string, x: number): FGNode & XYZ => {
	if (Math.abs(ndcOf({ x, y: 20, z: 250 }).x) > 1) outsideIds.add(id);
	else outsideIds.delete(id);
	return { id, name: `Node ${id}`, type: "Person", x, y: 20, z: 250 };
};

/** Returns marks over a scene drawn on `parent`, with a clock the test advances and the world units that a pixel spans. */
function marksOver(parent = makePart(), { moves = true } = {}) {
	const [clock, zoom] = [{ at: 1000, now: () => clock.at }, { perPx: 0.1 }];
	const marks = new OffscreenObjects({
		three: () => mockThree as unknown as OffscreenThree,
		parent: () => parent,
		camera: () => CAMERA,
		canvasRect: () => RECT,
		picture: () => (id) => !outsideIds.has(id),
		aim: () => AIM,
		covers: () => [],
		worldPerPxAt: () => zoom.perPx,
		colors: () => ({ text: "#000", accent: "#00f", highlight: "#fc0", highlighted: undefined, badge: { surface: "#fff", text: "#000" } }),
		markFor: (n) => ({ color: "#eee", type: n.type, kind: "chip", id: n.id, label: n.name }),
		chipLabelOf: (n) => n.name,
		markDirty: vi.fn(),
		shownChanged: vi.fn(),
		decorates: () => moves,
		moves: () => moves,
		clock,
	});
	const advance = (ms: number) => {
		clock.at += ms;
		marks.tick();
	};
	return { marks, advance, zoom };
}

/** Marks for `neighbours` of the record, as a hover shows them. */
function marksOf(neighbours: Array<FGNode & XYZ>) {
	const drawn = marksOver();
	const links: FGLink[] = neighbours.map((n) => ({ source: record.id, target: n.id, predicate: "knows" }));
	const show = () => drawn.marks.show({ record: { node: record }, objects: neighbourhoodOf(record.id, new Map(neighbours.map((n) => [n.id, n])), links) });
	return { ...drawn, show };
}

/** The client point just inside the chip that `marks` shows first. */
function onFirstChip(marks: OffscreenObjects) {
	const chip = marks.labels()[0];
	if (chip === undefined) throw new Error("no chip is shown");
	const ndc = ndcOf(chip.object.position);
	return { x: ((ndc.x + 1) / 2) * RECT.width + 5, y: ((1 - ndc.y) / 2) * RECT.height + 5 };
}

describe("OffscreenObjects", () => {
	it("doesn't show for a node without neighbours", () => {
		const { marks, show } = marksOf([]);
		show();
		expect(marks.isVisible).toBe(false);
	});

	it("doesn't show where every neighbour is on screen, since the scene draws them", () => {
		const { marks, show } = marksOf([node("in1", 30)]);
		show();
		expect(marks.isVisible).toBe(false);
	});

	it("shows one off-screen neighbour as a chip and a predicate, fades in, and then rests", () => {
		const { marks, show, advance } = marksOf([node("n1", 400), node("in1", 30)]);
		show();
		expect(marks.shown).toEqual({ record: "c1", objects: new Set(["n1"]) });
		expect(marks.labels()).toHaveLength(2);
		expect(marks.moving).toBe(true);
		advance(EFFECT_MS.comes);
		expect(marks.moving).toBe(false);
	});

	it("states the neighbours past the ones it shows as one count chip", () => {
		const many = Array.from({ length: MAX_MARKED + 3 }, (_, i) => node(`n${i}`, 400 + i));
		const { marks, show } = marksOf(many);
		show();
		expect(marks.labels()).toHaveLength(MAX_MARKED * 2 + 1);
	});

	it("marks the neighbours outside the picture, however many it shows", () => {
		const inside = Array.from({ length: MAX_MARKED }, (_, i) => node(`in${i}`, 30));
		const { marks, show } = marksOf([...inside, node("n1", 400)]);
		show();
		expect(marks.shown).toEqual({ record: "c1", objects: new Set(["n1"]) });
	});

	it("states no record as joined to an object that stands alone beside it", () => {
		const { marks } = marksOver();
		marks.show({ record: { node: record }, objects: [{ node: node("followed", 400) }] });
		expect(marks.shown).toEqual({ objects: new Set(["followed"]) });
	});

	it("reverses a fade-out where the marks are kept, whose chips the pointer still hits, and stays shown", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		const chip = onFirstChip(marks);
		marks.hide();
		advance(EFFECT_MS.goes / 2);
		expect(marks.testPointer(chip, "chips").kind).toBe("chip");
		marks.keep();
		advance(EFFECT_MS.comes);
		expect(marks.isVisible).toBe(true);
		expect(marks.moving).toBe(false);
	});

	it("leaves its place to other marks as soon as it fades out", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		expect(marks.chips()).toHaveLength(1);
		marks.hide();
		expect([marks.isVisible, marks.chips()]).toEqual([true, []]);
		advance(EFFECT_MS.goes);
		expect(marks.isVisible).toBe(false);
	});

	it("reads a pointer on a chip as that chip, and picks its neighbour", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		expect(marks.testPointer(onFirstChip(marks), "chips")).toEqual({ kind: "chip", objectId: "n1" });
		expect(marks.pick(onFirstChip(marks), "exact")?.id).toBe("n1");
	});

	/** The search as the scene shows it: one virtual node linked to each node it found, over a graph that holds one it didn't. */
	function searchShown(words: string) {
		const parent = makePart();
		const { marks, advance } = marksOver(parent);
		const search: FGNode & XYZ = { id: SEARCH_NODE_ID, name: words, type: SEARCH_NODE_TYPE, x: 10, y: 20, z: 100 };
		const [inside, outside, unfound] = [node("in-1", 30), node("far-1", 400), node("other-1", 500)];
		const nodeMap = new Map<string, FGNode>([search, inside, outside, unfound].map((n) => [n.id, n]));
		const links: FGLink[] = [inside, outside].map((n) => ({ source: search.id, target: n.id, predicate: SEARCH_LINK_PREDICATE }));
		const [builtTexts, builtLines] = [texts.length, lines.length];
		marks.show({ record: { node: search, label: words }, objects: neighbourhoodOf(search.id, nodeMap, links) });
		advance(EFFECT_MS.comes); // the chips reach the edge as the fade completes
		/** How many of the links this search drew start or end at the search node's place. */
		const linksFrom = (at: XYZ): number =>
			lines
				.slice(builtLines)
				.flatMap((a) => Array.from({ length: Math.floor(a.length / 6) }, (_, i) => [a.slice(i * 6, i * 6 + 3), a.slice(i * 6 + 3, i * 6 + 6)] as const))
				.filter(([from, to]) => standsAt(from, at) || standsAt(to, at)).length;
		return { marks, search, parent, outside, linksFrom, stated: texts.slice(builtTexts) };
	}

	/** Whether the drawn point `p` stands at `at`. */
	const standsAt = (p: number[] | undefined, at: XYZ): boolean => p !== undefined && p[0] === at.x && p[1] === at.y && p[2] === at.z;

	it("shows a virtual centre as one node that states its words and links to each node it found", () => {
		const { marks, search, linksFrom, stated } = searchShown("trail map");
		expect(marks.isVisible, "a search draws its node even where every found node is in view").toBe(true);
		expect(
			stated.filter((t) => t.text === "trail map"),
			"one node, stating the search's words",
		).toHaveLength(1);
		expect(linksFrom(search), "one link to each found node").toBe(2);
		expect(marks.shown).toEqual({ record: SEARCH_NODE_ID, objects: new Set(["far-1"]) });
	});

	it("brings a found node outside the view in as a chip at the view's edge", () => {
		const { marks, outside } = searchShown("trail map");
		const chip = marks.labels()[0];
		if (chip === undefined) throw new Error("the search shows no chip");
		expect(Math.abs(ndcOf(outside).x), "the found node itself lies outside the view").toBeGreaterThan(1);
		expect(Math.abs(ndcOf(chip.object.position).x), "its chip lies inside the view, at its edge").toBeLessThanOrEqual(1);
	});

	it("links and shows no node the search didn't find, though it lies among the ones it did", () => {
		const { marks, search, linksFrom, stated } = searchShown("trail map");
		expect(linksFrom(search), "only the two found nodes are linked").toBe(2);
		expect(
			stated.some((t) => t.text === "Node other-1"),
			"the unfound node holds no chip",
		).toBe(false);
		expect(marks.shown?.objects.has("other-1")).toBe(false);
	});

	it("removes the search's node and its links when the search clears", () => {
		const { marks, parent } = searchShown("trail map");
		const before = disposed.geometries;
		marks.hideImmediate();
		expect(marks.isVisible).toBe(false);
		expect(marks.labels()).toEqual([]);
		expect(parent.children, "the marks leaves nothing in the scene").toEqual([]);
		expect(disposed.geometries - before, "its node, its chip and its links release their geometry").toBe(3);
	});

	it("releases its geometry once a fade-out ends", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		const before = disposed.geometries;
		marks.hide();
		advance(EFFECT_MS.goes);
		expect(marks.isVisible).toBe(false);
		expect(disposed.geometries - before, "the chip's frame and the spokes").toBe(2);
	});

	it("marks an object that stands alone, without a record it is joined to", () => {
		const { marks, advance } = marksOver();
		marks.show({ objects: [{ node: node("followed", 400) }] });
		advance(EFFECT_MS.comes);
		expect(marks.shown).toEqual({ objects: new Set(["followed"]) });
		expect(marks.labels(), "a chip, without a predicate").toHaveLength(1);
		expect(marks.pick(onFirstChip(marks), "chips")?.id).toBe("followed");
		marks.show({ objects: [{ node: node("followed", 30) }] });
		expect(marks.isVisible, "nothing is marked once the picture shows the object").toBe(false);
	});

	it("takes the pointer from a node only where a chip is drawn over it", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		const estimated = marks.chips()[0];
		for (const measured of landings.splice(0)) measured();
		const drawn = marks.chips()[0];
		if (estimated === undefined || drawn === undefined) throw new Error("no chip is measured");
		expect(drawn.right - drawn.left, "the text is narrower than its estimate").toBeLessThan(estimated.right - estimated.left);
		const y = (drawn.top + drawn.bottom) / 2;
		expect(marks.pick({ x: drawn.right - 1, y }, "exact")?.id).toBe("n1");
		expect(marks.pick({ x: drawn.right + 1, y }, "exact"), "beside the drawn chip the node beneath is hit").toBeUndefined();
		expect(marks.pick({ x: drawn.right + 1, y }, "chips")?.id, "and without a node there, the chip").toBe("n1");
	});

	it("draws the marks at their places at once, and takes them away at once, for a reader who prefers reduced motion", () => {
		const { marks } = marksOver(makePart(), { moves: false });
		marks.show({ objects: [{ node: node("followed", 400) }] });
		expect(marks.moving).toBe(false);
		expect(Math.abs(ndcOf(marks.labels()[0]?.object.position ?? AIM).x), "at the edge, not on the way from its object").toBeLessThanOrEqual(1);
		marks.hide();
		marks.tick();
		expect(marks.isVisible).toBe(false);
	});

	it("draws a chip over every chip of the scene, whose group the renderer orders first", () => {
		const { marks, show } = marksOf([node("n1", 400)]);
		show();
		expect(marks.labels()[0]?.object.renderOrder).toBeGreaterThan(FOCUS_RENDER_ORDER);
	});

	it("draws a chip smaller as a zoom leaves its object farther outside, and at one size once it is far, and keeps its opacity as the picture changes", () => {
		const { marks, show, advance, zoom } = marksOf([node("n1", 400)]);
		const scaleOnScreen = (): number => (marks.labels()[0]?.object.scale.x ?? 0) / zoom.perPx;
		show();
		advance(EFFECT_MS.comes);
		const size = scaleOnScreen();
		expect(size).toBeGreaterThan(0);
		zoom.perPx /= 64;
		show();
		const far = scaleOnScreen();
		expect(far).toBeLessThan(size);
		expect(size / far, "the smallest can still be read").toBeLessThanOrEqual(1 + NEAR_ENLARGEMENT);
		zoom.perPx /= 64;
		show();
		expect(scaleOnScreen()).toBeCloseTo(far);
		advance(0);
		expect(marks.moving, "marks already shown don't fade in again").toBe(false);
	});

	it("reads a pointer on a spoke as its object during a hover alone", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		// The record is at the middle of the picture and the object far to its right, so the spoke crosses the right half, a little below the middle as its link curves.
		const onSpoke = { x: RECT.width * 0.75, y: RECT.height * 0.56 };
		expect(marks.testPointer(onSpoke, "corridor").kind).toBe("spoke");
		expect(marks.testPointer(onSpoke, "chips").kind).toBe("miss");
	});

	it("shimmers in place before the marks go, and stays where the marks are kept", () => {
		const { marks, show, advance } = marksOf([node("n1", 400)]);
		show();
		advance(EFFECT_MS.comes);
		const chip = marks.labels()[0];
		const [full, at] = [chip?.opacity ?? 0, { ...chip?.object.position }];
		marks.leave();
		advance(EFFECT_MS.leaves / 6);
		expect(chip?.opacity, "dimmed by the shimmer").toBeLessThan(full);
		expect({ ...chip?.object.position }, "and still in its place").toEqual(at);
		marks.keep();
		advance(EFFECT_MS.leaves + EFFECT_MS.goes);
		expect([marks.isVisible, chip?.opacity]).toEqual([true, full]);
		marks.leave();
		advance(EFFECT_MS.leaves + EFFECT_MS.goes);
		expect(marks.isVisible).toBe(false);
	});
});
