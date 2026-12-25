// @vitest-environment jsdom
/** A record's column links the pane of the paths to the record. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { paneHref } from "../derivations/pane-kinds.js";
import { PLAN_A_PATH_SAID } from "./plan-link.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { SHU_TAG } from "../../domains/elements.js";
import { catalogOf } from "../../test/catalog-fixture.js";

const TASK = "Task";

describe("shu-entity-column planning a path", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const vertex = { id: "t1", title: "a task" };
		const read = {
			vertex,
			edges: [],
			incomingCount: { total: 0, saturated: false },
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		};
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: () => read, concerns: catalogOf({ types: [TASK] }) }) });
	});
	afterEach(() => handle.teardown());

	it("links the pane of the paths to the record", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", TASK);
		await el.updateComplete;
		const plan = el.shadowRoot?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["entity-plan"]));
		expect(plan?.textContent.trim()).toBe(PLAN_A_PATH_SAID);
		expect(plan?.getAttribute("href")).toBe(paneHref({ paneType: "path", plan: recordCriterionAddress({ persistedAs: TASK, id: "t1" }) }));
	});
});
