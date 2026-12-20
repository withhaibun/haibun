/** The records a record generated: read through the relation where the record's type states it, and not read for a type that doesn't. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { OutcomesController } from "./outcomes-controller.js";

const queried = vi.fn();
vi.mock("./read-controller.js", () => ({ queryRead: (query: unknown) => queried(query) }));
vi.mock("./view-query-controller.js", () => ({ appAccessLevel: () => "private" }));

const host = { addController: () => undefined, requestUpdate: () => undefined, removeController: () => undefined, updateComplete: Promise.resolve(true) };

describe("OutcomesController", () => {
	beforeEach(() => {
		queried.mockReset();
		queried.mockResolvedValue({ ok: true, value: { vertices: [], total: 0, saturated: false } });
		declareGraphSpec({ types: ["Task", "Note"], rels: { Task: { name: "name", produced: LinkRelations.GENERATED.rel }, Note: { name: "name" } } });
	});

	it("reads the records a record generated where its type states the relation", async () => {
		await new OutcomesController(host).follow({ label: "Task", id: "t1" });
		expect(queried).toHaveBeenCalledTimes(1);
		expect(queried.mock.calls[0]?.[0]).toMatchObject({ referencedBy: { label: "Task", id: "t1", via: [LinkRelations.GENERATED.rel] } });
	});

	it("doesn't read the outcomes of a record whose type doesn't state the relation, which no record of the graph reaches", async () => {
		const outcomes = new OutcomesController(host);
		await outcomes.follow({ label: "Note", id: "n1" });
		expect([queried.mock.calls.length, outcomes.outcomes, outcomes.refusal]).toEqual([0, undefined, undefined]);
	});
});
