// @vitest-environment jsdom
/** The page's window of time as its route holds it: what a read selects by it, how a choice, Back, Forward and an address change it, the read again as it changes or
 *  moves, and the one instant its end shares with the time cursor. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { arriveAt, movedPageClock, newPage, nextTask, type TManualClock } from "../../test/setup.js";
import { aControllerHost } from "../components/controller-host.test-fake.js";
import { EVERY_TIME } from "../domains/page-window.js";
import { pageClock, timeCursor } from "../root.js";
import { LONGEST_TIMER_MS } from "@haibun/core/lib/domains/timers.js";
import { LoadController } from "./load-controller.js";
import { FOLLOWS_WITHIN_MS, followWindowEnd, pageSelection, pageWindow, pageWindowStated, selectWindow } from "./page-window-controller.js";
import { route } from "./route-controller.js";
import { LEVEL_ALONE, LEVEL_AND_WINDOW, type TTakesWindow } from "./selection-controller.js";
import { selectAccessLevel } from "./view-query-controller.js";

const ENDS = "2026-12-15T15:00:00.000Z";
const BEGINS = "2026-12-15T11:00:00.000Z";
const HOUR_MS = 3_600_000;
const HISTORICAL = { by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: BEGINS, to: ENDS };

let time: TManualClock;
beforeEach(() => {
	newPage();
	time = movedPageClock();
	arriveAt("");
});

describe("the page's window in its address", () => {
	it("is read from each parameter, and leaves the address where it is initial", () => {
		arriveAt(`#?at=${encodeURIComponent(ENDS)}&span=4h`);
		expect(pageWindow()).toEqual(HISTORICAL);
		selectWindow({ by: WINDOW_BY.read });
		expect(new URLSearchParams(window.location.hash.slice(2)).get("by")).toBe(WINDOW_BY.read);
		selectWindow({ at: null, span: EVERY_TIME, by: WINDOW_BY.written });
		expect([window.location.hash.includes("span"), window.location.hash.includes("at="), pageWindowStated()]).toEqual([false, false, undefined]);
	});

	it("adds an entry to the history with each choice, and reads each list from its first page", () => {
		arriveAt("#?offset=40");
		const entries = window.history.length;
		selectWindow({ span: "1h" });
		selectWindow({ span: "4h" });
		expect([window.history.length - entries, route().offset]).toEqual([2, 0]);
	});

	it("selects a list's records beside the access level", () => {
		selectAccessLevel(Access.confidential);
		expect(pageSelection()).toEqual({ accessLevel: Access.confidential, window: undefined });
		arriveAt(`#?at=${encodeURIComponent(ENDS)}&span=4h`);
		expect(pageSelection()).toEqual({ accessLevel: AccessQuery.all, window: HISTORICAL });
	});
});

describe("a view's read and the page's window", () => {
	/** A view on the page whose read ends at once with the window it was read in. */
	const windowsRead = (takesWindow: TTakesWindow) => {
		const host = aControllerHost();
		const windows: unknown[] = [];
		const load = new LoadController<null>(
			host,
			() => {
				windows.push(pageWindow());
				return Promise.resolve({ ok: true, value: null });
			},
			undefined,
			takesWindow,
		);
		load.hostConnected();
		return { windows, load };
	};

	it("is made again in the window a reader chooses, and as Back returns to the one before, where it takes the window", async () => {
		const [list, record] = [windowsRead(LEVEL_AND_WINDOW), windowsRead(LEVEL_ALONE)];
		await Promise.all([list.load.run(), record.load.run()]);
		arriveAt(`#?at=${encodeURIComponent(ENDS)}&span=4h`);
		await time.idle();
		arriveAt("");
		await time.idle();
		expect(list.windows).toEqual([undefined, HISTORICAL, undefined]);
		expect(record.windows, "a read of a record a reader names").toHaveLength(1);
	});

	it("is made again as a window that ends now moves, and isn't once the window ends at an instant", async () => {
		const { windows, load } = windowsRead(LEVEL_AND_WINDOW);
		arriveAt("#?span=1h");
		await load.run();
		time.advance(HOUR_MS / 10);
		await nextTask();
		expect(windows).toMatchObject([{ from: new Date(-HOUR_MS).toISOString() }, { from: new Date(HOUR_MS / 10 - HOUR_MS).toISOString() }]);
		arriveAt(`#?at=${encodeURIComponent(ENDS)}&span=1h`);
		await time.idle();
		expect(windows).toHaveLength(3);
		time.advance(HOUR_MS);
		await nextTask();
		expect(windows).toHaveLength(3);
	});
});

describe("a window that ends now, of any span an address may state", () => {
	const readsOf = async (span: string) => {
		const load = new LoadController<null>(aControllerHost(), () => Promise.resolve({ ok: true, value: null }), undefined, LEVEL_AND_WINDOW);
		const waits = vi.spyOn(pageClock(), "after").mockClear();
		arriveAt(`#?span=${span}`);
		load.hostConnected();
		await load.run();
		load.hostDisconnected();
		return waits.mock.calls.map(([ms]) => ms).filter((ms) => ms > 0);
	};

	it("is read again no more often than a playback reads, and within the longest delay a timer takes, since a longer one ends at once", async () => {
		expect(await readsOf("1s")).toEqual([FOLLOWS_WITHIN_MS]);
		expect(await readsOf("3650d")).toEqual([LONGEST_TIMER_MS]);
	});
});

describe("the window's end and the time cursor", () => {
	it("are one instant: an address moves the cursor, and playback moves the window along in the entry it is in, once in the time it waits", () => {
		arriveAt(`#?at=${encodeURIComponent(ENDS)}&span=4h`);
		const stop = followWindowEnd();
		expect(timeCursor.get()).toBe(Date.parse(ENDS));
		const entries = window.history.length;
		const replaced = vi.spyOn(window.history, "replaceState");
		for (const later of [1, 2, 3]) timeCursor.set(Date.parse(ENDS) + later * HOUR_MS);
		time.advance(FOLLOWS_WITHIN_MS);
		expect([route().at, window.history.length - entries, replaced.mock.calls.length]).toEqual(["2026-12-15T18:00:00.000Z", 0, 1]);
		timeCursor.set(null);
		time.advance(FOLLOWS_WITHIN_MS);
		expect(route().at, "actuality's live edge is now").toBeNull();
		stop();
	});

	it("leave the address as it is where it states no window, and the first span a reader chooses ends where the cursor stands", () => {
		const stop = followWindowEnd();
		timeCursor.set(Date.parse(ENDS));
		time.advance(FOLLOWS_WITHIN_MS);
		expect(route().at).toBeNull();
		selectWindow({ span: "4h" });
		expect(pageWindow()).toEqual(HISTORICAL);
		stop();
	});
});
