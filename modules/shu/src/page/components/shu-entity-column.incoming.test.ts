// @vitest-environment jsdom
/** A record shows the records that reach it, in a group for each relation that points at its type, with the count and a card for each
 *  of the first records, and each card's headline opens its record. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { CARD_KEY } from "@haibun/core/lib/steps/domains/card-projection.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { makeEntityDispatch, mounted, refusalsIn, setupShuTest, stepsShown, type TShuTestHandle, stepNames } from "../../test/setup.js";
import { catalogOf, GRAPH_READ_STEPS, type TCatalogSpec } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";

const SPEC: TCatalogSpec = {
	types: ["Person", "Mail", "Note"],
	rels: { Person: { name: "name" }, Mail: { subject: "name", from: "linksTo" }, Note: { subject: "name", about: "linksTo" } },
	edgeRanges: { Mail: { from: ["Person"] }, Note: { about: ["Person"] } },
	titledBy: { Mail: { key: "subject", through: false } },
};
const GRAPH_QUERY = GRAPH_READ_STEPS.filter(({ stepName }) => stepName === "graphQuery");
const REFUSED = "the store has no room for the read";
const CARDS = [1, 2].map((at) => ({
	"@id": recordIri("Mail", `m${at}`),
	id: `m${at}`,
	subject: `mail ${at}`,
	generatedAtTime: "2026-12-01T10:00:00.000Z",
	[CARD_KEY]: { refs: {} },
}));

describe("shu-entity-column the records that reach it", () => {
	let handle: TShuTestHandle;
	const queries: unknown[] = [];
	/** The edge whose read the site refuses. */
	let refused: string | undefined;
	/** The records that reach the record, as the store holds them. */
	let held: typeof CARDS;
	beforeEach(() => {
		refused = undefined;
		held = CARDS;
		endPage();
		queries.length = 0;
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const inner = makeEntityDispatch({
			entity: () => ({
				vertex: { "@id": recordIri("Person", "p1"), id: "p1", name: "Partner" },
				edges: [],
				incomingCount: counted(held.length),
				stale: { invalidation: null },
				corrected: { correction: null },
				modelDerived: { verdict: VERDICT.refuted },
				taskStates: { tasks: [] },
			}),
			concerns: catalogOf(SPEC),
		});
		handle = setupShuTest({
			dispatch: (method, params, link) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD)
					return stepsShown([...GRAPH_QUERY, { ...stepNames("GraphStepper", "getIndividualWithEdges"), pattern: "get vertex {label} {id}" }], {}, catalogOf(SPEC));
				if (method === GRAPH_QUERY[0]?.method) {
					queries.push(params);
					if (refused !== undefined && JSON.stringify(params).includes(`"via":["${refused}"]`)) throw new Error(REFUSED);
					return { vertices: held, ...counted(held.length) };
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
			if (!found)
				throw new Error(
					`the group isn't shown yet: ${queries.length} queries ${JSON.stringify(el.shadowRoot?.querySelector<HTMLElement & { refusal?: unknown }>(`.incoming ${SHU_TAG.REFUSAL}`)?.refusal)}`,
				);
			return found;
		});
		expect(group.querySelectorAll(SHU_TAG.RECORD_CARD)).toHaveLength(CARDS.length);
		expect(group.querySelector(".ref-count")?.textContent).toBe(`(${CARDS.length})`);
		expect(JSON.stringify(queries[0])).toContain('"via":["from"]');
	});

	it("reads its groups again where the record is read again, so a record written since shows beside the count", async () => {
		held = CARDS.slice(0, 1);
		const el = await mounted(new ShuEntityColumn());
		await el.open("p1", "Person");
		const cards = () => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-incoming"]("Mail:from")))?.querySelectorAll(SHU_TAG.RECORD_CARD).length;
		await vi.waitFor(() => expect(cards()).toBe(1));
		held = CARDS;
		await el.open("p1", "Person");
		await vi.waitFor(() => expect(cards()).toBe(CARDS.length));
	});

	it("draws the refusal of one group's read beside the groups the other reads returned", async () => {
		refused = "about";
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("p1", "Person");
		await vi.waitFor(() => expect(refusalsIn(el)).toMatchObject([{ error: expect.stringContaining(REFUSED) }]));
		expect([...(el.shadowRoot?.querySelectorAll("[data-concern-key]") ?? [])].map((group) => group.getAttribute("data-concern-key")).filter((key) => key?.includes(":"))).toEqual([
			"Mail:from",
		]);
	});
});
