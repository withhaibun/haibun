// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TEvent } from "../ports.js";

const DELIVERY = "Delivery";
const STATUSES = ["schema:PotentialActionStatus", "schema:CompletedActionStatus"];
/** The batches the controller's stream subscription receives, which a test sends. */
const subscribed: Array<(events: TEvent[]) => void> = [];
/** The count each read returns, which a test sets. */
const held = { total: 3, saturated: false };
const counted = vi.fn((_label: string, _expression: string) => Promise.resolve({ ok: true as const, value: { ...held } }));
vi.mock("./read-controller.js", () => ({ statusCountRead: (label: string, expression: string) => counted(label, expression) }));
vi.mock("./event-stream-controller.js", () => ({
	hasEventStream: () => true,
	subscribeBatchedEvents: ({ onBatch }: { onBatch: (events: TEvent[]) => void }) => (subscribed.push(onBatch), () => undefined),
}));
vi.mock("./catalog-controller.js", () => ({
	getConcernCatalog: () => ({ persisted: { [DELIVERY]: { jsonSchema: { properties: { actionStatus: { enum: STATUSES } } } } } }),
	getRels: (type: string) => (type === DELIVERY ? { actionStatus: LinkRelations.ACTION_STATUS.rel } : undefined),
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
		host.targets.follow([DELIVERY]);
		await vi.waitFor(() => expect(host.targets.counts).toHaveLength(1));
		expect(host.targets.counts[0]?.counts.map(({ status }) => status)).toEqual(STATUSES);
		expect(counted).toHaveBeenCalledTimes(STATUSES.length);
		held.saturated = true;
		for (const onBatch of subscribed) onBatch([writeOf("Note")]);
		expect(counted, "a change of another type doesn't count again").toHaveBeenCalledTimes(STATUSES.length);
		for (const onBatch of subscribed) onBatch([writeOf(DELIVERY)]);
		await vi.waitFor(() => expect(host.targets.counts[0]?.counts[0]?.count).toEqual({ total: 3, saturated: true }));
		host.remove();
	});
});
