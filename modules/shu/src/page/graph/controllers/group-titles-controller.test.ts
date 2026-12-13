/** The titles of the records a graph's groups name and the view doesn't draw: read once by type, titled by the display-label rule of each type. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_REACHING_RECORDS } from "@haibun/core/lib/quad-types.js";
import { EDGES_FIELD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { declareGraphSpec } from "../../../test/catalog-fixture.js";
import { GroupTitlesController } from "./group-titles-controller.js";

const queried = vi.fn();
vi.mock("../../controllers/read-controller.js", () => ({ queryRead: (query: unknown) => queried(query) }));
vi.mock("../../controllers/view-query-controller.js", () => ({ appAccessLevel: () => "private" }));

const WORKER = "did:key:zWorker";
const record = (label: string, id: string, fields: Record<string, unknown>) => ({ "@type": label, "@id": recordIri("hbn", label, id), id, ...fields });
const held = (vertices: Record<string, unknown>[]) => ({ ok: true, value: { vertices } });
const settled = () => new Promise((done) => setTimeout(done));

describe("GroupTitlesController", () => {
	beforeEach(() => {
		queried.mockReset();
		declareGraphSpec({
			types: ["Agent", "Card", "Holder"],
			rels: { Agent: { name: "name" }, Card: { holder: "linksTo" }, Holder: { name: "name" } },
			edgeRanges: { Card: { holder: ["Holder"] } },
			titledBy: { Agent: { key: "name", through: false }, Card: { key: "holder", through: true }, Holder: { key: "name", through: false } },
		});
	});

	it("reads each named record once and titles it by its type's display label", async () => {
		queried.mockResolvedValue(held([record("Agent", WORKER, { name: "local/1" })]));
		const read = vi.fn();
		const titles = new GroupTitlesController(read);
		titles.read([{ label: "Agent", id: WORKER, stated: 1 }]);
		titles.read([{ label: "Agent", id: WORKER, stated: 1 }]);
		await settled();
		expect(queried).toHaveBeenCalledTimes(1);
		expect(queried.mock.calls[0]?.[0]).toMatchObject({ label: "Agent", named: [WORKER], bound: { limit: 1 }, accessLevel: "private" });
		expect(titles.titles.get(WORKER)).toBe("local/1");
		expect(read).toHaveBeenCalledTimes(1);
	});

	it("titles a type that an edge titles by the record that edge reaches", async () => {
		const edges = [{ type: "holder", direction: "out", target: record("Holder", "h1", { name: "Keiko" }) }];
		queried.mockResolvedValue(held([record("Card", "c1", { [EDGES_FIELD]: edges })]));
		const titles = new GroupTitlesController(() => undefined);
		titles.read([{ label: "Card", id: "c1", stated: 1 }]);
		await settled();
		expect(queried.mock.calls[0]?.[0]).toMatchObject({ withEdges: 1 });
		expect(titles.titles.get("c1")).toBe("Keiko");
	});

	it("reads a record again once a later quad of it is stated, and doesn't read a type the catalog doesn't declare", async () => {
		queried.mockResolvedValueOnce(held([])).mockResolvedValueOnce(held([record("Agent", WORKER, { name: "local/1" })]));
		const titles = new GroupTitlesController(() => undefined);
		titles.read([{ label: "Agent", id: WORKER, stated: 0 }]);
		titles.read([{ label: "Resource", id: "r1", stated: 0 }]);
		await settled();
		expect(titles.titles.size).toBe(0);
		titles.read([{ label: "Agent", id: WORKER, stated: 5 }]);
		await settled();
		expect(queried).toHaveBeenCalledTimes(2);
		expect(titles.titles.get(WORKER)).toBe("local/1");
	});

	it("reads the records of a type in reads of at most the records one read follows edges from", async () => {
		queried.mockResolvedValue(held([]));
		const titles = new GroupTitlesController(() => undefined);
		titles.read(Array.from({ length: MAX_REACHING_RECORDS + 1 }, (_, at) => ({ label: "Agent", id: `a${at}`, stated: 0 })));
		await settled();
		expect(queried.mock.calls.map(([query]) => (query as { named: string[] }).named.length)).toEqual([MAX_REACHING_RECORDS, 1]);
	});
});
