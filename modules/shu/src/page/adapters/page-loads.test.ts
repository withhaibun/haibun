/** What the page states of its loads: each call it makes of a step, what the call waited for, and how it ended, under the signal of the view's read that makes it. */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { reads } from "../domains/links.js";
import type { TConduit } from "../ports.js";
import { manualClock, TestConduit } from "../../test/setup.js";
import { notingLoads, PageLoads } from "./page-loads.js";

const READS = "Pool-showLanes";
const ofWait = (loads: PageLoads, signal: AbortSignal) => loads.of(signal).map(({ what, status, after }) => ({ what, status, after }));

describe("the page's loads", () => {
	const started = (respond: (method: string) => unknown) => {
		const time = manualClock(0);
		const loads = new PageLoads(() => time.clock, new Cell(0));
		const conduit: TConduit = notingLoads(new TestConduit(respond), loads);
		return { time, loads, read: (method: string, signal?: AbortSignal) => conduit.follow(reads(method), "a test's read", z.unknown(), signal) };
	};

	it("state the permissions, the steps that wait for them, and the view's own read that waits for the steps", async () => {
		const response = Promise.withResolvers<unknown>();
		const { loads, read } = started((method) => (method === READS ? response.promise : {}));
		await read(DELEGATIONS_READ_METHOD);
		await read(SHOW_STEP_DEFINITIONS_METHOD);
		const { signal } = new AbortController();
		const ended = read(READS, signal);
		expect(ofWait(loads, signal)).toEqual([
			{ what: DELEGATIONS_READ_METHOD, status: STATUS.completed, after: [] },
			{ what: SHOW_STEP_DEFINITIONS_METHOD, status: STATUS.completed, after: [DELEGATIONS_READ_METHOD] },
			{ what: READS, status: STATUS.running, after: [SHOW_STEP_DEFINITIONS_METHOD] },
		]);
		response.resolve({});
		await ended;
		expect(ofWait(loads, signal).at(-1)?.status).toBe(STATUS.completed);
		expect(ofWait(loads, new AbortController().signal), "a read that another view made isn't this one's").toHaveLength(2);
	});

	it("state a load that failed, which still fails for its caller, and how long each took", async () => {
		const { time, loads, read } = started(() => {
			time.advance(1200);
			throw new Error("refused");
		});
		const { signal } = new AbortController();
		await expect(read(READS, signal)).rejects.toThrow("refused");
		expect(loads.of(signal)).toMatchObject([{ what: READS, status: STATUS.failed, lasted: 1200 }]);
	});

	it("tell who follows them as each starts and ends", async () => {
		const { loads, read } = started(() => ({}));
		let told = 0;
		loads.changed.subscribe(() => told++);
		await read(READS, new AbortController().signal);
		expect(told).toBe(2);
	});
});
