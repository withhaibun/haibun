import { forceSimulation } from "d3-force-3d";
import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { NodeDrag, type NodeDragDeps } from "./node-drag.js";
import type { FGNode } from "../domains/graph-types.js";

const node = (id: string, x: number, y: number, z = 0): FGNode => ({ id, x, y, z }) as FGNode;
const evt = (x: number, y: number): PointerEvent => ({ clientX: x, clientY: y }) as PointerEvent;

function setup(over: Partial<NodeDragDeps> = {}) {
	const nodes = [node("X", 10, 20), node("Y", 5, 5), node("Z", -3, 8)];
	const calls = { held: false, frozen: false, controls: true, droppedPin: "", ghost: 0, cleared: 0, committed: "" };
	// planeHit stub: the pointer's client coords ARE the world hit: the test drives the geometry directly, without THREE.
	const deps: NodeDragDeps = {
		pick: () => nodes[0],
		makePlane: () => ({}),
		planeHit: (e) => ({ x: e.clientX, y: e.clientY, z: 0 }),
		nodes: () => nodes,
		hold: () => {
			calls.held = true;
		},
		freeze: () => {
			calls.frozen = true;
		},
		setControlsEnabled: (on) => {
			calls.controls = on;
		},
		dragReschedules: () => false,
		updateGhost: () => {
			calls.ghost++;
		},
		clearGhost: () => {
			calls.cleared++;
		},
		commit: (n) => {
			calls.committed = n.id;
		},
		selectedId: () => null,
		dropDataPin: (id) => {
			calls.droppedPin = id;
		},
		...over,
	};
	return { nodes, calls, drag: new NodeDrag(deps) };
}

describe("NodeDrag", () => {
	it("a press then a real drag: the node tracks the pointer, every node pins, then only the dragged stays pinned", () => {
		const { nodes, calls, drag } = setup();
		drag.down(evt(0, 0)); // hit0 = (0,0) → off = node.pos = (10,20)
		expect(calls.controls).toBe(false); // controls off on press…
		expect(drag.pendingId).toBe("X"); // …but not a drag yet (a still press is a click)
		expect(drag.dragging).toBe(false);
		drag.move(evt(20, 30)); // hypot(20,30) > 5 → promote to a drag
		expect(drag.dragging).toBe(true);
		expect(calls.held).toBe(true); // engine held
		expect(itemAt(nodes, 1).fx).toBe(5); // Y pinned at its own position for the duration
		expect(itemAt(nodes, 2).fx).toBe(-3); // Z pinned
		expect(itemAt(nodes, 0).fx).toBe(30); // X tracks: hit1.x (20) + off.x (10)
		expect(itemAt(nodes, 0).fy).toBe(50); // hit1.y (30) + off.y (20)
		drag.up();
		expect(calls.frozen).toBe(true);
		expect(calls.controls).toBe(true); // camera controls re-enabled
		expect(itemAt(nodes, 1).fx).toBeUndefined(); // Y released
		expect(itemAt(nodes, 2).fx).toBeUndefined(); // Z released
		expect(itemAt(nodes, 0).fx).toBe(30); // the dragged node's pin PERSISTS
		expect(calls.droppedPin).toBe("X"); // and it leaves the transient data-pin set
	});

	it("a press that never crosses the threshold is a click, not a drag: the node doesn't pin, camera controls stay enabled", () => {
		const { nodes, calls, drag } = setup();
		drag.down(evt(100, 100));
		drag.move(evt(102, 103)); // hypot(2,3) < 5 → still a click
		expect(drag.dragging).toBe(false);
		expect(calls.held).toBe(false);
		expect(itemAt(nodes, 0).fx).toBeUndefined(); // the node isn't pinned
		drag.up();
		expect(calls.controls).toBe(true); // camera controls re-enabled for the click
		expect(calls.frozen).toBe(false); // the click doesn't freeze a drag
	});

	it("the selected node keeps its pin through a drag release", () => {
		const { nodes, drag } = setup({ selectedId: () => "Y" });
		drag.down(evt(0, 0));
		drag.move(evt(20, 30));
		drag.up();
		expect(itemAt(nodes, 1).fx).toBe(5); // Y (selected) keeps its pin
		expect(itemAt(nodes, 2).fx).toBeUndefined(); // Z (unselected, undragged) released
	});

	it("a reschedule (gantt) drag slides z, keeps the lane (x/y) pinned, and commits on release", () => {
		const { nodes, calls, drag } = setup({ dragReschedules: () => true, selectedId: () => "X", planeHit: (e) => ({ x: e.clientX, y: e.clientY, z: e.clientY }) });
		drag.down(evt(0, 0)); // hit0 z=0 → off.z = 0
		drag.move(evt(20, 30)); // hit1 z=30 → node.z = 30
		expect(itemAt(nodes, 0).z).toBe(30); // slid along the time axis
		expect(itemAt(nodes, 0).fx).toBe(10); // lane pinned (x/y held), NOT dragged to the pointer
		expect(calls.ghost).toBeGreaterThan(0);
		drag.up();
		expect(calls.committed).toBe("X"); // the new schedule is committed
		expect(calls.cleared).toBe(1);
	});

	it("a dropped bar is drawn at the time its record then states, and stays in its lane", () => {
		const { nodes, drag } = setup({ dragReschedules: () => true, selectedId: () => "X", planeHit: (e) => ({ x: e.clientX, y: e.clientY, z: e.clientY }) });
		drag.down(evt(0, 0));
		drag.move(evt(20, 30));
		drag.up();
		const bar = itemAt(nodes, 0);
		bar.z = 24; // the feed after the write, which rounds the bar to a whole day
		forceSimulation().numDimensions(2).nodes(nodes); // the library places each node at its pins as it takes a feed
		expect([bar.x, bar.y, bar.z]).toEqual([10, 20, 24]);
	});

	it("a press on a bar the reader hasn't opened, in a view whose drag reschedules, leaves the camera's controls to pan", () => {
		const { calls, drag } = setup({ dragReschedules: () => true, selectedId: () => "Y" });
		drag.down(evt(0, 0));
		expect(drag.pendingId, "the press isn't taken as a drag").toBeNull();
		expect(calls.controls, "the camera's controls stay on").toBe(true);
	});

	it("drags associated nodes rigidly together, leaves unrelated nodes still, and persists pins for every moved node", () => {
		const dropped: string[] = [];
		const movedDeltas: Array<{ ids: string[]; dx: number; dy: number }> = [];
		const { nodes, drag } = setup({
			associated: () => [itemAt(nodes, 0), itemAt(nodes, 1)],
			dropDataPin: (id) => {
				dropped.push(id);
			},
			onDragMoved: (ids, dx, dy) => {
				movedDeltas.push({ ids: [...ids].sort(), dx, dy });
			},
		});
		drag.down(evt(0, 0));
		drag.move(evt(20, 30)); // X moves +20,+30 → Y moves +20,+30; Z stays at (-3,8)
		expect([itemAt(nodes, 0).fx, itemAt(nodes, 0).fy]).toEqual([30, 50]);
		expect([itemAt(nodes, 1).fx, itemAt(nodes, 1).fy]).toEqual([25, 35]);
		expect([itemAt(nodes, 2).fx, itemAt(nodes, 2).fy]).toEqual([-3, 8]);
		expect(movedDeltas.at(-1)).toEqual({ ids: ["X", "Y"], dx: 20, dy: 30 });
		drag.up();
		expect([itemAt(nodes, 0).fx, itemAt(nodes, 1).fx, itemAt(nodes, 2).fx]).toEqual([30, 25, undefined]);
		expect(dropped.sort()).toEqual(["X", "Y"]);
	});

	it("moves only the picked node when associated returns only that node (e.g. Shift-drag)", () => {
		const dropped: string[] = [];
		const { nodes, drag } = setup({
			associated: (n, e) => (e.shiftKey ? [n] : nodes),
			dropDataPin: (id) => {
				dropped.push(id);
			},
		});
		drag.down(evt(0, 0));
		drag.move({ clientX: 20, clientY: 30, shiftKey: true } as PointerEvent);
		expect([itemAt(nodes, 0).fx, itemAt(nodes, 1).fx, itemAt(nodes, 2).fx]).toEqual([30, 5, -3]);
		drag.up();
		expect(dropped).toEqual(["X"]);
	});
});
