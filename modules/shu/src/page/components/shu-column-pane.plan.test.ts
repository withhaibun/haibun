// @vitest-environment jsdom
/** A pane that shows one record offers in its actions, once, to plan a path to the record. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { makeEntityDispatch, pressAction, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { PLAN_A_PATH_SAID, type ShuColumnPane } from "./shu-column-pane.js";
import { ShuEntityColumn } from "./shu-entity-column.js";

const TASK = "Task";

describe("a pane that shows one record", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		const vertex = { "@id": recordIri(TASK, "t1"), "@type": TASK, id: "t1", title: "a task" };
		const read = {
			vertex,
			edges: [],
			incomingCount: { total: 0, saturated: false },
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		};
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: () => read, concerns: catalogOf({ types: [TASK], rels: { [TASK]: { id: "identifier", title: "name" } } }) }) });
	});
	afterEach(() => {
		document.body.replaceChildren();
		handle.teardown();
	});

	it("offers to plan a path to the record in its actions, which opens the record's entry, and offers none where it shows no record", async () => {
		const pane = document.body.appendChild(document.createElement(SHU_TAG.COLUMN_PANE)) as ShuColumnPane;
		const view = pane.appendChild(new ShuEntityColumn());
		await pane.updateComplete;
		const offered = () => pane.columnActions().filter(({ concern }) => concern.concern === SHU_CONCERNS["entity-plan"]);
		expect(offered()).toEqual([]);
		await view.open("t1", TASK);
		await view.updateComplete;
		const [plan, another] = offered();
		expect([plan?.label, another]).toEqual([PLAN_A_PATH_SAID, undefined]);
		const opened = followPaneRequests();
		pressAction(plan);
		opened.stop();
		expect(opened.requested).toEqual([{ paneType: "path", plan: recordCriterionAddress({ persistedAs: TASK, id: "t1" }) }]);
	});
});
