import { describe, expect, it } from "vitest";
import { LayoutTween, unplacedNodeRefusal } from "./layout-tween.js";
import type { FGNode, XYZ } from "../domains/graph-types.js";

const node = (id: string, x: number, y: number): FGNode => ({ id, name: id, type: "Note", x, y, z: 7 });
const linear = (share: number): number => share;
const byId = (nodes: FGNode[]) => (id: string) => nodes.find((n) => n.id === id);

describe("a layout tween", () => {
	it("rewinds each node to its start and eases its place and its pin toward its target, in depth as in the plane", () => {
		const nodes = [node("a", 10, 20)];
		const tween = new LayoutTween(100, linear);
		const placed = () => nodes.map(({ x, y, z, fx, fy }) => [x, y, z, fx, fy])[0];
		tween.begin(0, new Map<string, XYZ>([["a", { x: 0, y: 0, z: 1 }]]), nodes, null);
		expect(placed()).toEqual([0, 0, 1, 0, 0]);
		expect(tween.step(50, byId(nodes), false)).toBe(false);
		expect(placed()).toEqual([5, 10, 4, 5, 10]);
		expect(tween.step(100, byId(nodes), false)).toBe(true);
		expect(placed()).toEqual([10, 20, 7, 10, 20]);
	});

	it("translates the solved layout in the plane so the anchor node comes to rest where it was, at the depth its data states", () => {
		const nodes = [node("a", 10, 10), node("b", 30, 10)];
		const tween = new LayoutTween(100, linear);
		tween.begin(0, new Map<string, XYZ>([["a", { x: 0, y: 0, z: 1 }]]), nodes, "a");
		tween.step(100, byId(nodes), false);
		expect(nodes.map((n) => [n.fx, n.fy, n.z])).toEqual([
			[0, 0, 7],
			[20, 0, 7],
		]);
	});

	it("rests each node at its target and keeps the pin only of a node the reader placed or chose", () => {
		const nodes = [node("a", 10, 10), node("b", 30, 10)];
		const tween = new LayoutTween(100, linear);
		tween.begin(0, new Map(), nodes, null);
		tween.finish(nodes, (id) => id === "b");
		expect(nodes.map((n) => [n.x, n.fx])).toEqual([
			[10, undefined],
			[30, 30],
		]);
		expect(tween.running).toBe(false);
	});

	it.each([0, 50])("reaches the solved layout without further motion when reduction is requested at %i ms", (elapsed) => {
		const nodes = [node("a", 10, 20)];
		const tween = new LayoutTween(100, linear);
		tween.begin(0, new Map([["a", { x: 0, y: 0, z: 7 }]]), nodes, null);
		if (elapsed > 0) tween.step(elapsed, byId(nodes), false);
		expect(tween.step(elapsed, byId(nodes), true)).toBe(true);
		tween.finish(nodes, () => false);
		expect([nodes[0]?.x, nodes[0]?.y, nodes[0]?.z]).toEqual([10, 20, 7]);
		expect(nodes[0]?.fx).toBeUndefined();
		expect(tween.running).toBe(false);
	});

	it("leaves a node a reader takes where it is, and brings the others to their targets", () => {
		const nodes = [node("a", 10, 20), node("b", 10, 20)];
		const tween = new LayoutTween(100, linear);
		const start = { x: 0, y: 0, z: 7 };
		tween.begin(
			0,
			new Map<string, XYZ>([
				["a", start],
				["b", start],
			]),
			nodes,
			null,
		);
		tween.step(50, byId(nodes), false);
		tween.release("a");
		tween.step(100, byId(nodes), false);
		tween.finish(nodes, (id) => id === "a");
		expect(nodes.map(({ x, y, fx, fy }) => [x, y, fx, fy])).toEqual([
			[5, 10, 5, 10],
			[10, 20, undefined, undefined],
		]);
	});

	it("takes a node along the path of the surface that turns beneath it, to its own target, and leaves one beside the surface where it is", () => {
		const nodes = [node("on", -10, 0), node("beside", 40, 5)];
		const tween = new LayoutTween(100, linear);
		const halfTurn = ({ x, y, z }: XYZ, share: number): XYZ => ({
			x: x * Math.cos(Math.PI * share) + z * Math.sin(Math.PI * share),
			y,
			z: z * Math.cos(Math.PI * share) - x * Math.sin(Math.PI * share),
		});
		for (const n of nodes) n.z = 0;
		tween.begin(
			0,
			new Map<string, XYZ>([
				["on", { x: 10, y: 0, z: 0 }],
				["beside", { x: 40, y: 5, z: 0 }],
			]),
			nodes,
			null,
			halfTurn,
		);
		tween.step(50, byId(nodes), false);
		expect(
			[nodes[0]?.fx, nodes[0]?.z].map((at) => Math.round(at ?? Number.NaN) + 0),
			"on the surface, and not at its centre",
		).toEqual([0, -10]);
		expect([nodes[1]?.fx, nodes[1]?.fy, nodes[1]?.z]).toEqual([40, 5, 0]);
		expect(tween.share).toBe(0.5);
		tween.step(100, byId(nodes), false);
		expect(nodes[0]?.fx).toBeCloseTo(-10, 9);
	});

	it("refuses a node the layout didn't place", () => {
		expect(() => new LayoutTween(100, linear).begin(0, new Map(), [{ id: "a", name: "a", type: "Note" }], null)).toThrow(unplacedNodeRefusal("a"));
	});
});
