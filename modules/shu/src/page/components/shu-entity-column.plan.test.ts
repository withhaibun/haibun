// @vitest-environment jsdom
/** A record's column links the Unification view at the address that plans a path to the record. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PLAN_A_PATH_SAID } from "./plan-link.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { UNIFICATION_PARAM, SHU_TAG } from "../../domains/elements.js";
import { catalogOf } from "../../test/catalog-fixture.js";

const TASK = "Task";

describe("shu-entity-column planning a path", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const vertex = { id: "t1", title: "a task" };
		const read = { vertex, edges: [], incomingCount: { total: 0, saturated: false }, stale: { invalidation: null }, corrected: { correction: null }, taskStates: { tasks: [] } };
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: () => read, concerns: catalogOf({ types: [TASK] }) }) });
	});
	afterEach(() => handle.teardown());

	it("links the Unification view at the address that plans a path to the record", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", TASK);
		await el.updateComplete;
		const plan = el.shadowRoot?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["entity-plan"]));
		expect(plan?.textContent.trim()).toBe(PLAN_A_PATH_SAID);
		expect(plan?.getAttribute("href")).toContain(`${UNIFICATION_PARAM.PLAN}=${encodeURIComponent(recordCriterionAddress({ persistedAs: TASK, id: "t1" }))}`);
	});
});
