import { describe, expect, it } from "vitest";
import { referenceTo } from "../domains/unit.js";
import { cardPageRefusal, everyEdgeRefusal, offeredLinksOf, readFromRecords, REACHED_EDGES_REFUSAL, type THeldRecord } from "./read-records.js";
import { declaredTypes } from "../../test/declared-types.js";
import { GraphQuerySchema, ID_PREFIX_REACH, MAX_REACHED_EDGES, OUTGOING_EDGE_LIMIT, pageBound, typeBound } from "../../steps/domains/quad-types.js";
import { referencedIds } from "../domains/unit.js";
import { MAX_CARD_PAGE_ROWS } from "../../steps/domains/card-projection.js";
import { CALL_INVOKE, inputTypeWithoutInputRefusal, OfferedCallSchema } from "../../domains/index-view.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "../../steps/domains/waypoint-call.js";
import * as z from "zod";
import { AccessQuery } from "../../domains/resources.js";

const OfferedCallsSchema = z.record(z.string(), OfferedCallSchema);

const CALLS = {
	approve: { method: "Stepper-approve", param: "request", summary: "Approve this request" },
	deliver: { method: "Stepper-deliver", params: ["activity", "inbox"], summary: "Deliver again" },
	remove: { method: "Stepper-delete", params: [], values: { label: "Like" }, summary: "Remove a like" },
};
/** The calls of library waypoints a record offers: a like the record fills, an emoji's reaction whose emoji a reader fills, and the
 *  recall of a tagging, whose tagging a reader fills and whose time the press states. */
const WAYPOINT_CALLS = {
	like: { waypoint: "like {label} {id}", record: { label: "label", id: "id" }, summary: "Like this" },
	react: { waypoint: "react {emoji} to {label} {id}", record: { label: "label", id: "id" }, summary: "React", invoke: CALL_INVOKE.inline },
	recall: { waypoint: "recall tagging {id} at {at}", selection: "at", summary: "Recall a tagging" },
};
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });

describe("offeredLinksOf", () => {
	it("fills a waypoint's placeholders with the records the record's edges reach, and doesn't offer the call where an edge is unstated", () => {
		const calls = {
			move: { waypoint: "move {label} {id} from {from} to {to}", reached: { hasTarget: { label: "label", id: "id" }, hasBody: { id: "from" } }, summary: "Move it" },
		};
		const edges = { hasTarget: [referenceTo("Email", "<a@b>")], hasBody: [referenceTo("Concept", "trip")] };
		expect(offeredLinksOf(calls, "Tagging", "t1", edges)).toMatchObject({
			move: { params: { [WAYPOINT_OUTCOME_PARAM]: { waypoint: calls.move.waypoint, params: { label: "Email", id: "<a@b>", from: "trip" } } }, waypointFills: { input: "to" } },
		});
		expect(offeredLinksOf(calls, "Tagging", "t1", { hasTarget: edges.hasTarget })).toEqual({});
	});

	it("offers a call that takes the record by its id, a call whose params the record's fields hold, and a call's fixed values", () => {
		expect(offeredLinksOf(CALLS, "Request", "req-1", { activity: "a-1", inbox: "https://example.org/inbox" })).toEqual({
			approve: { method: "Stepper-approve", params: { request: { id: "req-1" } }, summary: "Approve this request" },
			deliver: { method: "Stepper-deliver", params: { activity: "a-1", inbox: "https://example.org/inbox" }, summary: "Deliver again" },
			remove: { method: "Stepper-delete", params: { label: "Like" }, summary: "Remove a like" },
		});
	});

	it("doesn't offer a call whose params the record doesn't all hold", () => {
		expect(Object.keys(offeredLinksOf(CALLS, "Request", "req-1", { activity: "a-1" }))).toEqual(["approve", "remove"]);
	});

	it("offers a call that names the field a record holds where it offers it to a record that holds the field alone", () => {
		const open = OfferedCallsSchema.parse({ open: { method: "Stepper-open", param: "file", holding: "digest", summary: "Open the file" } });
		expect(offeredLinksOf(open, "Report", "r-1", {})).toEqual({});
		expect(offeredLinksOf(open, "Report", "r-1", { digest: "sha256-1" })).toEqual({ open: { method: "Stepper-open", params: { file: { id: "r-1" } }, summary: "Open the file" } });
	});

	it("doesn't offer a call that names the field a record holds where it no longer offers it to a record that holds the field, whatever form the call takes", () => {
		const withdrawn = { summary: "Recall", lacking: "invalidatedAtTime" };
		const recall = OfferedCallsSchema.parse({
			byId: { method: "Stepper-recall", param: "claim", ...withdrawn },
			byFields: { method: "Stepper-recall", params: [], ...withdrawn },
			byWaypoint: { waypoint: "claim {id} is recalled", record: { id: "id" }, ...withdrawn },
		});
		expect(Object.keys(offeredLinksOf(recall, "Claim", "c-1", {}))).toEqual(["byId", "byFields", "byWaypoint"]);
		expect(offeredLinksOf(recall, "Claim", "c-1", { invalidatedAtTime: "2026-12-04T12:00:00.000Z" })).toEqual({});
	});

	it("offers a waypoint's call through ensure, with the record's type and id in the outcome's placeholders, and the ones a page fills", () => {
		expect(offeredLinksOf(OfferedCallsSchema.parse(WAYPOINT_CALLS), "Note", "n-1", {})).toEqual({
			like: { method: WAYPOINT_ENSURE_METHOD, params: outcome(WAYPOINT_CALLS.like.waypoint, { label: "Note", id: "n-1" }), summary: "Like this", waypointFills: {} },
			react: {
				method: WAYPOINT_ENSURE_METHOD,
				params: outcome(WAYPOINT_CALLS.react.waypoint, { label: "Note", id: "n-1" }),
				summary: "React",
				invoke: CALL_INVOKE.inline,
				waypointFills: { input: "emoji" },
			},
			recall: { method: WAYPOINT_ENSURE_METHOD, params: outcome(WAYPOINT_CALLS.recall.waypoint, {}), summary: "Recall a tagging", waypointFills: { input: "id", selection: "at" } },
		});
	});

	it("refuses a waypoint's call that names a placeholder its outcome doesn't, names one twice, leaves more than one open, or states the type of an input it doesn't have", () => {
		const parsed = (call: Record<string, unknown>) => OfferedCallSchema.safeParse({ summary: "s", ...call }).error?.message;
		expect(parsed({ waypoint: "like {label} {id}", record: { label: "type", id: "id" } })).toContain(`doesn't name type`);
		expect(parsed({ waypoint: "like {label} {id}", record: { label: "label", id: "label" } })).toContain("names one placeholder for two");
		expect(parsed({ waypoint: "react {emoji} to {label} {id}" })).toContain("leaves emoji, label, id open");
		expect(parsed(WAYPOINT_CALLS.recall)).toBeUndefined();
		expect(parsed({ waypoint: "like {label} {id}", record: { label: "label", id: "id" }, inputType: "Concept" })).toContain(
			JSON.stringify(inputTypeWithoutInputRefusal("like {label} {id}", "Concept")),
		);
		expect(parsed({ waypoint: "tag passage {exact} of {label} {id} as {concept}", record: { label: "label", id: "id" }, selection: "label" })).toContain(
			"names one placeholder for two",
		);
	});

	it("offers a waypoint's call whose passage a reader selects, leaving the one placeholder a reader fills open", () => {
		const tagPassage = {
			waypoint: "tag passage {exact} of {label} {id} as {concept}",
			record: { label: "label", id: "id" },
			selection: "exact",
			inputType: "Concept",
			summary: "Tag a passage",
		};
		expect(offeredLinksOf(OfferedCallsSchema.parse({ tagPassage }), "Note", "n-1", {})).toEqual({
			tagPassage: {
				method: WAYPOINT_ENSURE_METHOD,
				params: outcome(tagPassage.waypoint, { label: "Note", id: "n-1" }),
				summary: "Tag a passage",
				waypointFills: { input: "concept", inputType: "Concept", selection: "exact" },
			},
		});
	});
});

describe("a page presented as cards", () => {
	it("holds up to MAX_CARD_PAGE_ROWS records, and reads one page", () => {
		expect(cardPageRefusal({ accessLevel: AccessQuery.all, present: "card", bound: pageBound(MAX_CARD_PAGE_ROWS) })).toBeUndefined();
		expect(cardPageRefusal({ accessLevel: AccessQuery.all, present: "card", bound: pageBound(MAX_CARD_PAGE_ROWS + 1) })).toMatch(`1 to ${MAX_CARD_PAGE_ROWS} records as cards`);
		expect(cardPageRefusal({ accessLevel: AccessQuery.all, present: "card", bound: typeBound(5) })).toMatch("state a bound per page");
		expect(cardPageRefusal({ accessLevel: AccessQuery.all, present: "card", fields: ["name"], bound: pageBound(1) })).toMatch("leave fields out of a card page");
		expect(cardPageRefusal({ accessLevel: AccessQuery.all, bound: pageBound(MAX_CARD_PAGE_ROWS + 1) }), "a page of rows").toBeUndefined();
	});
});

describe("a read of the records that several records reach", () => {
	const [SOURCE, TARGET] = ["Source", "Target"];
	const declarations = declaredTypes({ [SOURCE]: { relations: { refers: [TARGET], cites: [TARGET] } }, [TARGET]: {} });
	const source = (id: string, edges: number, rel: string): THeldRecord => ({
		id,
		label: SOURCE,
		fields: {},
		edges: Array.from({ length: edges }, (_, n) => ({ rel, label: TARGET, id: `t-${n}` })),
		level: undefined,
	});
	const read = (records: readonly THeldRecord[], via?: string[]) =>
		readFromRecords(
			records,
			GraphQuerySchema.parse({
				accessLevel: AccessQuery.all,
				reachedFrom: { records: records.map(({ label, id }) => ({ label, id })), ...(via ? { via } : {}) },
				bound: pageBound(MAX_REACHED_EDGES),
			}),
			declarations,
		);

	it(`is refused where its records hold more than ${MAX_REACHED_EDGES} edges through the relations it follows`, () => {
		const held = [source("s-1", MAX_REACHED_EDGES, "refers"), source("s-2", 1, "cites")];
		expect(() => read(held)).toThrow(REACHED_EDGES_REFUSAL);
		expect(read(held, ["cites"]).vertices.length, "the edges of the relations it names").toBe(1);
	});
});

describe("a read of a record that holds more edges than one read states", () => {
	const [SOURCE, TARGET] = ["Source", "Target"];
	const declarations = declaredTypes({ [SOURCE]: { relations: { refers: [TARGET] } }, [TARGET]: {} });
	const held: THeldRecord = {
		id: "s-1",
		label: SOURCE,
		fields: {},
		edges: Array.from({ length: MAX_REACHED_EDGES + 1 }, (_, n) => ({ rel: "refers", label: TARGET, id: `t-${n}` })),
		level: undefined,
	};
	const read = (owned: boolean) =>
		readFromRecords(
			[held],
			GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: SOURCE, named: [held.id], bound: pageBound(1), ...(owned ? { owned } : {}) }),
			declarations,
		);

	it(`states the first ${OUTGOING_EDGE_LIMIT} edges in a page, with the count of those it leaves out`, () => {
		const page = read(false);
		expect(referencedIds(page.vertices[0]?.refers)).toHaveLength(OUTGOING_EDGE_LIMIT);
		expect(Object.values(page.omittedEdges ?? {})).toEqual([MAX_REACHED_EDGES + 1 - OUTGOING_EDGE_LIMIT]);
	});

	it(`refuses a read of the whole record, which states every edge, where it holds more than ${MAX_REACHED_EDGES}`, () => {
		expect(() => read(true)).toThrow(everyEdgeRefusal(held, MAX_REACHED_EDGES + 1));
		expect(everyEdgeRefusal(held, MAX_REACHED_EDGES + 1)).toMatch(`at most ${MAX_REACHED_EDGES} edges of one record`);
	});
});

describe("a filter of a relation", () => {
	it("compares the record at its other end by its id and by its typed CURIE", () => {
		const declarations = declaredTypes({ Source: { relations: { refers: ["Target"] } }, Target: {} });
		const held: THeldRecord = { id: "s-1", label: "Source", fields: {}, edges: [{ rel: "refers", label: "Target", id: "t-1" }], level: undefined };
		const found = (value: string) =>
			readFromRecords(
				[held],
				GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: "Source", filters: [{ predicate: "refers", operator: "eq", value }], bound: pageBound(10) }),
				declarations,
			).vertices.length;
		expect([found("t-1"), found("Target:t-1"), found("Other:t-1"), found("Target:t-2")]).toEqual([1, 1, 0, 0]);
	});
});

describe("a read of the records whose id starts with a prefix", () => {
	const NOTE = "Note";
	const declarations = declaredTypes({ [NOTE]: {} });
	const note = (id: string): THeldRecord => ({ id, label: NOTE, fields: { id }, edges: [], level: undefined });

	it(`ranks each type's first ${ID_PREFIX_REACH} ids in the order of its ids, so a shorter id past them isn't read, and counts them to the ceiling`, () => {
		const longer = Array.from({ length: ID_PREFIX_REACH }, (_, n) => note(`a-${String(n).padStart(4, "0")}`));
		const page = readFromRecords(
			[note("a~"), ...longer],
			GraphQuerySchema.parse({ accessLevel: AccessQuery.all, idPrefix: "a", types: [NOTE], bound: pageBound(1) }),
			declarations,
		);
		expect({ first: page.vertices.map(({ id }) => id), total: page.total, saturated: page.saturated }).toEqual({ first: ["a-0000"], total: ID_PREFIX_REACH, saturated: true });
	});
});

describe("a read of records whose quads don't state the declared id field", () => {
	const NOTE = "Note";
	const declarations = declaredTypes({ [NOTE]: { id: "key" } });

	it("states each record's id in that field, so a reader of a sample addresses it", () => {
		const sampled: THeldRecord = { id: "ni:///sha-256;abc", label: NOTE, fields: { published: "2026-01-01" }, edges: [], level: undefined };
		const page = readFromRecords([sampled], GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: NOTE, bound: pageBound(1) }), declarations);
		expect(page.vertices.map(({ key }) => key)).toEqual([sampled.id]);
	});
});
