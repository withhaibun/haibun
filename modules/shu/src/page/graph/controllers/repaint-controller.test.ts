import { describe, expect, it, vi } from "vitest";
import { RepaintController, type TFailedWork, type TRepaintDeps } from "./repaint-controller.js";
import type { FGLink, FGNode, XYZ } from "../domains/graph-types.js";
import { SupersededLayoutError } from "../domains/layout.js";

const node = (id: string) => ({ id }) as FGNode;

/** Waits until the nodes a repaint places are placed and drawn. */
const placed = () => new Promise<void>((resolve) => void setImmediate(resolve));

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
		canFeed: () => true,
		awaitsView: () => false,
		layoutHeld: () => false,
		inputHash: () => input,
		rebuildPending: () => rebuild,
		rebuildNodes: () => {
			rebuild = false;
			log.push("rebuild");
		},
		buildModel: () => void log.push("build"),
		pause: () => Promise.resolve(),
		nodes: () => [node("old")],
		empty: () => false,
		toGraphData: () => ({ nodes: [node("a")], links: [] as FGLink[], freshLinks: [] as FGLink[] }),
		hashModel: () => hash,
		capturePositions: () => new Map(),
		resetForLayout: () => void log.push("reset"),
		releasePins: () => void log.push("release"),
		groupAnchors: () => void log.push("anchors"),
		pinPlaced: (existing) => void log.push(`pin:${[...existing].join(",")}`),
		endPlacing: () => void log.push("end placing"),
		place: (_n, _l, damped) => {
			log.push(`place:${damped}`);
			return Promise.resolve(() => void log.push("placed"));
		},
		begins: () => void log.push("begins"),
		settle: () => void log.push("settle"),
		draw: () => void log.push("draw"),
		markDirty: (cause) => void log.push(`dirty:${cause}`),
		fed: () => void log.push("fed"),
		afterFeed: () => void log.push("after"),
		beginTween: () => void log.push("tween"),
		laidOut: (failed) => void log.push(failed === undefined ? "laid out" : `failed: ${String(failed.cause)}`),
		...patch,
	};
	return { ctl: new RepaintController(deps), log, timers, cancelled, setHash: (h: number) => (hash = h), setInput: (i: number) => (input = i), setRebuild: () => (rebuild = true) };
}

describe("RepaintController", () => {
	it("coalesces data changes into one timer and repaints when it fires", async () => {
		const { ctl, log, timers } = repaintOf();
		ctl.scheduleData();
		ctl.scheduleData();
		expect(timers).toHaveLength(1);
		expect(ctl.pending).toBe(true);
		timers[0]?.();
		await placed();
		expect(ctl.pending).toBe(false);
		expect(log).toContain("draw");
	});

	it("states itself pending for data that the graph shows alone, and repaints for all of it", () => {
		const { ctl, log, timers } = repaintOf({ canFeed: () => false });
		ctl.scheduleData(false);
		expect([ctl.pending, log, timers.length]).toEqual([false, [], 1]);
		timers[0]?.();
		expect([ctl.pending, timers.length], "a repaint that waits is still for data the graph doesn't show").toEqual([false, 2]);
		ctl.scheduleData();
		ctl.scheduleData(false);
		expect([ctl.pending, log, timers.length]).toEqual([true, ["busy:true"], 2]);
		timers[1]?.();
		expect([ctl.pending, timers.length]).toEqual([true, 3]);
	});

	it("places the first feed from scratch and later feeds damped", async () => {
		const { ctl, log, setHash, setInput } = repaintOf();
		ctl.repaint();
		await placed();
		setHash(2);
		setInput(2);
		ctl.repaint();
		await placed();
		expect(log.filter((l) => l.startsWith("place:"))).toEqual(["place:false", "place:true"]);
		expect(log).toContain("pin:old");
	});

	it("doesn't feed inputs or a model it saw, unless a shape rebuild is pending", async () => {
		const { ctl, log, setRebuild } = repaintOf();
		ctl.repaint();
		await placed();
		ctl.repaint();
		await placed();
		expect(log.filter((l) => l === "draw")).toHaveLength(1);
		setRebuild();
		ctl.repaint();
		await placed();
		expect(log.filter((l) => l === "draw")).toHaveLength(2);
		expect(log).toContain("rebuild");
	});

	it("waits while the library hasn't laid out its data or a tween owns the layout", async () => {
		const waiting = repaintOf({ canFeed: () => false });
		waiting.ctl.repaint();
		await placed();
		const held = repaintOf({ layoutHeld: () => true });
		held.ctl.repaint();
		await placed();
		expect([waiting.timers.length, held.timers.length]).toEqual([1, 1]);
		expect(waiting.log).not.toContain("draw");
	});

	it("flushes the queued repaint and repaints at once", async () => {
		const { ctl, log, cancelled } = repaintOf();
		ctl.scheduleData();
		ctl.flush();
		await placed();
		expect(cancelled).toHaveLength(1);
		expect(ctl.pending).toBe(false);
		expect(log).toContain("draw");
	});

	it("repaints a layout change after its own timer, and a new change replaces the queued one", async () => {
		const { ctl, log, timers, cancelled } = repaintOf();
		ctl.scheduleLayout();
		ctl.scheduleLayout();
		expect(cancelled).toHaveLength(1);
		timers[1]?.();
		await placed();
		expect(log).toEqual(expect.arrayContaining(["dirty:arrange", "reset", "release", "tween", "draw"]));
		expect(log.indexOf("tween")).toBeLessThan(log.indexOf("draw"));
	});

	it("leaves the picture as it is until a layout change is placed, and then begins the view, the places and the glide from where the nodes are by then", async () => {
		const at = { x: 1, y: 2, z: 3 };
		const [glides, stood]: [ReadonlyMap<string, XYZ>[], unknown[]] = [[], []];
		let answer = (_settle: () => void): void => undefined;
		const { ctl, log } = repaintOf({
			capturePositions: () => new Map([["a", { ...at }]]),
			place: (_n, _l, _damped, stands) => (stood.push(stands?.get("a")), new Promise((resolve) => (answer = resolve))),
			beginTween: (from) => void glides.push(from),
		});
		ctl.repaintLayout();
		await placed();
		expect([ctl.arranging, stood, ["begins", "fed", "draw"].filter((step) => log.includes(step))]).toEqual([true, [{ x: 1, y: 2, z: 3 }], []]);
		at.x = 5; // a glide under way goes on
		answer(() => void log.push("placed"));
		await placed();
		expect([ctl.arranging, glides, log.slice(log.indexOf("laid out"))]).toEqual([false, [new Map([["a", { x: 5, y: 2, z: 3 }]])], ["laid out", "begins", "placed", "fed", "draw"]]);
	});

	it("doesn't draw a layout change that a later one overtook while it was placed", async () => {
		const { ctl, log, timers } = repaintOf();
		ctl.repaintLayout();
		ctl.scheduleLayout();
		await placed();
		expect([ctl.arranging, log.includes("placed"), log.includes("draw")]).toEqual([true, false, false]);
		timers.at(-1)?.();
		await placed();
		expect([ctl.arranging, log.filter((l) => l === "begins"), log.filter((l) => l === "draw")]).toEqual([false, ["begins"], ["draw"]]);
	});

	it("draws data that arrives during a layout change with it, and lays the graph out again for data that arrives after it failed", async () => {
		let fails = true;
		const { ctl, log, timers } = repaintOf({ place: () => (fails ? Promise.reject(new Error("out of memory")) : Promise.resolve(() => undefined)) });
		ctl.scheduleLayout();
		ctl.repaint();
		await placed();
		expect(log).not.toContain("fed");
		timers.at(-1)?.();
		await placed();
		expect([ctl.arranging, ctl.pending, log.includes("begins")]).toEqual([true, false, false]);
		fails = false;
		ctl.repaint();
		await placed();
		expect([ctl.arranging, log.includes("begins"), log.includes("tween")]).toEqual([false, true, true]);
	});

	it("lays nothing out while the code of the chosen view is on its way, neither data, nor a change, nor a change placed before that view was chosen", async () => {
		let awaits = true;
		const { ctl, log, timers } = repaintOf({ awaitsView: () => awaits });
		ctl.repaint();
		ctl.repaintLayout();
		await placed();
		expect(log).toEqual([]);
		awaits = false;
		ctl.repaintLayout();
		awaits = true;
		await placed();
		expect([ctl.arranging, log.includes("begins"), log.includes("draw")]).toEqual([true, false, false]);
		awaits = false;
		ctl.scheduleLayout();
		timers.at(-1)?.();
		await placed();
		expect([ctl.arranging, log.includes("begins"), log.includes("draw")]).toEqual([false, true, true]);
	});

	it("doesn't solve a layout for an empty model, and the repaint after it still feeds", async () => {
		const { ctl, log } = repaintOf({ empty: () => true });
		ctl.repaintLayout();
		await placed();
		expect(log).toEqual(["reset", "begins"]);
		ctl.repaint();
		await placed();
		expect(log).toContain("draw");
	});

	it("records the model of a layout change, so the next repaint of the same model doesn't feed", async () => {
		const { ctl, log } = repaintOf();
		ctl.repaintLayout();
		await placed();
		ctl.repaint();
		await placed();
		expect(log.filter((l) => l === "draw")).toHaveLength(1);
	});

	it("leaves the graph as it was drawn where a layout fails, states why with what lays the graph out again, and that it is laid out once it is", async () => {
		const failed: TFailedWork[] = [];
		const { ctl, log } = repaintOf({
			place: () => (failed.length < 2 ? Promise.reject(new Error("out of memory")) : Promise.resolve(() => undefined)),
			laidOut: (work) => void (work === undefined ? log.push("laid out") : failed.push(work)),
		});
		ctl.repaint();
		await placed();
		failed.at(-1)?.again();
		await placed();
		expect([failed.map(({ cause }) => String(cause)), ctl.pending, log.includes("draw")]).toEqual([["Error: out of memory", "Error: out of memory"], false, false]);
		failed.at(-1)?.again();
		await placed();
		expect(log.slice(log.indexOf("laid out"))).toEqual(["laid out", "dirty:data", "settle", "draw", "after"]);
	});

	it("draws the same graph again after a drawing that threw, which is an error of the page and not a failed layout", async () => {
		const reported: unknown[] = [];
		vi.stubGlobal("reportError", (cause: unknown) => void reported.push(cause));
		const [refused, broken] = [[] as TFailedWork[], new Error("the renderer lost its context")];
		let throws = true;
		const { ctl, log } = repaintOf({
			draw: () => {
				if (throws) throw broken;
				log.push("draw");
			},
			laidOut: (work) => void (work !== undefined && refused.push(work)),
		});
		for (const change of [() => ctl.repaint(), () => ctl.repaintLayout()]) {
			throws = true;
			change();
			await placed();
			expect([ctl.pending, log.includes("draw")]).toEqual([false, false]);
			throws = false;
			ctl.repaint();
			await placed();
			expect(log.splice(0), "the same model is fed again").toContain("draw");
		}
		expect([reported, refused]).toEqual([[broken, broken], []]);
		vi.unstubAllGlobals();
	});

	it.each([
		["a feed", (ctl: RepaintController) => ctl.repaint()],
		["a layout change", (ctl: RepaintController) => ctl.repaintLayout()],
	])("ends the placement of %s for a layout that the reader chooses meanwhile, and waits with data until it is placed", async (_, begin) => {
		let end = (): void => undefined;
		let places = 0;
		const { ctl, log, timers } = repaintOf({
			place: () => (++places > 1 ? Promise.resolve(() => undefined) : new Promise((_resolve, reject) => (end = () => reject(new SupersededLayoutError())))),
			endPlacing: () => end(),
		});
		begin(ctl);
		await placed();
		ctl.repaint();
		timers.at(-1)?.();
		await placed();
		expect([places, log.includes("draw")], "data that arrives doesn't end it").toEqual([1, false]);
		ctl.scheduleLayout();
		timers.at(-1)?.();
		await placed();
		timers.at(-1)?.();
		await placed();
		expect([places, ctl.arranging, log.filter((l) => l === "draw")]).toEqual([2, false, ["draw"]]);
	});

	it("waits with a later change, of the data or of the layout, until the nodes of the one before it are placed, and states itself pending until they are drawn", async () => {
		const { ctl, log, timers, setHash, setInput } = repaintOf();
		ctl.repaint();
		expect([ctl.pending, log.includes("draw")]).toEqual([true, false]);
		setHash(2);
		setInput(2);
		ctl.repaint();
		ctl.repaintLayout();
		expect(timers).toHaveLength(2);
		await placed();
		expect(["place:false", "draw"].map((step) => log.filter((l) => l === step).length)).toEqual([1, 1]);
	});

	it.each([
		["a feed", (ctl: RepaintController) => ctl.repaint()],
		["a layout change", (ctl: RepaintController) => ctl.repaintLayout()],
	])("builds the model again for data that arrives between the steps of %s, whatever inputs it has by the time they are compared", async (_, begin) => {
		let paused = (): void => undefined;
		const { ctl, log, setInput, setHash } = repaintOf({ pause: () => Promise.resolve().then(() => paused()) });
		paused = () => {
			paused = () => undefined;
			setInput(2);
			ctl.scheduleData();
		};
		begin(ctl);
		await placed();
		if (_ === "a feed") setInput(1); // the reader takes the change back
		setHash(2);
		ctl.flush();
		await placed();
		expect([log.filter((l) => l === "build").length, log.filter((l) => l === "draw").length]).toEqual([2, 2]);
	});

	it("lets the page answer between the steps of a repaint", async () => {
		const { ctl, log } = repaintOf({ pause: () => new Promise((resolve) => void setImmediate(() => (log.push("pause"), resolve()))) });
		ctl.repaint();
		await expect.poll(() => ctl.pending).toBe(false);
		expect(log).toEqual([
			"pause",
			"build",
			"pause",
			"pause",
			"dirty:data",
			"fed",
			"pause",
			"anchors",
			"pin:old",
			"place:false",
			"laid out",
			"placed",
			"dirty:data",
			"settle",
			"draw",
			"after",
			"pause",
		]);
	});

	it("is pending from the start of a read a reader waits for until it ends, between its parts too, whatever else is drawn meanwhile", async () => {
		const { ctl, log } = repaintOf();
		ctl.awaitRead();
		expect([ctl.pending, log]).toEqual([true, ["busy:true"]]);
		await ctl.drawPart();
		expect(ctl.pending, "between two parts").toBe(true);
		ctl.endRead();
		expect(ctl.pending, "a batch of the stream is drawn").toBe(true);
		ctl.readEnded();
		expect(ctl.pending).toBe(false);
	});

	it("draws the parts of a read where their nodes are seeded, without a welcome, and places them once the read has ended", async () => {
		const { ctl, log, setHash, setInput } = repaintOf();
		await ctl.drawPart();
		expect([log.filter((l) => l.startsWith("place:")), ctl.unplaced], "the first part is placed").toEqual([["place:false"], false]);
		setHash(2);
		setInput(2);
		await ctl.drawPart();
		expect([log.filter((l) => l === "draw").length, log.filter((l) => l.startsWith("place:")).length, ctl.unplaced, ctl.welcomes]).toEqual([2, 1, true, false]);
		await ctl.drawPart();
		expect(
			log.filter((l) => l === "draw"),
			"a part that brings nothing isn't drawn",
		).toHaveLength(2);
		ctl.endRead();
		ctl.repaint();
		await placed();
		expect(
			log.filter((l) => l.startsWith("place:")),
			"the same model, placed",
		).toEqual(["place:false", "place:true"]);
		expect([ctl.unplaced, ctl.welcomes]).toEqual([false, true]);
	});

	it("states no refusal for a superseded layout, and feeds the same inputs again at the next repaint", async () => {
		const failed: TFailedWork[] = [];
		let places = 0;
		const { ctl, log } = repaintOf({
			place: () => (++places === 1 ? Promise.reject(new SupersededLayoutError()) : Promise.resolve(() => undefined)),
			laidOut: (work) => void (work === undefined ? log.push("laid out") : failed.push(work)),
		});
		ctl.repaint();
		await placed();
		expect(log).not.toContain("draw");
		ctl.repaint();
		await placed();
		expect([failed, places]).toEqual([[], 2]);
		expect(log).toContain("draw");
	});
});
