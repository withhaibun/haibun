import { describe, expect, it } from "vitest";
import { RepaintController, type TRepaintDeps } from "./repaint-controller.js";
import type { FGLink, FGNode } from "../domains/graph-types.js";

const node = (id: string) => ({ id }) as FGNode;

/** A controller whose timers a test fires by hand, with the calls it made on the scene, in order. */
function repaintOf(patch: Partial<TRepaintDeps> = {}) {
	const log: string[] = [];
	const timers: Array<() => void> = [];
	const cancelled: number[] = [];
	let hash = 1;
	let input = 1;
	let rebuild = false;
	const deps: TRepaintDeps = {
		clock: { now: () => 0, elapsed: () => 0, after: (_ms, fn) => (timers.push(fn), () => void cancelled.push(timers.length)), frame: () => () => undefined },
		reducedMotion: () => false,
		busy: (changing) => void log.push(`busy:${changing}`),
		libraryLaidOut: () => true,
		layoutHeld: () => false,
		inputHash: () => input,
		rebuildPending: () => rebuild,
		rebuildNodes: () => {
			rebuild = false;
			log.push("rebuild");
		},
		invalidateModel: () => void log.push("invalidate"),
		nodes: () => [node("old")],
		empty: () => false,
		toGraphData: () => ({ nodes: [node("a")], links: [] as FGLink[], freshLinks: [] as FGLink[] }),
		hashModel: () => hash,
		capturePositions: () => new Map(),
		resetForLayout: () => void log.push("reset"),
		releasePins: () => void log.push("release"),
		groupAnchors: () => void log.push("anchors"),
		pinPlaced: (existing) => void log.push(`pin:${[...existing].join(",")}`),
		place: (_n, _l, damped) => void log.push(`place:${damped}`),
		settle: () => void log.push("settle"),
		draw: () => void log.push("draw"),
		markDirty: (cause) => void log.push(`dirty:${cause}`),
		fed: () => void log.push("fed"),
		afterFeed: () => void log.push("after"),
		beginTween: () => void log.push("tween"),
		...patch,
	};
	return { ctl: new RepaintController(deps), log, timers, cancelled, setHash: (h: number) => (hash = h), setInput: (i: number) => (input = i), setRebuild: () => (rebuild = true) };
}

describe("RepaintController", () => {
	it("coalesces data changes into one timer and repaints when it fires", () => {
		const { ctl, log, timers } = repaintOf();
		ctl.scheduleData();
		ctl.scheduleData();
		expect(timers).toHaveLength(1);
		expect(ctl.pending).toBe(true);
		timers[0]?.();
		expect(ctl.pending).toBe(false);
		expect(log).toContain("draw");
	});

	it("places the first feed from scratch and later feeds damped", () => {
		const { ctl, log, setHash, setInput } = repaintOf();
		ctl.repaint();
		setHash(2);
		setInput(2);
		ctl.repaint();
		expect(log.filter((l) => l.startsWith("place"))).toEqual(["place:false", "place:true"]);
		expect(log).toContain("pin:old");
	});

	it("doesn't feed inputs or a model it saw, unless a shape rebuild is pending", () => {
		const { ctl, log, setRebuild } = repaintOf();
		ctl.repaint();
		ctl.repaint();
		expect(log.filter((l) => l === "draw")).toHaveLength(1);
		setRebuild();
		ctl.repaint();
		expect(log.filter((l) => l === "draw")).toHaveLength(2);
		expect(log).toContain("rebuild");
	});

	it("waits while the library hasn't laid out its data or a tween owns the layout", () => {
		const waiting = repaintOf({ libraryLaidOut: () => false });
		waiting.ctl.repaint();
		const held = repaintOf({ layoutHeld: () => true });
		held.ctl.repaint();
		expect([waiting.timers.length, held.timers.length]).toEqual([1, 1]);
		expect(waiting.log).not.toContain("draw");
	});

	it("flushes the queued repaint and repaints at once", () => {
		const { ctl, log, cancelled } = repaintOf();
		ctl.scheduleData();
		ctl.flush();
		expect(cancelled).toHaveLength(1);
		expect(ctl.pending).toBe(false);
		expect(log).toContain("draw");
	});

	it("repaints a layout change after its own timer, and a new change replaces the queued one", () => {
		const { ctl, log, timers, cancelled } = repaintOf();
		ctl.scheduleLayout();
		ctl.scheduleLayout();
		expect(cancelled).toHaveLength(1);
		timers[1]?.();
		expect(log).toEqual(expect.arrayContaining(["dirty:arrange", "reset", "release", "tween", "draw"]));
		expect(log.indexOf("tween")).toBeLessThan(log.indexOf("draw"));
	});

	it("doesn't solve a layout for an empty model, and the repaint after it still feeds", () => {
		const { ctl, log } = repaintOf({ empty: () => true });
		ctl.repaintLayout();
		expect(log).toEqual(["reset"]);
		ctl.repaint();
		expect(log).toContain("draw");
	});

	it("records the model of a layout change, so the next repaint of the same model doesn't feed", () => {
		const { ctl, log } = repaintOf();
		ctl.repaintLayout();
		ctl.repaint();
		expect(log.filter((l) => l === "draw")).toHaveLength(1);
		expect(ctl.modelHash).toBe(1);
	});

	it("drops its timers when the scene's clock cancelled them", () => {
		const { ctl } = repaintOf();
		ctl.scheduleData();
		ctl.forget();
		expect(ctl.pending).toBe(false);
	});
});
