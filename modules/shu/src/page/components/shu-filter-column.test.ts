// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { declareSpec } from "../../test/catalog-fixture.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ShuFilterColumn } from "./shu-filter-column.js";
import { serveThePage } from "../../test/setup.js";
import { pressSortHeader } from "../../test/sorted-reads.js";

const { reads } = vi.hoisted(() => ({ reads: [] as unknown[] }));
vi.mock("../controllers/read-controller.js", async (actual) => {
	const { sortedReads } = await import("../../test/sorted-reads.js");
	const { recordIri } = await import("@haibun/core/lib/records/derivations/record-iri.js");
	const { read } = sortedReads([
		{ "@id": recordIri("Issuer", "did:a"), "@type": "Issuer", name: "b" },
		{ "@id": recordIri("Issuer", "did:b"), "@type": "Issuer", name: "a" },
	]);
	return {
		...(await actual<typeof import("../controllers/read-controller.js")>()),
		queryWindowRead: (query: Parameters<typeof read>[0]) => {
			reads.push(query);
			return read(query);
		},
	};
});
const requested: unknown[] = [];
vi.mock("../controllers/pane-controller.js", async (actual) => ({
	...(await actual<typeof import("../controllers/pane-controller.js")>()),
	requestPaneFrom: (_from: unknown, pane: unknown) => requested.push(pane),
}));

const QUERY = "{Issuer:did:a, Issuer:did:b}";

beforeAll(serveThePage);
beforeAll(() =>
	declareSpec({
		types: ["Issuer"],
		idFields: { Issuer: "did" },
		rels: { Issuer: { did: "identifier", name: "name" } },
		edgeRanges: {},
		queryable: { Issuer: ["name"] },
		validTimeFields: {},
		ui: {},
	}),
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

describe("a column's sort headers", () => {
	it("read the column's query again from its first row in the order a header states, and the header states that order", async () => {
		const column = new ShuFilterColumn();
		document.body.appendChild(column);
		await column.openQuery("Issuer", QUERY);
		await column.updateComplete;
		reads.length = 0;
		expect(await pressSortHeader(column, "name")).toEqual({ ids: ["did:b", "did:a"], sort: "ascending" });
		expect(reads).toMatchObject([{ label: "Issuer", expression: QUERY, sortBy: "name", sortOrder: "asc", offset: 0 }]);
		expect(await pressSortHeader(column, "name")).toEqual({ ids: ["did:a", "did:b"], sort: "descending" });
	});
});
