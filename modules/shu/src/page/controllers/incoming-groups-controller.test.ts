// @vitest-environment jsdom
/** The records that reach a record: each relation's group is read at the page's access level, as the record and the counts of its edges are. */
import { expect, it, vi } from "vitest";
import { Access, AccessQuery, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { CARD_KEY } from "@haibun/core/lib/steps/domains/card-projection.js";
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { movedPageClock, newPage, setupShuTest } from "../../test/setup.js";
import type { TEvent } from "../ports.js";
import { aControllerHost } from "../components/controller-host.test-fake.js";
import { INCOMING_GROUP_CARDS, IncomingGroupsController } from "./incoming-groups-controller.js";
import { selectAccessLevel } from "./view-query-controller.js";

const queried = vi.fn((_query: unknown): Promise<unknown> => Promise.resolve({ ok: true, value: { vertices: [], total: 0, saturated: false } }));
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

it("leaves out recalled records, and shows more of a group until the view follows another record", async () => {
	queried.mockClear();
	queried.mockImplementation((query) => {
		const { limit } = (query as { bound: { limit: number } }).bound;
		const vertices = Array.from({ length: Math.min(limit, 30) }, (_, n) => ({ "@id": `record:note/n${n}`, "@type": "Note", id: `n${n}`, [CARD_KEY]: { refs: {} } }));
		return Promise.resolve({ ok: true, value: { vertices, total: 30, saturated: false } });
	});
	newPage();
	declareGraphSpec({
		types: ["Task", "Note"],
		rels: { Task: { name: "name" }, Note: { name: "name", about: LinkRelations.MENTIONS.rel } },
		edgeRanges: { Note: { about: ["Task"] } },
	});
	const host = aControllerHost();
	const groups = new IncomingGroupsController(host);
	host.connect();
	const shown = () => groups.groups.map((group) => [group.cards.length, groups.moreOf(group)]);
	await groups.follow({ label: "Task", id: "t1" });
	expect(shown()).toEqual([[INCOMING_GROUP_CARDS, 30 - INCOMING_GROUP_CARDS]]);
	await groups.showMore(itemAt(groups.groups, 0));
	expect(shown()).toEqual([[30, 0]]);
	await groups.follow({ label: "Task", id: "t2" });
	expect(shown()).toEqual([[INCOMING_GROUP_CARDS, 30 - INCOMING_GROUP_CARDS]]);
	expect(queried.mock.calls.every(([query]) => (query as { withoutRecalled?: true }).withoutRecalled === true)).toBe(true);
});

it("reads the groups again as a record they show is written, and not as another record is", async () => {
	queried.mockClear();
	queried.mockResolvedValue({ ok: true, value: { vertices: [{ "@id": "record:note/n1", "@type": "Note", id: "n1", [CARD_KEY]: { refs: {} } }], total: 1, saturated: false } });
	newPage();
	const time = movedPageClock();
	const page = setupShuTest();
	declareGraphSpec({
		types: ["Task", "Note"],
		rels: { Task: { name: "name" }, Note: { name: "name", about: LinkRelations.MENTIONS.rel } },
		edgeRanges: { Note: { about: ["Task"] } },
	});
	const host = aControllerHost();
	const groups = new IncomingGroupsController(host);
	host.connect();
	await groups.follow({ label: "Task", id: "t1" });
	const named = (id: string): TEvent =>
		quadObservation(`${id}.q`, 1, [{ accessLevel: Access.confidential, subject: id, predicate: "name", object: "Renamed", namedGraph: "Note", timestamp: 1 }]) as unknown as TEvent;
	page.emit(named("n2"));
	await time.idle();
	expect(queried).toHaveBeenCalledTimes(1);
	page.emit(named("n1"));
	await time.idle();
	expect(queried).toHaveBeenCalledTimes(2);
	page.teardown();
});
