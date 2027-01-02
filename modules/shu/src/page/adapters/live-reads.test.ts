import { describe, expect, it } from "vitest";
import { manualClock, nextTask } from "../../test/setup.js";
import { BURST_MS, LiveReads, REST_MOST_MS, REST_PER_READ } from "./live-reads.js";

/** How long a read of the test takes, in milliseconds. */
const READ_MS = 1000;

/** The page's live reads over a clock the test advances, with a view whose reads the test ends. */
function followed() {
	const { clock, advance } = manualClock(0);
	const live = new LiveReads(clock);
	const started: { name: string; at: number }[] = [];
	let underWay: (() => void) | undefined;
	const view = (name: string) => {
		const read = () => {
			started.push({ name, at: clock.elapsed() });
			return new Promise<void>((resolve) => {
				underWay = resolve;
			});
		};
		return { read, changed: () => live.again(read) };
	};
	/** Ends the read under way after it took `took`. */
	const ends = async (took = READ_MS) => {
		advance(took);
		underWay?.();
		await Promise.resolve();
		await Promise.resolve();
	};
	return { live, advance, started, view, ends };
}

describe("the page's live reads", () => {
	it("read a burst of changes once, after the burst", () => {
		const { advance, started, view } = followed();
		const listing = view("listing");
		listing.changed();
		advance(BURST_MS / 2);
		listing.changed();
		expect(started).toEqual([]);
		advance(BURST_MS / 2);
		expect(started).toEqual([{ name: "listing", at: BURST_MS }]);
	});

	it("are made one at a time in the order of their changes, and leave the store alone after each for a multiple of the time it took", async () => {
		const { advance, started, view, ends } = followed();
		const [listing, counts] = [view("listing"), view("counts")];
		listing.changed();
		counts.changed();
		advance(BURST_MS);
		expect(
			started.map(({ name }) => name),
			"the second waits while the first is under way",
		).toEqual(["listing"]);
		await ends();
		advance(READ_MS * REST_PER_READ - 1);
		expect(started, "and while the store is left alone").toHaveLength(1);
		advance(1);
		expect(started[1]).toEqual({ name: "counts", at: BURST_MS + READ_MS * (1 + REST_PER_READ) });
	});

	it("leave the store alone for a bounded time after a long read, so a view of a store that is written all along shows what was written", async () => {
		const { advance, started, view, ends } = followed();
		const [listing, counts] = [view("listing"), view("counts")];
		const long = 10 * READ_MS;
		listing.changed();
		advance(BURST_MS);
		counts.changed();
		await ends(long);
		advance(REST_MOST_MS - 1);
		expect(started).toHaveLength(1);
		advance(1);
		expect(started[1]).toEqual({ name: "counts", at: BURST_MS + long + REST_MOST_MS });
	});

	it("take at most one part in 1 + REST_PER_READ of the store's time, however many views follow it and however often it is written", async () => {
		const { advance, started, view, ends } = followed();
		const views = ["listing", "counts", "axioms", "step"].map(view);
		const spans = 20;
		for (let read = 0; read < spans; read++) {
			for (const { changed } of views) changed();
			advance(READ_MS * REST_PER_READ);
			for (const { changed } of views) changed();
			await ends();
		}
		const [first, last] = [started[0], started.at(-1)];
		if (first === undefined || last === undefined) throw new Error("the views made no read");
		expect((started.length - 1) * READ_MS).toBeLessThanOrEqual((last.at - first.at) / (1 + REST_PER_READ));
		expect(new Set(started.map(({ name }) => name)), "each view has its turn").toEqual(new Set(["listing", "counts", "axioms", "step"]));
	});

	it("follow a read by one more where a change arrives during it", async () => {
		const { advance, started, view, ends } = followed();
		const listing = view("listing");
		listing.changed();
		advance(BURST_MS);
		listing.changed();
		listing.changed();
		await ends();
		advance(READ_MS * REST_PER_READ);
		expect(started).toHaveLength(2);
		await ends();
		advance(READ_MS * REST_PER_READ);
		expect(started, "and no more without a change").toHaveLength(2);
	});

	it("leave out a read withdrawn before its turn, whose place the next takes after its own burst", () => {
		const { live, advance, started, view } = followed();
		const [listing, counts] = [view("listing"), view("counts")];
		listing.changed();
		advance(BURST_MS / 2);
		counts.changed();
		expect(live.withdraw(listing.read)).toBe(true);
		expect(live.withdraw(listing.read), "nothing waits").toBe(false);
		advance(BURST_MS / 2);
		expect(started).toEqual([]);
		advance(BURST_MS / 2);
		expect(started).toEqual([{ name: "counts", at: BURST_MS * 1.5 }]);
	});

	it("make the next read after one that fails", async () => {
		const { clock, advance } = manualClock(0);
		const live = new LiveReads(clock);
		const failures: unknown[] = [];
		live.again(() => Promise.reject(new Error("the view's own failure")).catch((err: unknown) => void failures.push(err)));
		const reads: string[] = [];
		live.again(() => Promise.resolve(void reads.push("next")));
		advance(BURST_MS);
		await nextTask();
		advance(BURST_MS);
		expect(failures).toHaveLength(1);
		expect(reads).toEqual(["next"]);
	});

	it("make none after the page ends", () => {
		const { live, advance, started, view } = followed();
		view("listing").changed();
		live.end();
		advance(BURST_MS * 2);
		expect(started).toEqual([]);
	});
});
