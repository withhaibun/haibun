// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { setupShuTest, type TShuTestHandle } from "../../../test/setup.js";
import { DrawingGate, type TDrawingGateDeps } from "./drawing-gate.js";
import type { TGraphFrameLoop, TGraphFrameTime } from "../ports.js";

let page: TShuTestHandle;
beforeEach(() => {
	page = setupShuTest();
});
afterEach(() => page.teardown());

/** A gate over a clock whose frames a test runs by hand, and the calls the gate made on the scene. */
function gateOf(patch: Partial<TDrawingGateDeps> = {}) {
	const frames: Array<() => void> = [];
	let now = 0;
	const calls = { jobs: 0, focus: 0, busy: [] as boolean[], moving: [] as boolean[] };
	const deps: TDrawingGateDeps = {
		host: document.createElement("div"),
		clock: { now: () => now, elapsed: () => now, after: () => () => undefined, frame: (fn) => (frames.push(fn), () => undefined) },
		busy: (changing) => void calls.busy.push(changing),
		dragging: () => false,
		tweening: () => false,
		engineFrozen: () => true,
		magnifying: () => false,
		egoFading: () => false,
		settling: () => false,
		nodes: () => 0,
		updateHighlight: () => false,
		applyFocus: () => void calls.focus++,
		checkCanvasGeometry: () => undefined,
		runFrameJobs: () => void calls.jobs++,
		...patch,
	};
	const gate = new DrawingGate(deps);
	const drawing: TGraphFrameLoop = { drawing: false, moving: (active) => void calls.moving.push(active), end: () => undefined };
	const frameTime: TGraphFrameTime = { poll: () => undefined, drew: () => undefined, end: () => undefined };
	gate.start(() => undefined, drawing, frameTime);
	/** Runs the next requested frame, `ms` after the last. */
	const tick = (ms = 1) => {
		now += ms;
		frames.shift()?.();
	};
	return { gate, calls, tick };
}

describe("the gate that draws the scene on demand", () => {
	it("runs no frame job while nothing moves and nothing is to be drawn", () => {
		const { calls, tick } = gateOf();
		tick();
		tick();
		expect(calls.jobs).toBe(0);
		expect(calls.moving).toEqual([false, false]);
	});

	it("draws a discrete change on the next tick, and then rests", () => {
		const { gate, calls, tick } = gateOf();
		gate.markDirty("data");
		tick();
		tick();
		tick();
		expect(calls.jobs, "the tick after the change runs the jobs, and the one after it stops the loop").toBe(1);
		expect(calls.moving).toEqual([true, false, false]);
	});

	it("keeps drawing while a motion lasts, and states that the scene is busy while it settles", () => {
		let dragging = true;
		const { calls, tick } = gateOf({ dragging: () => dragging, settling: () => true });
		tick();
		dragging = false;
		tick();
		expect(calls.jobs).toBe(1);
		expect(calls.busy).toEqual([true, true]);
	});

	it("applies a requested focus once the layout rests, and then rests", () => {
		let frozen = false;
		const { gate, calls, tick } = gateOf({ engineFrozen: () => frozen });
		gate.requestFocusAtRest();
		tick();
		expect(calls.focus, "the layout still moves").toBe(0);
		frozen = true;
		tick();
		expect(calls.focus).toBe(1);
		tick();
		tick();
		expect(calls.focus, "applied once").toBe(1);
	});

	it("wakes for a breath that changes the glow, on wall time", () => {
		const updateHighlight = vi.fn(() => true);
		const { calls, tick } = gateOf({ updateHighlight });
		tick(1000);
		expect(updateHighlight).toHaveBeenCalledTimes(1);
		tick();
		expect(calls.jobs, "the breath requested one frame").toBe(1);
	});
});
