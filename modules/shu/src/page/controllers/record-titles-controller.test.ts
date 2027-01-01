// @vitest-environment jsdom
/** The titles of the records a view names and doesn't show: read once by type, titled by the display-label rule of each type, and read again once a write of one is announced. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Access, AccessQuery, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { MAX_REACHING_RECORDS } from "@haibun/core/lib/quad-types.js";
import { EDGES_FIELD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { nextTask, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { HISTORY, navigate } from "./route-controller.js";
import { FollowedTitles, linkTextOf, titleOfRecord } from "./record-titles-controller.js";

const queried = vi.fn();
vi.mock("./read-controller.js", async (original) => ({ ...(await original<typeof import("./read-controller.js")>()), queryRead: (query: unknown) => queried(query) }));

const WORKER = "did:key:zWorker";
const OTHER = "did:key:zOthers";
const record = (label: string, id: string, fields: Record<string, unknown>) => ({ "@type": label, "@id": recordIri(label, id), id, accessLevel: Access.unrestricted, ...fields });
const held = (vertices: Record<string, unknown>[]) => ({ ok: true, value: { vertices } });
const agent = { label: "Agent", id: WORKER };

describe("the title of a record a view names", () => {
	let page: TShuTestHandle;
	beforeEach(() => {
		queried.mockReset();
		page = setupShuTest({ may: () => true });
		declareGraphSpec({
			types: ["Agent", "Card", "Holder", PRINCIPAL_LABEL],
			rels: { Agent: { name: "name" }, Card: { holder: "linksTo" }, Holder: { name: "name" }, [PRINCIPAL_LABEL]: { name: "name" } },
			edgeRanges: { Card: { holder: ["Holder"] } },
			titledBy: {
				Agent: { key: "name", through: false },
				Card: { key: "holder", through: true },
				Holder: { key: "name", through: false },
				[PRINCIPAL_LABEL]: { key: "name", through: false },
			},
		});
	});
	afterEach(() => page.teardown());

	it("is its id until the page reads it, which it does once however many views name it", async () => {
		queried.mockResolvedValue(held([record("Agent", WORKER, { name: "local/1" })]));
		expect([titleOfRecord(agent), titleOfRecord(agent)]).toEqual([WORKER, WORKER]);
		await nextTask();
		expect(queried).toHaveBeenCalledTimes(1);
		expect(queried.mock.calls[0]?.[0]).toMatchObject({ label: "Agent", named: [WORKER], bound: { limit: 1 }, accessLevel: AccessQuery.all });
		expect(titleOfRecord(agent)).toBe("local/1");
	});

	it("is the title of the record an edge reaches, for a type that an edge titles", async () => {
		const edges = [{ type: "holder", direction: "out", target: record("Holder", "h1", { name: "Keiko" }) }];
		queried.mockResolvedValue(held([record("Card", "c1", { [EDGES_FIELD]: edges })]));
		titleOfRecord({ label: "Card", id: "c1" });
		await nextTask();
		expect(queried.mock.calls[0]?.[0]).toMatchObject({ withEdges: 1 });
		expect(titleOfRecord({ label: "Card", id: "c1" })).toBe("Keiko");
	});

	it("is hidden while a reader chose a level that doesn't reach the record", async () => {
		queried.mockResolvedValue(held([record("Agent", WORKER, { name: "local/1", accessLevel: Access.confidential })]));
		titleOfRecord(agent);
		await nextTask();
		expect(titleOfRecord(agent)).toBe("local/1");
		navigate({ access: AccessQuery.unrestricted }, { history: HISTORY.replace });
		expect(titleOfRecord(agent)).toBe(WORKER);
	});

	it("isn't read for a type the catalog doesn't declare, and is read in reads of at most the records one read follows edges from", async () => {
		queried.mockResolvedValue(held([]));
		titleOfRecord({ label: "Undeclared", id: "r1" });
		for (let at = 0; at <= MAX_REACHING_RECORDS; at++) titleOfRecord({ label: "Agent", id: `a${at}` });
		await nextTask();
		expect(queried.mock.calls.map(([query]) => (query as { named: string[] }).named.length)).toEqual([MAX_REACHING_RECORDS, 1]);
	});

	it("runs a follower once a title of a record it names is read, and not for another record's", async () => {
		const changed = vi.fn();
		const titles = new FollowedTitles(changed);
		titles.follow([agent]);
		queried.mockResolvedValueOnce(held([record("Agent", WORKER, { name: "local/1" })])).mockResolvedValueOnce(held([record("Holder", "h1", { name: "Keiko" })]));
		await nextTask();
		titleOfRecord({ label: "Holder", id: "h1" });
		await nextTask();
		expect(titles.titles.get(WORKER)).toBe("local/1");
		expect(changed).toHaveBeenCalledTimes(1);
		titles.end();
	});

	it("is what a link to a party reads as where its view gives it the DID alone, two parties of one name told apart by the end of each DID", async () => {
		queried.mockResolvedValue(held([WORKER, OTHER].map((id) => record(PRINCIPAL_LABEL, id, { name: "Kitchen" }))));
		const reads = (id: string, text = id) => linkTextOf({ persistedAs: PRINCIPAL_LABEL, id }, text);
		reads(WORKER);
		reads(OTHER);
		await nextTask();
		expect([reads(WORKER), reads(OTHER)]).toEqual(["Kitchen (Worker)", "Kitchen (Others)"]);
		expect(reads(WORKER, "the baker"), "a view's own words stay").toBe("the baker");
		expect(linkTextOf({ persistedAs: "Agent", id: WORKER }, WORKER), "another type's id stays").toBe(WORKER);
	});
});
