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
import type { TStage } from "../domains/stage.js";
import { notingLoads, PageLoads } from "./page-loads.js";

const READS = "Pool-showLanes";
const statuses = (stages: readonly TStage[]) => stages.map(({ what, status }) => ({ what, status }));

describe("the page's loads", () => {
	const started = (respond: (method: string) => unknown) => {
		const time = manualClock(0);
		const loads = new PageLoads(() => time.clock, new Cell(0));
		const conduit: TConduit = notingLoads(new TestConduit(respond), loads);
		return { time, loads, read: (method: string, signal?: AbortSignal) => conduit.follow(reads(method), "a test's read", z.unknown(), signal) };
	};

	it("state the permissions and the steps that every read needs, each waiting until it starts, and the view's own read by why it is made", async () => {
		const response = Promise.withResolvers<unknown>();
		const { loads, read } = started((method) => (method === READS ? response.promise : {}));
		expect(loads.needed()).toEqual([]);
		await read(DELEGATIONS_READ_METHOD);
		expect(statuses(loads.needed())).toEqual([
			{ what: DELEGATIONS_READ_METHOD, status: STATUS.completed },
			{ what: SHOW_STEP_DEFINITIONS_METHOD, status: STATUS.pending },
		]);
		await read(SHOW_STEP_DEFINITIONS_METHOD);
		const { signal } = new AbortController();
		const ended = read(READS, signal);
		expect(statuses(loads.needed()).map(({ status }) => status)).toEqual([STATUS.completed, STATUS.completed]);
		expect(loads.of(signal)).toMatchObject([{ what: READS, why: "a test's read", status: STATUS.running }]);
		response.resolve({});
		await ended;
		expect(loads.of(signal).at(-1)?.status).toBe(STATUS.completed);
		expect(loads.of(new AbortController().signal), "a read that another view made isn't this one's").toEqual([]);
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
