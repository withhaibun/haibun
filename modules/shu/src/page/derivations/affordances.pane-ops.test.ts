import { HYPERMEDIA, TRACE_SEQ_PATH } from "@haibun/core/lib/domains/protocol.js";
import { DOMAIN_VIEW_LINK } from "../../domains/view-link.js";
import { describe, expect, it } from "vitest";
import { paneOpsFor } from "./affordances.js";
import type { TEvent } from "../ports.js";
import { SHU_TAG } from "../../domains/elements.js";

/** A completed step-end lifecycle event whose products open the given component view. */
const openEvent = (id: string, component: string, over: Record<string, unknown> = {}): TEvent =>
	({
		id,
		timestamp: 100,
		level: "info",
		kind: "lifecycle",
		type: "step",
		stage: "end",
		status: "completed",
		products: { products: { [HYPERMEDIA.VIEW]: component, [HYPERMEDIA.COMPONENT]: component, description: component } },
		...over,
	}) as unknown as TEvent;

describe("the steps that act as view commands", () => {
	it("a step a reader can see in the log yields one open op", () => {
		expect([...paneOpsFor([openEvent("ev-1", SHU_TAG.UNIFICATION)]).values()]).toEqual([expect.objectContaining({ tag: SHU_TAG.UNIFICATION })]);
	});

	it("a trace-level substep doesn't yield an op, so a view refetching its own data does not reopen itself", () => {
		expect(paneOpsFor([openEvent("ev-1", SHU_TAG.UNIFICATION, { level: "trace" })]).size).toBe(0);
	});

	it("within one batch, repeats of the same pane collapse to the latest op while distinct panes each keep theirs", () => {
		expect([...paneOpsFor([openEvent("ev-1", "pane-a"), openEvent("ev-2", "pane-b"), openEvent("ev-3", "pane-a")]).keys()]).toEqual(["pane-a", "pane-b"]);
	});

	it("a step that returns a view's address yields the address with the path of the step's record, by which the call that returned it offers it", () => {
		const href = `#?col=${SHU_TAG.MONITOR_COLUMN}`;
		const products = { href, [HYPERMEDIA.TYPE]: DOMAIN_VIEW_LINK, [HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN, [TRACE_SEQ_PATH]: [0, -1, 60] };
		expect([...paneOpsFor([openEvent("ev-1", SHU_TAG.MONITOR_COLUMN, { products })]).entries()]).toEqual([
			[SHU_TAG.MONITOR_COLUMN, { href, offered: [{ path: [0, -1, 60], href }] }],
		]);
	});

	it("two steps of one batch that return addresses of one view yield the latest address to follow, and each step's own address for its call to offer", () => {
		const linked = (id: string, href: string, path: number[]) =>
			openEvent(id, SHU_TAG.MONITOR_COLUMN, { products: { href, [HYPERMEDIA.TYPE]: DOMAIN_VIEW_LINK, [HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN, [TRACE_SEQ_PATH]: path } });
		const [first, latest] = [`#?col=${SHU_TAG.MONITOR_COLUMN}&at=1`, `#?col=${SHU_TAG.MONITOR_COLUMN}&at=2`];
		expect([...paneOpsFor([linked("ev-1", first, [0, -1, 60]), linked("ev-2", latest, [0, -1, 61])]).values()]).toEqual([
			{
				href: latest,
				offered: [
					{ path: [0, -1, 60], href: first },
					{ path: [0, -1, 61], href: latest },
				],
			},
		]);
	});

	it("non-step-end events and product-less step-ends don't yield an op", () => {
		const events = [
			{ id: "log-1", timestamp: 1, kind: "log", level: "info" },
			{ id: "ev-9", timestamp: 2, kind: "lifecycle", type: "step", stage: "end", status: "completed", level: "info" },
		] as unknown as TEvent[];
		expect(paneOpsFor(events).size).toBe(0);
	});
});
