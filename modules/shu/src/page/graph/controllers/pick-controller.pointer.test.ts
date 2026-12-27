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
	const visual = { onLanes: false, covers: () => covers, opacity: 1, object: { renderOrder: 20 } };
	let covers = true;
	const node: FGNode = { id: "a", name: "a", type: "Email", x: 10, y: 20, z: 0, __visual: visual as unknown as FGNode["__visual"] };
	const edge = { source: "a", target: "a", predicate: "cites", __edge: { opacity: 1, passedAt: () => 1 } as unknown as FGLink["__edge"] };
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
		drawnLinks: () => [edge],
		linkMap: () => new Map(),
	});
	let hoveredNode: FGNode | undefined;
	const picks: Array<string | undefined> = [];
	const frames: Array<() => void> = [];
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
		hovered: ({ node, edge }) => {
			hoveredNode = node;
			picks.push(node?.id ?? edge?.predicate);
		},
		nextFrame: (read) => (frames.push(read), () => void frames.splice(frames.indexOf(read), 1)),
		groundAlong: () => undefined,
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
		picks,
		frame: () => {
			for (const read of [...frames]) read();
		},
		getHovered: () => hoveredNode,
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

	it("is read once for each frame however often it moves, and once again where it stays on the node, since a mark drawn over a node ends where the node goes on", () => {
		const { canvas, picks, frame, press } = attached();
		const move = () => canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 5, clientY: 5 }));
		for (let i = 0; i < 3; i++) move();
		expect(picks).toEqual([]);
		frame();
		frame();
		expect(picks).toEqual(["a"]);
		move();
		frame();
		expect(picks).toEqual(["a", "a"]);
		move();
		press({});
		expect(picks, "a press reads the move that waits").toHaveLength(3);
		frame();
		expect(picks).toHaveLength(3);
	});

	it("tracks the hovered node under the pointer", () => {
		const { node, canvas, getHovered, frame } = attached();
		canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 5, clientY: 5 }));
		frame();
		expect(getHovered()).toBe(node);
		canvas.dispatchEvent(new PointerEvent("pointerleave"));
		expect(getHovered()).toBeUndefined();
	});
});

describe("a pointer that leaves a node for an edge", () => {
	it("is on the edge, and a move that waits as it leaves the canvas isn't read", () => {
		const { canvas, picks, uncover, frame } = attached();
		const move = () => canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 5, clientY: 5 }));
		move();
		frame();
		uncover();
		move();
		frame();
		expect(picks, "the node covers the edge").toEqual(["a", "cites"]);
		move();
		canvas.dispatchEvent(new PointerEvent("pointerleave"));
		frame();
		expect(picks).toHaveLength(2);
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
