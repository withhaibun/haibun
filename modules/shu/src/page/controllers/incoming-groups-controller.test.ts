// @vitest-environment jsdom
/** The records that reach a record: each relation's group is read at the page's access level, as the record and the counts of its edges are. */
import { expect, it, vi } from "vitest";
import { Access, AccessQuery, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { newPage } from "../../test/setup.js";
import { aControllerHost } from "../components/controller-host.test-fake.js";
import { IncomingGroupsController } from "./incoming-groups-controller.js";
import { selectAccessLevel } from "./view-query-controller.js";

const queried = vi.fn((_query: unknown) => Promise.resolve({ ok: true, value: { vertices: [], total: 0, saturated: false } }));
vi.mock("./read-controller.js", () => ({ queryRead: (query: unknown) => queried(query) }));

it("reads each group at the page's access level, and again as a reader chooses another", async () => {
	newPage();
	declareGraphSpec({
		types: ["Task", "Note"],
		rels: { Task: { name: "name" }, Note: { name: "name", about: LinkRelations.MENTIONS.rel } },
		edgeRanges: { Note: { about: ["Task"] } },
	});
	const host = aControllerHost();
	const groups = new IncomingGroupsController(host);
	host.connect();
	await groups.follow({ label: "Task", id: "t1" });
	selectAccessLevel(Access.unrestricted);
	await vi.waitFor(() => expect(queried).toHaveBeenCalledTimes(2));
	expect(queried.mock.calls.map(([query]) => query)).toMatchObject([{ label: "Note", accessLevel: AccessQuery.all }, { accessLevel: Access.unrestricted }]);
});
