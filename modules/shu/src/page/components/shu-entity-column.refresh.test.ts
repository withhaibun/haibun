// @vitest-environment jsdom
// The open column must never go stale: it holds its individual through the entity handle, whose store merges live
// observations into the held copy in place; the column re-renders from that copy without a per-change refetch.
// Observations for other subjects are ignored. The store's merge/notify is covered by entity-controller.records.test.ts;
// this exercises only the column's subscribe-and-rerender wiring.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ShuEntityColumn } from "./shu-entity-column.js";

import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access } from "@haibun/core/lib/domains/resources.js";

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
const observation = (subject: string, predicate: string, object: string): Record<string, unknown> =>
	quadObservation(`${subject}.q`, 1, [{ accessLevel: Access.private, subject, predicate, object, namedGraph: "Task", timestamp: 1 }]);
const titleOf = (el: ShuEntityColumn): string | null | undefined => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("title")))?.textContent;

describe("shu-entity-column live refresh", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest({
			dispatch: makeEntityDispatch({
				entity: () => ({
					vertex: { "@id": "t1", title: "before", note: "x" },
					edges: [],
					incomingCount: { total: 0, saturated: false },
					stale: { invalidation: null },
					corrected: { correction: null },
					taskStates: { tasks: [] },
				}),
			}),
		});
	});
	afterEach(() => {
		endPage();
		handle.teardown();
	});

	const openSeeded = async (): Promise<ShuEntityColumn> => {
		const el = document.body.appendChild(new ShuEntityColumn()); // onConnected subscribes through the entity handle
		await el.open("t1", "Task");
		await flush();
		return el;
	};

	it("re-renders from the merged copy when an observation arrives for its open subject", async () => {
		const el = await openSeeded();
		expect(titleOf(el)).toBe("before");
		handle.emit(observation("t1", "title", "after"));
		await flush();
		expect(titleOf(el)).toBe("after");
	});

	it("ignores observations for a different subject", async () => {
		const el = await openSeeded();
		handle.emit(observation("other", "title", "after"));
		await flush();
		expect(titleOf(el)).toBe("before");
	});
});
