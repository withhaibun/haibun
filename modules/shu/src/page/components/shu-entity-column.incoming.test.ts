// @vitest-environment jsdom
/** A record shows the records that reach it, in a group for each relation that points at its type, with the count and a card for each
 *  of the first records, and each card's headline opens its record. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { heldRecordIri } from "@haibun/core/lib/test/declared-types.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { CARD_KEY } from "@haibun/core/lib/steps/domains/card-projection.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { makeEntityDispatch, setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf, GRAPH_READ_STEPS, type TCatalogSpec } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";

const SPEC: TCatalogSpec = {
	types: ["Person", "Mail"],
	rels: { Person: { name: "name" }, Mail: { subject: "name", from: "linksTo" } },
	edgeRanges: { Mail: { from: ["Person"] } },
	titledBy: { Mail: { key: "subject", through: false } },
};
const GRAPH_QUERY = GRAPH_READ_STEPS.filter(({ stepName }) => stepName === "graphQuery");
const CARDS = [1, 2].map((at) => ({
	"@id": heldRecordIri("Mail", `m${at}`),
	id: `m${at}`,
	subject: `mail ${at}`,
	generatedAtTime: "2026-12-01T10:00:00.000Z",
	[CARD_KEY]: { refs: {} },
}));

describe("shu-entity-column the records that reach it", () => {
	let handle: TShuTestHandle;
	const queries: unknown[] = [];
	beforeEach(() => {
		endPage();
		queries.length = 0;
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
		const inner = makeEntityDispatch({
			entity: () => ({
				vertex: { "@id": heldRecordIri("Person", "p1"), id: "p1", name: "Partner" },
				edges: [],
				incomingCount: counted(2),
				stale: { invalidation: null },
				corrected: { correction: null },
				taskStates: { tasks: [] },
			}),
			concerns: catalogOf(SPEC),
		});
		handle = setupShuTest({
			dispatch: (method, params, link) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD)
					return stepsShown(
						[
							...GRAPH_QUERY,
							{ method: "GraphStepper-getIndividualWithEdges", stepperName: "GraphStepper", stepName: "getIndividualWithEdges", pattern: "get vertex {label} {id}" },
						],
						{},
						catalogOf(SPEC),
					);
				if (method === GRAPH_QUERY[0]?.method) {
					queries.push(params);
					return { vertices: CARDS, ...counted(CARDS.length) };
				}
				return inner(method, params, link);
			},
		});
	});
	afterEach(() => handle.teardown());

	it("lists a group for each relation that reaches the record's type, with its count and a card for each record", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("p1", "Person");
		const group = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-incoming"]("Mail:from")));
			if (found === null || found === undefined)
				throw new Error(
					`the group isn't shown yet: ${queries.length} queries ${JSON.stringify((el.shadowRoot?.querySelector(".incoming shu-refusal") as unknown as { refusal?: unknown })?.refusal)}`,
				);
			return found;
		});
		expect(group.querySelectorAll(SHU_TAG.RECORD_CARD)).toHaveLength(CARDS.length);
		expect(group.querySelector(".ref-count")?.textContent).toBe(`(${CARDS.length})`);
		expect(JSON.stringify(queries[0])).toContain('"via":["from"]');
	});
});
