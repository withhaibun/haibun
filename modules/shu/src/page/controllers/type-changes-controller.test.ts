// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TEvent } from "../ports.js";

const PROPOSAL = "Proposal";
/** The batches the controller's stream subscription receives, which a test sends. */
const subscribed: Array<(events: TEvent[]) => void> = [];
vi.mock("./event-stream-controller.js", () => ({
	hasEventStream: () => true,
	subscribeBatchedEvents: ({ onBatch }: { onBatch: (events: TEvent[]) => void }) => (subscribed.push(onBatch), () => undefined),
}));
const { TypeChangesController } = await import("./type-changes-controller.js");

const changed = vi.fn();
let following: string | undefined = PROPOSAL;
class FollowingHost extends LitElement {
	changes = new TypeChangesController(this, () => following, changed);
}
if (!customElements.get("test-following-host")) customElements.define("test-following-host", FollowingHost);

/** An event that reports a quad of a record of `graph`. */
const writeOf = (graph: string): TEvent =>
	quadObservation("w.q", 1, [{ accessLevel: Access.private, subject: "p-1", predicate: "actionStatus", object: "x", namedGraph: graph, timestamp: 1 }]) as unknown as TEvent;

describe("TypeChangesController", () => {
	it("reports a batch that writes a record of the followed type, and none that writes another type or follows no type", () => {
		const host = document.createElement("test-following-host") as FollowingHost;
		document.body.appendChild(host);
		for (const onBatch of subscribed) onBatch([writeOf("Note")]);
		expect(changed, "a record of another type starts no read").not.toHaveBeenCalled();
		for (const onBatch of subscribed) onBatch([writeOf(PROPOSAL)]);
		expect(changed, "a record of the followed type does").toHaveBeenCalledTimes(1);
		following = undefined;
		for (const onBatch of subscribed) onBatch([writeOf(PROPOSAL)]);
		expect(changed, "a view that follows no type reads nothing").toHaveBeenCalledTimes(1);
		host.remove();
	});
});
