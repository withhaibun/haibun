import { describe, expect, it } from "vitest";
import { THREAD_ORDER } from "@haibun/core/lib/domains/hypermedia.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { THREAD_ORDER_STATED } from "../../domains/elements.js";
import { INDEX_ORDER, indexGroupFields, indexOrder, ORDER_DIRECTION, listedTypes, orderText, queryOfType, RANKED_ORDER, searchExpression, subSearchesOf } from "./index-query.js";

const FIELDS = ["folder", "account"];
const query = (fields: Record<string, unknown>) => ViewQuerySchema.parse(fields);
/** A type that declares a folder, a subject and a sender edge, and orders by its received time. */
const EMAIL = {
	label: "Email",
	properties: { folder: { term: "folder", rel: "groupedAs" }, subject: { term: "subject", rel: "name" } },
	edges: { from: { term: "from", rel: "attributedTo", targets: ["Person"], open: false } },
	sortable: ["folder", "generatedAtTime", "receivedAt"],
	defaultOrder: { field: "receivedAt", order: "desc" as const },
};
/** A type that declares a subject alone. */
const NOTE = { ...EMAIL, label: "Note", properties: { subject: EMAIL.properties.subject }, edges: {}, sortable: ["generatedAtTime"] };

describe("the sub-searches of the index's class expression", () => {
	it("reads each field's value restriction as a sub-search, and the rest as the expression a reader wrote", () => {
		const x = searchExpression({ folder: ["INBOX"], account: [] }, 'subject value "Minutes"');
		expect(x).toBe('(subject value "Minutes") and (folder value "INBOX")');
		expect(subSearchesOf(x, FIELDS)).toEqual({ selected: { folder: ["INBOX"] }, written: 'subject value "Minutes"' });
	});

	it("round-trips several sub-searches without a written expression", () => {
		const x = searchExpression({ folder: ["INBOX"], account: ["me"] }, undefined);
		expect(subSearchesOf(x, FIELDS)).toEqual({ selected: { folder: ["INBOX"], account: ["me"] }, written: undefined });
		expect(searchExpression({}, "  ")).toBeNull();
	});

	it("states several chosen values of a field as records that hold any of them, and reads each back", () => {
		const x = searchExpression({ folder: ["INBOX", "Sent"], account: ["me"] }, undefined);
		expect(subSearchesOf(x, FIELDS)).toEqual({ selected: { folder: ["INBOX", "Sent"], account: ["me"] }, written: undefined });
		expect(subSearchesOf('folder value "INBOX" or subject value "Minutes"', FIELDS).selected, "an `or` over two fields is the reader's own expression").toEqual({});
	});

	it("keeps an expression that doesn't parse as written, so the instance refuses it with its cause", () => {
		expect(subSearchesOf("folder value", FIELDS)).toEqual({ selected: {}, written: "folder value" });
	});

	it("restricts an edge to the record it reaches, and reads that restriction back as the sub-search's choice", () => {
		const x = searchExpression({ agent: ["Agent:local/1"], folder: [] }, undefined, ["agent"]);
		expect(x, "an edge's sub-search names the individual, which the store matches at the edge's other end").toBe("agent value Agent:local/1");
		expect(subSearchesOf(x, ["agent", "folder"])).toEqual({ selected: { agent: ["Agent:local/1"] }, written: undefined });
	});
});

describe("a change of the index's type", () => {
	it("keeps the conjuncts and the sort the new type declares, and clears the rest", () => {
		const x = searchExpression({ folder: ["INBOX"] }, 'subject value "Minutes"');
		expect(queryOfType(query({ label: "Email", x, sort: "receivedAt", offset: 40, layout: "cards" }), NOTE, [])).toEqual({
			label: "Note",
			offset: 0,
			layout: null,
			sort: null,
			group: null,
			x: 'subject value "Minutes"',
		});
		expect(queryOfType(query({ label: "Note", sort: "generatedAtTime" }), EMAIL, []).sort).toBe("generatedAtTime");
	});

	it("keeps the group where it is a category field of the new type that the store orders by, and drops it otherwise", () => {
		const categories = ["folder", "account"];
		expect(queryOfType(query({ label: "Note", group: "folder" }), EMAIL, categories).group).toBe("folder");
		expect(queryOfType(query({ label: "Note", group: "account" }), EMAIL, categories).group, "a category the store doesn't order by").toBeNull();
		expect(queryOfType(query({ label: "Note", group: "generatedAtTime" }), EMAIL, categories).group, "a time, which doesn't categorise").toBeNull();
		expect(indexGroupFields(EMAIL, categories)).toEqual(["folder"]);
	});
});

describe("the order of the index", () => {
	it("orders by the sort the address names, else the type's default order, in the address's direction", () => {
		expect(indexOrder(query({}), EMAIL, "cards")).toEqual({ kind: INDEX_ORDER.field, field: "receivedAt", order: "desc", grouped: false });
		expect(indexOrder(query({ sort: "generatedAtTime", order: "asc" }), EMAIL, "table")).toEqual({
			kind: INDEX_ORDER.field,
			field: "generatedAtTime",
			order: "asc",
			grouped: false,
		});
	});

	it("orders by the group the address names before its sort, so each group's records stand together", () => {
		expect(indexOrder(query({ sort: "generatedAtTime", group: "receivedAt" }), EMAIL, "table")).toEqual({
			kind: INDEX_ORDER.field,
			field: "receivedAt",
			order: "desc",
			grouped: true,
		});
		expect(orderText(indexOrder(query({ group: "receivedAt", order: "asc" }), EMAIL, "table"))).toBe(`grouped by receivedAt ${ORDER_DIRECTION.asc}`);
	});

	it("states the thread layout's fixed order, and a search's order by match", () => {
		expect(indexOrder(query({ order: "asc" }), EMAIL, "thread")).toEqual({ kind: INDEX_ORDER.thread, field: THREAD_ORDER });
		expect(indexOrder(query({ q: "minutes" }), EMAIL, "table")).toEqual({ kind: INDEX_ORDER.ranked });
	});

	it("writes the thread layout's order as the order it states, a field's order with its direction, and a search's as by match", () => {
		expect(orderText(indexOrder(query({ order: "asc" }), EMAIL, "thread"))).toBe(THREAD_ORDER_STATED);
		expect(orderText(indexOrder(query({}), EMAIL, "table"))).toBe(`receivedAt ${ORDER_DIRECTION.desc}`);
		expect(orderText(indexOrder(query({ q: "minutes" }), EMAIL, "table"))).toBe(RANKED_ORDER);
	});
});

describe("the types the index lists where it holds no query", () => {
	const persisted = {
		SeqPath: { label: "SeqPath", instrumentation: true, configuration: false },
		Binding: { label: "Binding", instrumentation: false, configuration: true },
		Email: { label: "Email", instrumentation: false, configuration: false },
	};

	it("hides the instrumentation and configuration groups by default", () => {
		expect(listedTypes(persisted, new Set())).toEqual(["Email"]);
	});

	it("adds the types of each group that is shown, in the declared order", () => {
		expect(listedTypes(persisted, new Set(["configuration"]))).toEqual(["Binding", "Email"]);
		expect(listedTypes(persisted, new Set(["instrumentation", "configuration"]))).toEqual(["SeqPath", "Binding", "Email"]);
	});
});
