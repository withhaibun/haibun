// @vitest-environment jsdom
/**
 * The pointer's events on the canvas: a press on a node is a potential drag, a press with the camera's modifier held orbits
 * the camera and never grabs the node, and a pointer moving over the canvas without a press doesn't move a node. The node's mark covers the whole
 * picture, so each case is the event handling alone.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PickController, type TPickThree } from "./pick-controller.js";
import { RenderContext } from "../components/render-context.js";
import { ndcToClient } from "../derivations/project.js";
import type { FGLink, FGNode } from "../domains/graph-types.js";
import type { TSceneCamera } from "../ports.js";

const three = THREE as unknown as TPickThree;
const RECT = { left: 0, top: 0, width: 1280, height: 720 };
const facing = (): THREE.PerspectiveCamera => {
	const camera = new THREE.PerspectiveCamera(50, RECT.width / RECT.height, 0.1, 10_000);
	camera.position.set(0, 0, 300);
	return camera;
};

function attached(camera = facing()) {
	const visual = { onLanes: false, covers: () => covers, object: { renderOrder: 20 } };
	let covers = true;
	const node: FGNode = { id: "a", name: "a", type: "Email", x: 10, y: 20, z: 0, __visual: visual as unknown as FGNode["__visual"] };
	const edge = { source: "a", target: "a", predicate: "cites", __edge: { passedAt: () => 1 } as unknown as FGLink["__edge"] };
	const nodeMap = new Map([[node.id, node]]);
	const canvas = document.createElement("canvas");
	canvas.getBoundingClientRect = () => RECT as DOMRect;
	const world = new RenderContext<FGNode, FGLink>({
		camera: () => camera as unknown as TSceneCamera,
		controls: () => undefined,
		container: () => undefined,
		renderer: () => undefined,
		canvas: () => canvas,
		sceneEl: () => undefined,
		nodeMap: () => nodeMap,
		currentLinks: () => [edge],
		linkMap: () => new Map(),
	});
	let hoveredNode: FGNode | undefined;
	let moves = 0;
	const edges: Array<string | undefined> = [];
	const pick = new PickController({
		world,
		three: () => three,
		drag: {
			hold: () => undefined,
			freeze: () => undefined,
			dragReschedules: () => false,
			updateGhost: () => undefined,
			clearGhost: () => undefined,
			commit: () => undefined,
			selectedId: () => null,
			dropDataPin: () => undefined,
		},
		tweening: () => false,
		clicked: () => undefined,
		hovered: (n) => {
			hoveredNode = n;
			moves++;
		},
		edgeHovered: (l) => void edges.push(l?.predicate),
		left: () => {
			hoveredNode = undefined;
		},
		markDirty: () => undefined,
		teardown: () => undefined,
	});
	pick.attach(canvas);
	const press = (init: PointerEventInit) => canvas.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 5, clientY: 5, ...init }));
	return {
		pick,
		node,
		canvas,
		press,
		edges,
		getHovered: () => hoveredNode,
		moves: () => moves,
		uncover: () => {
			covers = false;
		},
	};
}

describe("a press on a node", () => {
	it("is a potential drag of that node", () => {
		const { pick, press } = attached();
		press({});
		expect(pick.drag.pendingId).toBe("a");
	});

	it("with the camera's modifier held orbits the camera instead: it doesn't grab the node", () => {
		const { pick, press } = attached();
		press({ ctrlKey: true });
		expect(pick.drag.pendingId).toBeNull();
	});
});

describe("a pointer moving over the canvas without a press", () => {
	it("doesn't move a node or start a drag", () => {
		const { pick, node, canvas } = attached();
		for (let step = 0; step < 16; step++) canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 5 + (step % 2 ? 5 : -5), clientY: 5 + (step % 3 ? 3 : -3) }));
		expect([node.x, node.y, node.z, node.fx]).toEqual([10, 20, 0, undefined]);
		expect(pick.drag.dragging).toBe(false);
	});

	it("states each move, since a mark drawn over a node ends where the node goes on", () => {
		const { canvas, moves } = attached();
		for (const clientX of [5, 6, 7]) canvas.dispatchEvent(new PointerEvent("pointermove", { clientX, clientY: 5 }));
		expect(moves()).toBe(3);
	});

	it("tracks the hovered node under the pointer", () => {
		const { node, canvas, getHovered } = attached();
		canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 5, clientY: 5 }));
		expect(getHovered()).toBe(node);
		canvas.dispatchEvent(new PointerEvent("pointerleave"));
		expect(getHovered()).toBeUndefined();
	});
});

describe("a pointer that leaves a node for an edge", () => {
	it("states the edge once while it stays on it, and none as it leaves the canvas", () => {
		const { canvas, edges, uncover } = attached();
		const move = (clientX: number) => canvas.dispatchEvent(new PointerEvent("pointermove", { clientX, clientY: 5 }));
		move(5);
		expect(edges, "the node covers the edge").toEqual([]);
		uncover();
		for (const x of [6, 7]) move(x);
		canvas.dispatchEvent(new PointerEvent("pointerleave"));
		expect(edges).toEqual(["cites", undefined]);
	});
});

describe("the place on a flat map under the pointer", () => {
	const ON_MAP = { x: 60, y: -25, z: 0 };
	const over = (aspect: number): THREE.PerspectiveCamera => {
		const camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 10_000);
		camera.position.set(20, 10, 300);
		return camera;
	};
	const expanded = over(620 / 340);
	expanded.setViewOffset(620, 340, -310, -240, RECT.width, RECT.height);
	it.each([
		["the picture fills the canvas", over(RECT.width / RECT.height)],
		["the map is expanded in place, so its camera draws more of the same picture", expanded],
	])("is the place the camera draws at that pixel where %s", (_name, camera) => {
		const { pick } = attached(camera);
		camera.updateMatrixWorld(true);
		const { x, y } = ndcToClient(new THREE.Vector3(ON_MAP.x, ON_MAP.y, ON_MAP.z).project(camera), RECT);
		const at = pick.groundAt({ clientX: x, clientY: y } as MouseEvent);
		expect(Math.hypot((at?.x ?? Number.NaN) - ON_MAP.x, (at?.y ?? Number.NaN) - ON_MAP.y)).toBeLessThan(1e-6);
	});
});
