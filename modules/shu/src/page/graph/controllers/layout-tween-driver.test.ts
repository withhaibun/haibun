import { describe, expect, it } from "vitest";
import { LayoutTweenDriver, type TLayoutTweenDriverDeps } from "./layout-tween-driver.js";
import { LayoutTween } from "../machines/layout-tween.js";
import type { FGNode } from "../domains/graph-types.js";
import type { TGraphEngine } from "../ports.js";

const node = (id: string, x: number, y: number) => ({ id, x, y, z: 0 }) as unknown as FGNode;

/** A driver over a clock a test sets by hand, with the calls the driver made on the scene. */
function driverOf(patch: Partial<TLayoutTweenDriverDeps> = {}) {
	let now = 0;
	const calls = { hold: 0, freeze: 0, settled: 0, focusRequests: 0, enclosures: 0 };
	const nodes = [node("a", 10, 0)];
	const engine = { mode: "idle", hold: () => void calls.hold++, freeze: () => void calls.freeze++ } as unknown as TGraphEngine;
	const deps: TLayoutTweenDriverDeps = {
		tween: new LayoutTween(100, (t) => t),
		engine,
		clock: { now: () => now, elapsed: () => now, after: () => () => undefined, frame: (fn) => (fn(), () => undefined) },
		reducedMotion: () => false,
		nodeOf: (id) => nodes.find((n) => n.id === id),
		nodes: () => nodes,
		mode: () => ({ placedAxes: ["x", "y"], placesByRecord: false }),
		selectedId: () => null,
		userPinned: () => false,
		focused: () => false,
		requestFocusAtRest: () => void calls.focusRequests++,
		settled: () => void calls.settled++,
		updateEnclosures: () => void calls.enclosures++,
		...patch,
	};
	return { driver: new LayoutTweenDriver(deps), nodes, calls, at: (ms: number) => void (now = ms) };
}

describe("LayoutTweenDriver", () => {
	it("holds the engine and rewinds the nodes when it begins", () => {
		const { driver, nodes, calls } = driverOf();
		driver.begin(new Map([["a", { x: 0, y: 0, z: 0 }]]), nodes);
		expect(driver.running).toBe(true);
		expect(calls.hold).toBe(1);
		expect(nodes[0]?.x).toBe(0);
	});

	it("requests a focus pass at rest only while a node is focused", () => {
		const unfocused = driverOf();
		unfocused.driver.begin(new Map(), unfocused.nodes);
		const focused = driverOf({ focused: () => true });
		focused.driver.begin(new Map(), focused.nodes);
		expect([unfocused.calls.focusRequests, focused.calls.focusRequests]).toEqual([0, 1]);
	});

	it("keeps going until the tween ends, then freezes the engine and reports the layout at rest", () => {
		const { driver, nodes, calls, at } = driverOf();
		driver.begin(new Map([["a", { x: 0, y: 0, z: 0 }]]), nodes);
		at(50);
		driver.update();
		expect(driver.running).toBe(true);
		expect(calls.freeze).toBe(0);
		at(100);
		driver.update();
		expect(driver.running).toBe(false);
		expect([calls.freeze, calls.settled, calls.enclosures]).toEqual([1, 1, 1]);
		expect(nodes[0]?.x).toBe(10);
		expect(nodes[0]?.fx).toBeUndefined();
	});

	it("keeps the pin of a node the reader chose", () => {
		const { driver, nodes, at } = driverOf({ selectedId: () => "a" });
		driver.begin(new Map([["a", { x: 0, y: 0, z: 0 }]]), nodes);
		at(100);
		driver.update();
		expect(nodes[0]?.fx).toBe(0); // the chosen node is the anchor: it holds its place
	});

	it("does nothing without a tween", () => {
		const { driver, calls } = driverOf();
		driver.update();
		expect([calls.freeze, calls.settled]).toEqual([0, 0]);
	});

	it("holds the chosen node where it was, except in a mode that places each node by its record", () => {
		const heldAt = (placesByRecord: boolean) => {
			const { driver, nodes, at } = driverOf({ selectedId: () => "a", mode: () => ({ placedAxes: ["x", "y"], placesByRecord }) });
			driver.begin(new Map([["a", { x: 0, y: 0, z: 0 }]]), nodes);
			at(100);
			driver.update();
			return nodes[0]?.x;
		};
		expect([heldAt(false), heldAt(true)]).toEqual([0, 10]);
	});
});
