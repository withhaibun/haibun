// @vitest-environment jsdom
/** The source of a query's rows reads where a record of them is now by the query itself, so a list keeps its reader at that record as others arrive before it. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { pageBound } from "@haibun/core/lib/quad-types.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf, declareGraphSpec, GRAPH_READ_STEPS, type TCatalogSpec } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { querySource } from "./read-controller.js";

const SPEC: TCatalogSpec = { types: ["Mail"], rels: { Mail: { subject: "name" } }, edgeRanges: {} };
const mail = (id: string) => ({ "@id": recordIri("Mail", id), "@type": "Mail", id, subject: id });
const PAGE_ROWS = 2;
const REFUSED = "the store has no room for the read";

describe("the source of a query's rows", () => {
	let handle: TShuTestHandle;
	/** Returns what the site states of where the record a query places is. */
	let placed: (query: Record<string, unknown>) => number | undefined;
	const queries: Record<string, unknown>[] = [];
	const stated = {
		label: "Mail",
		accessLevel: AccessQuery.all,
		expression: 'subject value "hello"',
		sortBy: "subject",
		sortOrder: "asc" as const,
		bound: pageBound(PAGE_ROWS),
		offset: PAGE_ROWS,
		present: READ_PRESENTATION.card,
		corrections: true as const,
	};
	const held = { vertices: [mail("m2"), mail("m3")], ...counted(4) };

	beforeEach(() => {
		endPage();
		queries.length = 0;
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown(GRAPH_READ_STEPS, {}, catalogOf(SPEC));
				const query = params.query as Record<string, unknown>;
				queries.push(query);
				const at = placed(query);
				return { vertices: [mail("m0")], ...counted(1), ...(at === undefined ? {} : { placed: at }) };
			},
		});
		declareGraphSpec(SPEC);
	});
	afterEach(() => handle.teardown());

	it("reads the position of a row's record in the query's own order, without the cards and corrections its rows show", async () => {
		placed = () => 7;
		expect(await querySource(stated, held, PAGE_ROWS).indexOf?.(mail("m3"))).toBe(7);
		const { present: _cards, corrections: _corrections, ...rows } = stated;
		expect(queries).toEqual([{ ...rows, bound: pageBound(1), offset: 0, skipCount: true, placing: "m3" }]);
	});

	it("states no position for a record the query doesn't return, or whose read is refused, which it states in a warning", async () => {
		placed = () => undefined;
		expect(await querySource(stated, held, PAGE_ROWS).indexOf?.(mail("m3"))).toBeUndefined();
		const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		placed = () => {
			throw new Error(REFUSED);
		};
		expect(await querySource(stated, held, PAGE_ROWS).indexOf?.(mail("m3"))).toBeUndefined();
		expect(warned.mock.calls.flat().join(" ")).toContain(REFUSED);
		warned.mockRestore();
	});

	it("doesn't read a position among the records a term ranks", () => {
		expect(querySource({ ...stated, textQuery: "hello" }, held, PAGE_ROWS).indexOf).toBeUndefined();
	});
});
