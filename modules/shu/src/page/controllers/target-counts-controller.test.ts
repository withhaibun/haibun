// @vitest-environment jsdom
/** A view's counts of the records of each type that states its status: one grouped count of a type, made again as the type changes. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";
import { LinkRelations, Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TEvent } from "../ports.js";
import type { TPageDensity } from "../pipelines/read-records.js";
import { arriveAt, newPage, movedPageClock, type TManualClock } from "../../test/setup.js";

const [DELIVERY, INVOICE, LOGGED] = ["Delivery", "Invoice", "HttpRequest"];
const STATUS_FIELD = "actionStatus";
const STATUSES = [ACTION_STATUS.potential, ACTION_STATUS.completed];
/** The batches the controller's stream subscription receives, which a test sends. */
const subscribed: Array<(events: TEvent[]) => void> = [];
/** What the stream opening again after a break calls, which a test calls. */
const reconnected: Array<() => void> = [];
/** What a count returns, by the status its records hold. */
let held: Record<string, number> = {};
const density = vi.fn((_query: TPageDensity) => Promise.resolve({ buckets: [{ ...held }] }));
vi.mock("./read-controller.js", () => ({
	densityOf: (query: TPageDensity) => density(query),
	readOutcome: async <T>(read: () => Promise<T>) => ({ ok: true as const, value: await read() }),
}));
vi.mock("./event-stream-controller.js", () => ({
	hasEventStream: () => true,
	subscribeBatchedEvents: ({ onBatch, onReconnect }: { onBatch: (events: TEvent[]) => void; onReconnect: () => void }) => (
		subscribed.push(onBatch), reconnected.push(onReconnect), () => undefined
	),
}));
vi.mock("./catalog-controller.js", async (actual) => ({
	...(await actual<typeof import("./catalog-controller.js")>()),
	getConcernCatalog: () => ({
		persisted: Object.fromEntries([DELIVERY, LOGGED, INVOICE].map((type) => [type, { jsonSchema: { properties: { [STATUS_FIELD]: { enum: STATUSES } } } }])),
	}),
	typeGroups: () => [{ group: "instrumentation", label: "Instrumentation", types: [LOGGED] }],
	getRels: (type: string) => (type === DELIVERY || type === LOGGED || type === INVOICE ? { [STATUS_FIELD]: LinkRelations.ACTION_STATUS.rel } : undefined),
}));
vi.mock("./view-query-controller.js", () => ({ appAccessLevel: () => AccessQuery.public }));
const { TargetCountsController } = await import("./target-counts-controller.js");

class TargetsHost extends LitElement {
	targets = new TargetCountsController(this, () => true);
	awaiting = new TargetCountsController(this, () => false);
}
if (!customElements.get("test-targets-host")) customElements.define("test-targets-host", TargetsHost);

/** An event that reports a quad of a record of `graph`. */
const writeOf = (graph: string): TEvent =>
	quadObservation("w.q", 1, [{ accessLevel: Access.private, subject: "d-1", predicate: STATUS_FIELD, object: "x", namedGraph: graph, timestamp: 1 }]) as unknown as TEvent;

describe("TargetCountsController", () => {
	let time: TManualClock;
	let host: TargetsHost;
	beforeEach(async () => {
		newPage();
		time = movedPageClock();
		density.mockClear();
		for (const calls of [subscribed, reconnected]) calls.length = 0;
		held = { [ACTION_STATUS.potential]: 3 };
		host = document.createElement("test-targets-host") as TargetsHost;
		document.body.appendChild(host);
		host.targets.follow([DELIVERY, LOGGED, INVOICE]);
		await counted();
	});

	/** Makes each count that waits for its turn, and returns the types counted, in order. */
	const counted = async (): Promise<string[]> => {
		const before = density.mock.calls.length;
		await time.idle();
		return density.mock.calls.slice(before).map(([{ label }]) => label);
	};
	const send = (...events: TEvent[]): void => subscribed.forEach((onBatch) => onBatch(events));

	it("counts each type that states its status in one read grouped by the field that states it, at the page's level, and none of a type a group holds back", () => {
		expect(density.mock.calls.map(([query]) => query)).toEqual([DELIVERY, INVOICE].map((label) => ({ label, accessLevel: AccessQuery.public, groupBy: STATUS_FIELD })));
		expect(host.targets.counts).toEqual([DELIVERY, INVOICE].map((type) => ({ type, statusField: STATUS_FIELD, statuses: STATUSES, counts: { [ACTION_STATUS.potential]: 3 } })));
	});

	it("counts a type again as one of its records is written, once for the writes that wait for its turn, and no other type", async () => {
		send(writeOf("Note"));
		send(writeOf(LOGGED));
		expect(await counted()).toEqual([]);
		held = { [ACTION_STATUS.completed]: 4 };
		send(writeOf(DELIVERY));
		send(writeOf(DELIVERY));
		expect(await counted()).toEqual([DELIVERY]);
		expect(host.targets.counts.map(({ counts }) => counts)).toEqual([{ [ACTION_STATUS.completed]: 4 }, { [ACTION_STATUS.potential]: 3 }]);
	});

	it("counts every type again as the stream opens after a break", async () => {
		for (const onReconnect of reconnected) onReconnect();
		expect(await counted()).toEqual([DELIVERY, INVOICE]);
	});

	it("counts the records of the page's window of time again as a reader chooses one, and what awaits a decision at every time", async () => {
		host.awaiting.follow([INVOICE]);
		await counted();
		density.mockClear();
		arriveAt("#?at=2026-12-15T15:00:00.000Z&span=4h");
		await time.idle();
		const window = { by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: "2026-12-15T11:00:00.000Z", to: "2026-12-15T15:00:00.000Z" };
		expect(density.mock.calls.map(([query]) => query)).toMatchObject([DELIVERY, INVOICE].map((label) => ({ label, window })));
		density.mockClear();
		for (const onReconnect of reconnected) onReconnect();
		await counted();
		expect(density.mock.calls.filter(([query]) => query.window === undefined).map(([{ label }]) => label)).toEqual([INVOICE]);
	});

	it("doesn't count again where it is given the types it follows, and ends the counts of types it no longer follows", async () => {
		host.targets.follow([DELIVERY, INVOICE]);
		expect(await counted()).toEqual([]);
		send(writeOf(DELIVERY));
		host.targets.follow([INVOICE]);
		expect(await counted()).toEqual([INVOICE]);
		expect(host.targets.counts.map(({ type }) => type)).toEqual([INVOICE]);
	});
});
