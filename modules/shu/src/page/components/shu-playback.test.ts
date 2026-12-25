// @vitest-environment jsdom
/**
 * Moving the shared time cursor on its own.
 *
 * Where the cursor IS is the log's scroll rail; this is the part a rail cannot do. What matters here is what it
 * publishes: a concrete time while it is playing through the past, and null at the end, "now, without an upper bound", so a
 * record written after the newest event this page has seen is not read as future before its own event arrives.
 */
import { writeStepRecord } from "@haibun/core/lib/test/actuality-records.js";
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { ShuPlayback } from "./shu-playback.js";
import { timeCursor } from "../controllers/page-cell-controller.js";
import { setupShuTest, mounted } from "../../test/setup.js";
import { ACTUALITY_SPEC, actualityStore, cachedGraphOver } from "../client-cache/actuality-store.test-fake.js";
import { currentActualityFeature, installGraph, readActualityFeature } from "../client-cache/controllers/device-controller.js";
import { graphActualitySource } from "../client-cache/controllers/actuality-controller.js";

import { SHU_EVENT } from "../../domains/elements.js";
import { endPage } from "../adapters/page-held.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";

const FIRST = 1_000_000;
/** An actuality feature a reader chose over the one being recorded. */
const EARLIER_ACTUALITY_FEATURE = "1600000000000-1";
const LAST = 1_000_500;
/** The actuality this control plays through: two steps, the first and the last of it. */
async function anActuality(): Promise<void> {
	const store = actualityStore();
	for (const [i, at] of [FIRST, LAST].entries()) await writeStepRecord(store, `1700000000000-1.0.${i}`, at, { stepText: `step ${i}` });
	installGraph(cachedGraphOver(store));
	declareGraphSpec(ACTUALITY_SPEC);
}

/** A page that reads actuality from its records alone, with the cursor released. The sources are one per page, so its teardown
 *  drops them, or a run read by one test is still being read by the next. */
const readingRecords = async (): Promise<() => void> => {
	endPage();
	const shu = setupShuTest({
		dispatch: () => {
			throw new ServerUnreachable("/rpc", new Error("actuality is read from its records"));
		},
	});
	await anActuality();
	frames.install();
	timeCursor.set(null);
	return () => shu.teardown();
};

/** A control that has seen a run between FIRST and LAST. */
async function playing(): Promise<ShuPlayback> {
	timeCursor.set(null);
	const el = await mounted(new ShuPlayback());
	// Actuality's span comes from actuality sources the open views read: so actuality is read at a level (as an open monitor or
	// document would read it), and its extent is what the control plays between.
	await graphActualitySource("info", false).ready();
	await el.updateComplete;
	return el;
}

/** The frame loop, driven by hand: jsdom does not advance requestAnimationFrame, and a test that waited on real frames
 *  would be waiting on the wall clock. `run(n, ms)` delivers n frames, each ms of elapsed time after the last. */
const frames = {
	queue: [] as FrameRequestCallback[],
	clock: 0,
	install() {
		frames.queue = [];
		frames.clock = 0;
		vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.queue.push(cb));
		vi.stubGlobal("cancelAnimationFrame", () => {
			frames.queue.length = 0;
		});
		vi.spyOn(performance, "now").mockImplementation(() => frames.clock);
	},
	pending(): number {
		return frames.queue.length;
	},
	async run(count: number, ms = 100_000): Promise<void> {
		for (let i = 0; i < count; i++) {
			const cb = frames.queue.shift();
			if (!cb) return;
			frames.clock += ms;
			cb(frames.clock);
			await Promise.resolve();
		}
	},
};

const click = async (el: ShuPlayback, target: string) => {
	const button = el.shadowRoot?.querySelector(targetSelector(target)) as HTMLButtonElement | null;
	if (!button) throw new Error(`playback control not rendered: ${target}`);
	button.click();
	await el.updateComplete;
};

describe("playing through a run", () => {
	beforeEach(readingRecords);

	it("offers back-to-start, play, back-to-now and speed, which is all a rail cannot do for itself", async () => {
		const el = await playing();
		for (const id of ["playback-restart", "playback-play", "playback-live", "playback-speed"] as const) {
			expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS[id])), id).toBeTruthy();
		}
	});

	it("puts the cursor at the start of actuality on a press of go back", async () => {
		const el = await playing();
		await click(el, SHU_TARGETS["playback-restart"]);
		expect(timeCursor.get(), "just before the first event, so that event is still ahead").toBe(FIRST - 1);
	});

	it("advances the cursor while playing, and publishes now once it arrives at the end", async () => {
		const el = await playing();
		await click(el, SHU_TARGETS["playback-restart"]);
		expect(timeCursor.get(), "started in the past").toBe(FIRST - 1);
		await click(el, SHU_TARGETS["playback-play"]);
		await frames.run(1); // one frame long enough to cover all of actuality
		await el.updateComplete;
		expect(timeCursor.get(), "the end of a run is 'now', without an upper bound, not the last event's time").toBeNull();
	});

	it("plays on from wherever the cursor was put, since the rail is what moves it", async () => {
		const el = await playing();
		timeCursor.set(FIRST + 100);
		await el.updateComplete;
		await click(el, SHU_TARGETS["playback-play"]);
		await frames.run(1, 50); // a short frame, so it is still short of the end
		expect(timeCursor.get(), "still a moment in the past, not now").toBe(FIRST + 150);
	});

	it("stops requesting frames once it reaches the end, rather than looping", async () => {
		const el = await playing();
		await click(el, SHU_TARGETS["playback-restart"]);
		await click(el, SHU_TARGETS["playback-play"]);
		await frames.run(1);
		expect(frames.pending(), "a frame isn't left to draw").toBe(0);
	});

	it("offers no press that places the cursor until the page has read actuality, which states where it begins", async () => {
		timeCursor.set(null);
		const el = await mounted(new ShuPlayback());
		const placing = (): boolean[] =>
			(["playback-restart", "playback-play"] as const).map((id) => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS[id]))?.hasAttribute("disabled") === true);
		expect(placing()).toEqual([true, true]);
		for (const id of ["playback-restart", "playback-play"] as const) await click(el, SHU_TARGETS[id]);
		expect(timeCursor.get()).toBeNull();
		await graphActualitySource("info", false).ready();
		await el.updateComplete;
		expect(placing()).toEqual([false, false]);
	});
});

describe("going back to now", () => {
	// A press on a rail is meant to stay where it was put, so a view doesn't take a reader off a chosen moment by itself. This
	// is what does: the cursor is released, and any view that tails receives a request to return to the live edge and follow again.
	beforeEach(readingRecords);

	it("releases the cursor and requests that the tailing views catch up", async () => {
		const el = await playing();
		const asked: string[] = [];
		document.addEventListener(SHU_EVENT.GO_LIVE, () => asked.push("go-live"));
		timeCursor.set(FIRST + 100);
		await el.updateComplete;
		await click(el, SHU_TARGETS["playback-live"]);
		expect(timeCursor.get(), "the cursor doesn't have an upper bound any more, which is what now means").toBeNull();
		expect(asked, "and the views that tail receive it").toEqual(["go-live"]);
	});

	it("takes a reader who chose an earlier actuality feature back to the one being recorded", async () => {
		const el = await playing();
		readActualityFeature(EARLIER_ACTUALITY_FEATURE);
		await click(el, SHU_TARGETS["playback-live"]);
		expect(currentActualityFeature(), "the reader follows actuality again").toBeUndefined();
		// Each choice of an actuality feature reads the window again, and the page ends once that reading has ended.
		await graphActualitySource("info", false).ready();
	});
});
