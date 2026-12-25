import { describe, expect, it } from "vitest";
import { LayoutTween, unplacedNodeRefusal } from "./layout-tween.js";
import type { FGNode, TAxis, XYZ } from "../domains/graph-types.js";

const node = (id: string, x: number, y: number): FGNode => ({ id, name: id, type: "Note", x, y, z: 7 });
const PLANE: TAxis[] = ["x", "y"];
const linear = (share: number): number => share;
const byId = (nodes: FGNode[]) => (id: string) => nodes.find((n) => n.id === id);

describe("a layout tween", () => {
	it("rewinds each node to its start, eases its pin toward its target, and leaves z to the data", () => {
		const nodes = [node("a", 10, 20)];
		const tween = new LayoutTween(100, linear);
		tween.begin(0, new Map<string, XYZ>([["a", { x: 0, y: 0, z: 7 }]]), nodes, PLANE, null);
		expect([nodes[0]?.x, nodes[0]?.fx]).toEqual([0, 0]);
		expect(tween.step(50, byId(nodes), false)).toBe(false);
		expect([nodes[0]?.fx, nodes[0]?.fy, nodes[0]?.z]).toEqual([5, 10, 7]);
		expect(tween.step(100, byId(nodes), false)).toBe(true);
		expect([nodes[0]?.fx, nodes[0]?.fy]).toEqual([10, 20]);
	});

	it("glides along every axis the layout places, z among them, and translates the solved layout along each", () => {
		const nodes = [node("a", 10, 20), node("b", 30, 20)];
		const tween = new LayoutTween(100, linear);
		tween.begin(
			0,
			new Map<string, XYZ>([
				["a", { x: 0, y: 0, z: 1 }],
				["b", { x: 0, y: 0, z: 1 }],
			]),
			nodes,
			["x", "y", "z"],
			"a",
		);
		expect(nodes.map(({ z, fz }) => [z, fz])).toEqual([
			[1, 1],
			[1, 1],
		]);
		tween.step(50, byId(nodes), false);
		expect(
			nodes.map(({ fx, fy, fz }) => [fx, fy, fz]),
			"b's target is shifted by what holds a where it was",
		).toEqual([
			[0, 0, 1],
			[10, 0, 1],
		]);
	});

	it("translates the solved layout so the anchor node lands where it was", () => {
		const nodes = [node("a", 10, 10), node("b", 30, 10)];
		const tween = new LayoutTween(100, linear);
		tween.begin(0, new Map<string, XYZ>([["a", { x: 0, y: 0, z: 7 }]]), nodes, PLANE, "a");
		tween.step(100, byId(nodes), false);
		expect(nodes.map((n) => [n.fx, n.fy])).toEqual([
			[0, 0],
			[20, 0],
		]);
	});

	it("rests each node at its target and keeps the pin only of a node the reader placed or chose", () => {
		const nodes = [node("a", 10, 10), node("b", 30, 10)];
		const tween = new LayoutTween(100, linear);
		tween.begin(0, new Map(), nodes, PLANE, null);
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
		tween.begin(0, new Map([["a", { x: 0, y: 0 }]]), nodes, PLANE, null);
		if (elapsed > 0) tween.step(elapsed, byId(nodes), false);
		expect(tween.step(elapsed, byId(nodes), true)).toBe(true);
		tween.finish(nodes, () => false);
		expect([nodes[0]?.x, nodes[0]?.y, nodes[0]?.z]).toEqual([10, 20, 7]);
		expect(nodes[0]?.fx).toBeUndefined();
		expect(tween.running).toBe(false);
	});

	it("refuses a node the layout didn't place", () => {
		expect(() => new LayoutTween(100, linear).begin(0, new Map(), [{ id: "a", name: "a", type: "Note" }], PLANE, null)).toThrow(unplacedNodeRefusal("a"));
	});
});
