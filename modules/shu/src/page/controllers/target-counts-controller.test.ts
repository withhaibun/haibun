// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TEvent } from "../ports.js";

const DELIVERY = "Delivery";
const LOGGED = "HttpRequest";
const INVOICE = "Invoice";
const STATUSES = ["schema:PotentialActionStatus", "schema:CompletedActionStatus"];
/** The batches the controller's stream subscription receives, which a test sends. */
const subscribed: Array<(events: TEvent[]) => void> = [];
/** What the stream opening again after a break calls, which a test calls. */
const reconnected: Array<() => void> = [];
/** The count each read returns, which a test sets. */
const held = { total: 3, saturated: false };
/** The count reads the page holds outstanding, and the most of them outstanding at once. */
let live = 0;
let peak = 0;
const counted = vi.fn((_label: string, _expression: string) => {
	live += 1;
	peak = Math.max(peak, live);
	return Promise.resolve()
		.then(() => ({ ok: true as const, value: { ...held } }))
		.then((outcome) => {
			live -= 1;
			return outcome;
		});
});
vi.mock("./read-controller.js", () => ({ statusCountRead: (label: string, expression: string) => counted(label, expression) }));
vi.mock("./event-stream-controller.js", () => ({
	hasEventStream: () => true,
	subscribeBatchedEvents: ({ onBatch, onReconnect }: { onBatch: (events: TEvent[]) => void; onReconnect: () => void }) => (
		subscribed.push(onBatch), reconnected.push(onReconnect), () => undefined
	),
}));
vi.mock("./catalog-controller.js", () => ({
	getConcernCatalog: () => ({
		persisted: Object.fromEntries([DELIVERY, LOGGED, INVOICE].map((type) => [type, { jsonSchema: { properties: { actionStatus: { enum: STATUSES } } } }])),
	}),
	typeGroups: () => [{ group: "instrumentation", label: "Instrumentation", types: [LOGGED] }],
	getRels: (type: string) => (type === DELIVERY || type === LOGGED || type === INVOICE ? { actionStatus: LinkRelations.ACTION_STATUS.rel } : undefined),
}));
const { TargetCountsController } = await import("./target-counts-controller.js");

class TargetsHost extends LitElement {
	targets = new TargetCountsController(this);
}
if (!customElements.get("test-targets-host")) customElements.define("test-targets-host", TargetsHost);

/** An event that reports a quad of a record of `graph`. */
const writeOf = (graph: string): TEvent =>
	quadObservation("w.q", 1, [{ accessLevel: Access.private, subject: "d-1", predicate: "actionStatus", object: "x", namedGraph: graph, timestamp: 1 }]) as unknown as TEvent;

describe("TargetCountsController", () => {
	it("counts each status the type's schema states, states a count that reached its ceiling, and counts again as a record of the type changes", async () => {
		const host = document.createElement("test-targets-host") as TargetsHost;
		document.body.appendChild(host);
		host.targets.follow([DELIVERY, LOGGED, INVOICE]);
		await vi.waitFor(() => expect(host.targets.counts).toHaveLength(2));
		expect(host.targets.counts[0]?.counts.map(({ status }) => status)).toEqual(STATUSES);
		expect(counted, "each status of each type is counted once").toHaveBeenCalledTimes(STATUSES.length * 2);
		expect(peak, "the page reads one count at a time, so its counts don't fill the store's queue ahead of a reader's own read").toBe(1);
		held.saturated = true;
		for (const onBatch of subscribed) onBatch([writeOf("Note")]);
		expect(counted, "a change of another type doesn't count again").toHaveBeenCalledTimes(STATUSES.length * 2);
		for (const onBatch of subscribed) onBatch([writeOf(LOGGED)]);
		expect(counted, "a change of a type a group holds back doesn't count again, nor is it counted").toHaveBeenCalledTimes(STATUSES.length * 2);
		for (const onBatch of subscribed) onBatch([writeOf(DELIVERY)]);
		await vi.waitFor(() => expect(counted, "a write of one type counts that type's statuses alone").toHaveBeenCalledTimes(STATUSES.length * 3));
		await vi.waitFor(() => expect(host.targets.counts[0]?.counts[0]?.count).toEqual({ total: 3, saturated: true }));
		for (let batch = 0; batch < 4; batch++) for (const onBatch of subscribed) onBatch([writeOf(DELIVERY)]);
		await vi.waitFor(() => expect(live).toBe(0));
		await vi.waitFor(() => expect(counted, "the batches during one read cause one more").toHaveBeenCalledTimes(STATUSES.length * 5));
		for (const onReconnect of reconnected) onReconnect();
		await vi.waitFor(() => expect(counted, "the stream opening again counts every type").toHaveBeenCalledTimes(STATUSES.length * 7));
		host.remove();
	});
});
