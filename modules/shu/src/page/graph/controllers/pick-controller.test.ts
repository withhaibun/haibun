/**
 * What a pointer picks, held to where three.js's own camera draws a place: a node by its mark at the size it rests at, from the place the graph holds for it rather than from what was drawn
 * last, and an edge by its line where the pointer is on no node.
 */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { ndcToClient, sphereAlong } from "../derivations/project.js";
import { EdgeCurve } from "../derivations/edge-curve.js";
import { freeRoute } from "../derivations/edge-route.js";
import type { FGLink, FGNode, XYZ } from "../domains/graph-types.js";
import type { TSceneCamera } from "../ports.js";
import { RenderContext } from "../components/render-context.js";
import { PickController, type TPickThree } from "./pick-controller.js";

const RECT = { left: 30, top: 10, width: 1280, height: 720 };
const SIDE = 10;

/** A node whose mark is a square `SIDE` wide, centred on its place. */
const node = (id: string, x: number, y: number, z = 0, over: Partial<FGNode> & { onLanes?: boolean; order?: number; light?: number } = {}): FGNode => {
	const { onLanes = false, order = 20, light = 1, ...rest } = over;
	const covers = (right: number, up: number, k: number) => Math.abs(right) <= (SIDE * k) / 2 && Math.abs(up) <= (SIDE * k) / 2;
	return {
		id,
		name: id,
		type: "Email",
		x,
		y,
		z,
		__baseScale: { x: 1, y: 1 },
		__visual: { onLanes, covers, opacity: light, object: { renderOrder: order } } as unknown as FGNode["__visual"],
		...rest,
	};
};

function picks(nodes: FGNode[], { from = [0, 0, 300] as [number, number, number], links = [] as FGLink[], globe = undefined as number | undefined } = {}) {
	const camera = new THREE.PerspectiveCamera(50, RECT.width / RECT.height, 0.1, 10_000);
	camera.position.set(...from);
	camera.lookAt(0, 0, 0);
	const boxRead = vi.fn(() => RECT);
	const canvas = { getBoundingClientRect: boxRead } as unknown as HTMLCanvasElement;
	const world = new RenderContext<FGNode, FGLink>({
		camera: () => camera as unknown as TSceneCamera,
		controls: () => undefined,
		container: () => undefined,
		renderer: () => undefined,
		canvas: () => canvas,
		sceneEl: () => undefined,
		nodeMap: () => new Map(nodes.map((n) => [n.id, n])),
		drawnLinks: () => links,
		linkMap: () => new Map(),
	});
	const pick = new PickController({
		world,
		three: () => THREE as unknown as TPickThree,
		drag: {},
		groundAlong: (origin: XYZ, along: XYZ) => globe && sphereAlong(globe, origin, along),
	} as unknown as ConstructorParameters<typeof PickController>[0]);
	/** What is picked at the pixel the camera draws `at`, `beside` pixels to its right. */
	const picked = ({ x, y, z }: XYZ, beside = 0) => {
		camera.updateMatrixWorld(true);
		const px = ndcToClient(new THREE.Vector3(x, y, z).project(camera), RECT);
		const { node, edge } = pick.pickAt({ clientX: px.x + beside, clientY: px.y } as MouseEvent);
		return node?.id ?? edge?.predicate;
	};
	return Object.assign(picked, { pick, boxRead });
}
const at = (x: number, y: number, z = 0): XYZ => ({ x, y, z });

describe("where the nodes are drawn", () => {
	it("is read of the camera and the page once for however many nodes are asked for, since the page lays itself out for each read after a write", () => {
		const { pick, boxRead } = picks([node("a", 0, 0), node("b", 40, 20)]);
		const drawnAt = pick.projection();
		expect(["a", "b", "absent"].map((id) => drawnAt(id))).toEqual([pick.project("a"), pick.project("b"), null]);
		boxRead.mockClear();
		for (const id of ["a", "b"]) drawnAt(id);
		expect(boxRead).not.toHaveBeenCalled();
	});
});

describe("a pointer on a node", () => {
	it("picks the node whose mark is drawn there, and none beside it", () => {
		const picked = picks([node("a", 0, 0), node("b", 40, 20)]);
		expect([at(0, 0), at(40, 20), at(4.9, -4.9), at(5.1, 0), at(20, 10)].map((p) => picked(p))).toEqual(["a", "b", "a", undefined, undefined]);
	});

	it("reads a mark that faces the camera on the camera's plane, from wherever the camera looks", () => {
		const picked = picks([node("a", 0, 0)], { from: [300, 0, 0] });
		expect([picked(at(0, 0, 4.9)), picked(at(0, 0, 5.1))]).toEqual(["a", undefined]);
	});

	it("reads a bar on the plane of the lanes, which a camera that looks along the lanes doesn't see", () => {
		const bar = node("bar", 0, 0, 0, { onLanes: true });
		expect(picks([bar], { from: [-300, 0, 0] })(at(0, 4, 4.9))).toBe("bar");
		expect(picks([bar])(at(4, 0))).toBeUndefined();
	});

	it("reads where the graph places the node now, though no frame has drawn it there", () => {
		const moving = node("a", 0, 0);
		const picked = picks([moving]);
		expect(picked(at(0, 0))).toBe("a");
		moving.x = 60;
		expect([picked(at(0, 0)), picked(at(60, 0))]).toEqual([undefined, "a"]);
	});

	it("reads the size the mark rests at: an enlarged label's, and not a focus's pop", () => {
		const picked = picks([node("popped", 0, 0, 0, { __k: 2 }), node("enlarged", 60, 0, 0, { __k: 2, __restK: 2 })]);
		expect([picked(at(6, 0)), picked(at(66, 0))]).toEqual([undefined, "enlarged"]);
	});

	it("picks the mark drawn on top: the one of the higher order, of one order the nearest, and of one depth the last the graph holds, with a bar beneath every chip", () => {
		expect(picks([node("near", 0, 0, 20), node("far", 0, 0, -20)])(at(0, 0))).toBe("near");
		expect(picks([node("far", 0, 0, -20), node("near", 0, 0, 20)])(at(0, 0))).toBe("near");
		expect(picks([node("near", 0, 0, 20), node("focused", 0, 0, -20, { order: 22 })])(at(0, 0))).toBe("focused");
		expect(picks([node("first", 0, 0), node("last", 0, 0)])(at(0, 0))).toBe("last");
		expect(picks([node("chip", 0, 0), node("bar", 0, 0, 0, { onLanes: true, order: 22 })], { from: [-300, 0, 0] })(at(0, 0))).toBe("chip");
	});

	it("passes over a node behind the camera, and one the layout hasn't placed", () => {
		const { x: _x, ...unplaced } = node("unplaced", 0, 0);
		expect(picks([node("behind", 0, 0, 400), unplaced as FGNode])(at(0, 0))).toBeUndefined();
	});
});

describe("a pointer on an edge", () => {
	const edge = (predicate: string, from: XYZ, to: XYZ, light = 1): FGLink => {
		const curve = new EdgeCurve(freeRoute(from, to, 0));
		return {
			source: "a",
			target: "b",
			predicate,
			__edge: { opacity: light, passedAt: (ray: Parameters<EdgeCurve["passedAt"]>[0]) => curve.passedAt(ray, 0.5) } as FGLink["__edge"],
		};
	};
	it("picks the edge whose line is within a few pixels, the nearest of several, and a node before any edge", () => {
		const [low, high] = [edge("replies to", at(0, -50), at(0, 50)), edge("cites", at(0, -50, 30), at(0, 50, 30))];
		expect([0, 2.5, 8].map((beside) => picks([], { links: [low] })(at(0, 10), beside))).toEqual(["replies to", "replies to", undefined]);
		expect(picks([], { links: [low, high] })(at(0, 0))).toBe("cites");
		expect(picks([node("a", 0, 0)], { links: [low, high] })(at(0, 0))).toBe("a");
	});

	it("isn't on a dark mark, as one the reader put away is: a node as an edge", () => {
		const [dark, lit] = [edge("cites", at(0, -50, 30), at(0, 50, 30), 0), edge("replies to", at(0, -50), at(0, 50))];
		expect(picks([node("a", 0, 0, 0, { light: 0 })], { links: [dark, lit] })(at(0, 0))).toBe("replies to");
	});

	it("ends at a globe, which covers the edges behind it, and is on a node there, which is drawn over it", () => {
		const behind = edge("cites", at(0, -50, -60), at(0, 50, -60));
		expect(picks([], { links: [behind], globe: 40 })(at(0, 0, -60))).toBeUndefined();
		expect(picks([node("far", 0, 0, -60)], { links: [behind], globe: 40 })(at(0, 0, -60))).toBe("far");
		expect(picks([], { links: [edge("cites", at(0, -50, 45), at(0, 50, 45))], globe: 40 })(at(0, 0, 45))).toBe("cites");
	});
});
