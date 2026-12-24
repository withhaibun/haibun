// @vitest-environment jsdom
/** A reader should be able to tell a stored copy from a fresh one: an individual served from the session copy or, when
 *  the server cannot be reached, the persisted browser store carries such a claim; a freshly fetched one doesn't. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ShuEntityColumn } from "./shu-entity-column.js";

import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TAG } from "../../domains/elements.js";

const badge = (el: ShuEntityColumn): string | undefined => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-from-store"]))?.textContent ?? undefined;

describe("shu-entity-column stored-copy indication", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		handle = setupShuTest({
			dispatch: makeEntityDispatch({
				entity: () => ({
					vertex: { "@id": recordIri("Task", "t1"), title: "a task" },
					edges: [],
					incomingCount: { total: 0, saturated: false },
					stale: { invalidation: null },
					corrected: { correction: null },
					taskStates: { tasks: [] },
				}),
			}),
		});
	});
	afterEach(() => handle.teardown());

	const open = async (): Promise<ShuEntityColumn> => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		await el.updateComplete;
		return el;
	};

	it("doesn't make a claim about a freshly fetched individual", async () => {
		const el = await open();
		expect(badge(el)).toBeUndefined();
	});

	it("indicates it while a second view shows the copy already held, until the read of that view returns", async () => {
		await open(); // resolves and holds it
		const second = document.body.appendChild(new ShuEntityColumn());
		const opening = second.open("t1", "Task");
		await second.updateComplete;
		expect(badge(second)).toContain("copy held this session");
		await opening;
		await second.updateComplete;
		expect(badge(second)).toBeUndefined();
	});
});
