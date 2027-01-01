// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { Access, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EVENT_KIND, EVENT_TYPE, LIFECYCLE_STAGE } from "@haibun/core/lib/domains/protocol.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TEvent } from "../ports.js";

const PROPOSAL = "Proposal";
/** The batches the controller's stream subscription receives, which a test sends. */
const subscribed: Array<(events: TEvent[]) => void> = [];
/** What the stream opening again after a break calls, which a test calls. */
const reconnected: Array<() => void> = [];
vi.mock("./event-stream-controller.js", () => ({
	hasEventStream: () => true,
	subscribeBatchedEvents: ({ onBatch, onReconnect }: { onBatch: (events: TEvent[]) => void; onReconnect: () => void }) => (
		subscribed.push(onBatch), reconnected.push(onReconnect), () => undefined
	),
}));
const { TypeChangesController } = await import("./type-changes-controller.js");

const changed = vi.fn();
/** The types the host follows, which a test sets. */
let following: ReadonlySet<string> = new Set([PROPOSAL, SEQ_PATH_LABEL]);
class FollowingHost extends LitElement {
	changes = new TypeChangesController(this, () => following, changed);
}
if (!customElements.get("test-following-host")) customElements.define("test-following-host", FollowingHost);

/** An event that reports a quad of a record of `graph`. */
const writeOf = (graph: string): TEvent =>
	quadObservation("w.q", 1, [{ accessLevel: Access.confidential, subject: "p-1", predicate: "actionStatus", object: "x", namedGraph: graph, timestamp: 1 }]) as unknown as TEvent;

/** The event of a step that ends. */
const STEP_END = { id: "0.1", kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.step, stage: LIFECYCLE_STAGE.end } as unknown as TEvent;

describe("TypeChangesController", () => {
	it("reports a batch that writes a record of a followed type, and none that writes other types alone or reaches a view that follows no type", () => {
		const host = document.createElement("test-following-host") as FollowingHost;
		document.body.appendChild(host);
		for (const onBatch of subscribed) onBatch([writeOf("Note")]);
		expect(changed, "a record of another type starts no read").not.toHaveBeenCalled();
		for (const onBatch of subscribed) onBatch([writeOf(PROPOSAL)]);
		expect(changed, "a record of a followed type does").toHaveBeenCalledTimes(1);
		for (const onReconnect of reconnected) onReconnect();
		expect(changed, "the stream opening again after a break").toHaveBeenCalledTimes(2);
		for (const onBatch of subscribed) onBatch([STEP_END]);
		expect(changed, "a step's end states its record, which a store that doesn't announce its writes leaves unsaid").toHaveBeenCalledTimes(3);
		following = new Set();
		for (const onBatch of subscribed) onBatch([writeOf(PROPOSAL), STEP_END]);
		for (const onReconnect of reconnected) onReconnect();
		expect(changed, "a view that follows no type reads nothing").toHaveBeenCalledTimes(3);
		host.remove();
	});
});
