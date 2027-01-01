// @vitest-environment jsdom
/** The records a record generated: read through the relation where the record's type states it, and not read for a type that doesn't. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { newPage } from "../../test/setup.js";
import { OutcomesController } from "./outcomes-controller.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const queried = vi.fn();
vi.mock("./read-controller.js", () => ({ queryRead: (query: unknown) => queried(query) }));
vi.mock("./view-query-controller.js", () => ({ appAccessLevel: () => Access.confidential }));

const host = { addController: () => undefined, requestUpdate: () => undefined, removeController: () => undefined, updateComplete: Promise.resolve(true) };

describe("OutcomesController", () => {
	beforeEach(() => {
		newPage();
		queried.mockReset();
		queried.mockResolvedValue({ ok: true, value: { vertices: [], total: 0, saturated: false } });
		declareGraphSpec({
			types: ["Task", "Note", "Commit"],
			rels: { Task: { name: "name", produced: LinkRelations.GENERATED.rel }, Note: { name: "name", generated: LinkRelations.GENERATED.rel }, Commit: { name: "name" } },
			edgeRanges: { Task: { produced: ["Commit"] } },
		});
	});

	it("reads the records a record generated at the page's access level where its type states the relation", async () => {
		await new OutcomesController(host).follow({ label: "Task", id: "t1" });
		expect(queried).toHaveBeenCalledTimes(1);
		expect(queried.mock.calls[0]?.[0]).toMatchObject({ referencedBy: { label: "Task", id: "t1", via: [LinkRelations.GENERATED.rel] }, accessLevel: Access.confidential });
	});

	it("doesn't read the outcomes of a record whose type states the relation of no edge, though a property is named as the relation's field", async () => {
		const outcomes = new OutcomesController(host);
		await outcomes.follow({ label: "Note", id: "n1" });
		expect([queried.mock.calls.length, outcomes.page]).toEqual([0, undefined]);
	});
});
