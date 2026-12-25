// @vitest-environment jsdom
/** A record a reader opens by name while the page shows a window of time: the record stays readable outside the window, under a notice whose controls show a window
 *  that holds it, and its own read takes no window. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { arriveAt, makeEntityDispatch, mounted, setupShuTest, stepNames, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { pageWindow, pageWindowStated } from "../controllers/page-window-controller.js";
import { SCOPE_NOTICE } from "./shu-scope-notice.js";
import { ShuEntityColumn } from "./shu-entity-column.js";

/** The step a page reads its lists by, which reads whether a window holds a record. */
const QUERY_STEP = { ...stepNames("GraphStepper", "graphQuery"), pattern: "graph query {query}" };
const WRITTEN_AT = "2026-12-15T09:00:00.000Z";
const ENDS = "2026-12-15T15:00:00.000Z";
const TITLE = "bread order";

describe("a record outside the page's window of time", () => {
	let handle: TShuTestHandle;
	let asked: Array<{ named?: string[]; window?: { from?: string } }>;
	beforeEach(() => {
		endPage();
		arriveAt("");
		asked = [];
		const entity = makeEntityDispatch({
			entity: () => ({
				vertex: { "@id": "t1", id: "t1", title: TITLE, [LinkRelations.GENERATED_AT_TIME.rel]: WRITTEN_AT },
				edges: [],
				incomingCount: { total: 0, saturated: false },
				stale: { invalidation: null },
				corrected: { correction: null },
				modelDerived: { verdict: VERDICT.refuted },
				taskStates: { tasks: [] },
			}),
			asks: { steps: [QUERY_STEP], domains: {}, concerns: buildConcernCatalog({}, []) },
		});
		handle = setupShuTest({
			dispatch: (method, params, link) => {
				if (method !== QUERY_STEP.method) return entity(method, params, link);
				const query = params.query as (typeof asked)[number];
				asked.push(query);
				const holds = query.window?.from === undefined || query.window.from <= WRITTEN_AT;
				return { vertices: holds ? [{ "@type": "Task", "@id": "t1", id: "t1" }] : [], total: holds ? 1 : 0, saturated: false };
			},
		});
	});
	afterEach(() => handle.teardown());

	const notice = (el: ShuEntityColumn): Element | null | undefined => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scope-notice"](SCOPE_NOTICE.outside)));
	const control = (el: ShuEntityColumn, does: "now" | "include"): HTMLButtonElement | null | undefined =>
		notice(el)?.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["scope-notice-control"](does)));

	it("is read whole under a notice, and is without it once the reader includes the record's time", async () => {
		arriveAt(`#?at=${encodeURIComponent(ENDS)}&span=4h`);
		const el = await mounted(new ShuEntityColumn());
		await el.open("t1", "Task");
		await vi.waitFor(() => expect(notice(el)?.textContent).toContain("outside the window of time"));
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("title")))?.textContent).toContain(TITLE);
		expect(asked.at(-1)).toMatchObject({ named: ["t1"], window: { from: "2026-12-15T11:00:00.000Z", to: ENDS } });
		expect(control(el, "now")).not.toBeNull();
		control(el, "include")?.click();
		await vi.waitFor(() => expect(notice(el)).toBeNull());
		expect([pageWindow()?.from, pageWindowStated()?.at]).toEqual([WRITTEN_AT, ENDS]);
	});

	it("isn't read for where the page shows every time", async () => {
		const el = await mounted(new ShuEntityColumn());
		await el.open("t1", "Task");
		await el.updateComplete;
		expect([notice(el), asked]).toEqual([null, []]);
	});
});
