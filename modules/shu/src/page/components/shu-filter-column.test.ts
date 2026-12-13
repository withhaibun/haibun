// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { declareSpec } from "../../test/catalog-fixture.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ShuFilterColumn } from "./shu-filter-column.js";

const reads: unknown[] = [];
vi.mock("../controllers/read-controller.js", async (actual) => ({
	...(await actual<typeof import("../controllers/read-controller.js")>()),
	queryRead: (query: unknown) => {
		reads.push(query);
		return Promise.resolve({ ok: true, value: { vertices: [], total: 0, saturated: false } });
	},
}));
const requested: unknown[] = [];
vi.mock("../controllers/pane-controller.js", async (actual) => ({
	...(await actual<typeof import("../controllers/pane-controller.js")>()),
	requestPaneFrom: (_from: unknown, pane: unknown) => requested.push(pane),
}));

const QUERY = "{Issuer:did:a, Issuer:did:b}";

beforeAll(() =>
	declareSpec({ types: ["Issuer"], idFields: { Issuer: "did" }, rels: { Issuer: { did: "identifier" } }, edgeRanges: {}, queryable: {}, validTimeFields: {}, ui: {} }),
);

describe("a column opened at a query", () => {
	it("reads the records the query selects, shows the query, and opens the query a reader changes it to", async () => {
		const column = new ShuFilterColumn();
		document.body.appendChild(column);
		await column.openQuery("Issuer", QUERY);
		expect(reads).toMatchObject([{ label: "Issuer", expression: QUERY }]);
		await column.updateComplete;
		const field = column.shadowRoot?.querySelector<HTMLInputElement>(concernSelector({ concern: SHU_CONCERNS["filter-query"] }));
		expect(field?.value).toBe(QUERY);
		if (!field) throw new Error("the column doesn't show its query");
		field.value = "{Issuer:did:a}";
		field.dispatchEvent(new Event("change"));
		expect(requested).toEqual([{ paneType: "filter-query", persistedAs: "Issuer", expression: "{Issuer:did:a}" }]);
		expect(column.paneSubject()).toEqual([expect.objectContaining({ expression: QUERY })]);
	});
});
