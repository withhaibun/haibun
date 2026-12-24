// @vitest-environment jsdom
/** A ticker's record lists the types it works over, each with a link to its records at each status and their count. A count that was refused
 *  states its refusal under its type, so a reader doesn't take a link without a count for a type without records. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { RefusedCall } from "@haibun/core/lib/rpc-wire.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TAG } from "../../domains/elements.js";
import { clearStoredFields, makeEntityDispatch, manualClock, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { endPage } from "../adapters/page-held.js";
import { ASKING } from "../ask/components/chat-pane.test-fake.js";
import { installClock } from "../root.js";
import { ShuEntityColumn } from "./shu-entity-column.js";

const [TICKER, DELIVERY, INVOICE] = ["Ticker", "Delivery", "Invoice"];
const [WORKS_OVER, STATUS] = ["targetCollection", "actionStatus"];
const REFUSED = "the site refuses the count of the invoices";
const DENSITY = { method: "GraphStepper-density", stepperName: "GraphStepper", stepName: "density", pattern: "density {query}" };

/** The catalog of a ticker that works over two types, whose schemas state the values of their status. */
const CONCERNS = (() => {
	const stated = { [STATUS]: LinkRelations.ACTION_STATUS.rel };
	const catalog = catalogOf({
		types: [TICKER, DELIVERY, INVOICE],
		rels: { [TICKER]: { [WORKS_OVER]: LinkRelations.TARGET_COLLECTION.rel }, [DELIVERY]: stated, [INVOICE]: stated },
		edgeRanges: { [TICKER]: { [WORKS_OVER]: [DELIVERY, INVOICE] } },
	});
	const jsonSchema = { properties: { [STATUS]: { enum: [ACTION_STATUS.potential, ACTION_STATUS.completed] } } };
	return { ...catalog, persisted: Object.fromEntries(Object.entries(catalog.persisted).map(([type, concern]) => [type, type === TICKER ? concern : { ...concern, jsonSchema }])) };
})();

describe("the records a ticker works over, in its view", () => {
	let handle: TShuTestHandle;
	let time: ReturnType<typeof manualClock>;
	beforeEach(() => {
		provideLayout();
		endPage();
		time = manualClock(0);
		installClock(time.clock);
		const vertex = { "@id": recordIri(TICKER, "nightly"), id: "nightly", [WORKS_OVER]: [DELIVERY, INVOICE] };
		const entity = () => ({ vertex, edges: [], incomingCount: counted(0), stale: { invalidation: null }, corrected: { correction: null }, taskStates: { tasks: [] } });
		const dispatch = makeEntityDispatch({ entity, concerns: CONCERNS, asks: { ...ASKING, steps: [...ASKING.steps, DENSITY] } });
		handle = setupShuTest({
			dispatch: (method, params, link) => {
				if (method !== DENSITY.method) return dispatch(method, params, link);
				if ((params.query as { label: string }).label === INVOICE) throw new RefusedCall({ error: REFUSED, verdict: VERDICT.refuted });
				return { buckets: [{ [ACTION_STATUS.potential]: 3 }] };
			},
		});
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	it("states the count of each status a type's records hold, and the refusal of a count that was refused under its type", async () => {
		const column = document.body.appendChild(new ShuEntityColumn());
		await column.open("nightly", TICKER);
		await time.idle();
		await column.updateComplete;
		const lines = [...(column.shadowRoot?.querySelectorAll(".roles-explanation .role-row") ?? [])];
		expect(lines.map((line) => line.textContent.replace(/\s+/g, " ").trim())).toEqual([
			`${DELIVERY} ${ACTION_STATUS.potential} (3) · ${ACTION_STATUS.completed} (0)`,
			`${INVOICE} ${ACTION_STATUS.potential} · ${ACTION_STATUS.completed}`,
		]);
		const refusals = [...(column.shadowRoot?.querySelectorAll<HTMLElement & { refusal: { error: string } }>(SHU_TAG.REFUSAL) ?? [])];
		expect(refusals.map(({ refusal, previousElementSibling }) => [refusal.error, previousElementSibling])).toEqual([[REFUSED, lines[1]]]);
	});
});
