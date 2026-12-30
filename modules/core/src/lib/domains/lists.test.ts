import { describe, expect, it } from "vitest";
import type { TFeatureStep } from "../steps/domains/stepper.js";
import {
	atLeastItems,
	exactlyItems,
	boundTo,
	perFieldItems,
	whoseItems,
	whoseQuery,
	callerComparison,
	FILTERED_BY_TIME_REFUSAL,
	fieldComparisonSchema,
	type TFieldComparison,
	beforeItems,
	countingItems,
	limitedItems,
	listOf,
	listQueries,
	listedProducts,
	matchingItems,
	timedItemsRefusal,
	unheldFieldRefusal,
	orderedItems,
	sinceItems,
	skippedItems,
	type TList,
	type TListing,
	type TListStage,
} from "./lists.js";
import { counted } from "./hypermedia.js";
import { VERDICT } from "./protocol.js";
import { notComparison } from "../steps/domains/statement-ast.js";
import * as z from "zod";

/** A list that holds each item it counts. */
const whole = (items: TList["items"]): TList => ({ items, total: items.length, saturated: false, partial: false, time: "generatedAtTime" });
const records: TList = {
	items: [
		{ name: "Ada", generatedAtTime: "2026-02-01T00:00:00.000Z", count: 3, _links: { read: "zed" } },
		{ name: "Bea", generatedAtTime: "2026-01-01T00:00:00.000Z", count: 10, tags: ["dance"], role: "dancer" },
		{ name: "Cy", generatedAtTime: "2026-03-01T00:00:00.000Z" },
	],
	total: 3,
	saturated: true,
	partial: false,
	time: "generatedAtTime",
};
const names = (listed: TList | { refused: string }) => ("refused" in listed ? listed.refused : listed.items.map(({ name }) => name));

describe("the list combinators", () => {
	it("match an item by a value it holds at its top level, without regard to case, apart from its hypermedia markers, and count what they kept", () => {
		expect(names(matchingItems("DANCE")(records))).toEqual(["Bea"]);
		expect(names(matchingItems("zed")(records)), "a marker's string isn't matched").toEqual([]);
		expect(names(matchingItems("10")(records)), "a number is matched by its text").toEqual(["Bea"]);
		const matched = matchingItems("y")(records);
		expect("refused" in matched ? matched : { total: matched.total, saturated: matched.saturated }, "a floor stays a floor").toEqual({ total: 1, saturated: true });
	});
	it("match an item that holds every word of the text, each in any of its values, so a word added to the text narrows the items", () => {
		expect(names(matchingItems("dancer 10")(records)), "the words are held by two values").toEqual(["Bea"]);
		expect(names(matchingItems("10 Bea")(records)), "in any order").toEqual(["Bea"]);
		expect(names(matchingItems("dancer Cy")(records)), "an item that lacks a word isn't kept").toEqual([]);
	});

	it("count a list without its items, and limit it to its first items or skip them with the count of the whole", () => {
		expect(countingItems(records)).toEqual({ ...records, items: [] });
		expect(limitedItems(2)(records)).toEqual({ ...records, items: records.items.slice(0, 2) });
		expect(skippedItems(2)(records)).toEqual({ ...records, items: records.items.slice(2) });
		expect(limitedItems(-1)(records)).toEqual({ refused: "can't limit a list to -1 items. Give a count of 0 or more" });
		expect(skippedItems(-1)(records)).toEqual({ refused: "can't skip -1 items. Give a count of 0 or more" });
	});

	it("order the items by a field's values as a graph read does, numbers by size and an item without the field first, and refuse a field the items don't hold", () => {
		expect(names(orderedItems("count", false)(records))).toEqual(["Cy", "Ada", "Bea"]);
		expect(names(orderedItems("count", true)(records))).toEqual(["Bea", "Ada", "Cy"]);
		expect(names(orderedItems("name", false)({ ...records, items: [...records.items].reverse() }))).toEqual(["Ada", "Bea", "Cy"]);
		expect(names(orderedItems("colour", false)(records))).toBe(
			"the list's items have no field colour. Use order by with one of the fields they have: _links, count, generatedAtTime, name, role, tags",
		);
	});

	it("bound a list of records at or after a time or before it, leave out an item without one, and refuse a list that doesn't state its items' time", () => {
		const at = new Date("2026-02-01T00:00:00.000Z");
		expect(names(sinceItems(at)(records))).toEqual(["Ada", "Cy"]);
		expect(names(beforeItems(at)(records))).toEqual(["Bea"]);
		const { time: _time, ...untimed } = records;
		expect(names(sinceItems(at)(untimed))).toContain(timedItemsRefusal("since"));
		expect(names(sinceItems(at)({ ...records, items: [{ name: "Dee" }] }))).toEqual([]);
	});
});

describe("the combinators that keep items by a field's value", () => {
	const comparing = (written: string): TFieldComparison => fieldComparisonSchema.parse(written);

	it("read the caller as the principal the step names as it runs, and keep an empty list for a caller that didn't prove a key", () => {
		const made = {
			...records,
			items: [
				{ name: "Ada", maker: "did:example:ada" },
				{ name: "Bea", maker: "did:example:bea" },
			],
		};
		const caller = comparing("is the caller");
		expect(caller, "the bare words name the caller").toMatchObject({ caller: true });
		expect(comparing('is "the caller"'), "quoted words are a value").toEqual({ operator: "eq", value: "the caller" });
		expect(names(whoseItems("maker", callerComparison(caller, "did:example:ada"))(made))).toEqual(["Ada"]);
		expect(names(whoseItems("maker", callerComparison(caller, undefined))(made)), "a caller without a key").toEqual([]);
		expect(whoseQuery("maker", callerComparison(caller, "did:example:bea")).filters).toEqual([{ predicate: "maker", operator: "eq", value: "did:example:bea" }]);
	});

	it("read a concept that a field falls under as one value until the step expands it", () => {
		const tagged = {
			...records,
			items: [
				{ name: "Ada", hasBody: { "@id": "Concept:baking" } },
				{ name: "Bea", hasBody: { "@id": "Concept:sourdough" } },
			],
		};
		const concept = comparing('falls under "baking"');
		expect(concept).toEqual({ operator: "in", value: "baking", values: ["baking"], concept: true });
		expect(names(whoseItems("hasBody", concept)(tagged)), "the concept itself").toEqual(["Ada"]);
		expect(names(whoseItems("hasBody", { ...concept, values: ["baking", "sourdough"] })(tagged)), "the concepts it expands to").toEqual(["Ada", "Bea"]);
		expect(whoseQuery("hasBody", concept).filters).toEqual([{ predicate: "hasBody", operator: "in", value: "baking", values: ["baking"] }]);
	});

	it("read a field path as the field of the value an item holds, which a store's read doesn't compare, a reference by its id, and refuse a path the items don't hold", () => {
		const annotations = {
			...records,
			items: [
				{ name: "Ada", record: { hasBody: [{ "@id": "Concept:verified" }], attributedTo: "did:example:ada" } },
				{ name: "Bea", record: { hasBody: "disputed" } },
			],
		};
		expect(names(whoseItems("record.hasBody", comparing('is "verified"'))(annotations)), "a reference compares by the id it reaches").toEqual(["Ada"]);
		expect(names(whoseItems("record.hasBody", comparing('is "Concept:verified"'))(annotations)), "and by its typed CURIE").toEqual(["Ada"]);
		expect(names(whoseItems("record.hasBody", comparing('is "Note:verified"'))(annotations)), "a record of another type").toEqual([]);
		expect(names(whoseItems("record.attributedTo", callerComparison(comparing("is the caller"), "did:example:ada"))(annotations))).toEqual(["Ada"]);
		expect(whoseQuery("record.hasBody", comparing('is "verified"')), "the path is compared as the items hold it").toEqual({});
		expect(names(whoseItems("record.motivatedBy", comparing("is tagging"))(annotations))).toContain(unheldFieldRefusal("record.motivatedBy", "compare", ["name", "record"]));
	});

	it("keep the items whose value of a field holds a text, without regard to case, count them, and refuse a field the items don't hold", () => {
		expect(names(whoseItems("role", comparing("matches DANC"))(records))).toEqual(["Bea"]);
		expect(names(whoseItems("name", comparing('matches "a"'))(records)), "a value is read as text").toEqual(["Ada", "Bea"]);
		const kept = whoseItems("role", comparing("matches dancer"))(records);
		expect("refused" in kept ? kept : kept.total).toBe(1);
		expect(names(whoseItems("colour", comparing("matches red"))(records))).toContain(
			unheldFieldRefusal("colour", "compare", ["_links", "count", "generatedAtTime", "name", "role", "tags"]),
		);
	});

	it("keep the items whose value of a field equals a value, or is more or less than it, numbers by size and other values by their text", () => {
		expect(names(whoseItems("name", comparing('is "Bea"'))(records))).toEqual(["Bea"]);
		expect(names(whoseItems("name", comparing("is bea"))(records)), "equality regards case").toEqual([]);
		expect(names(whoseItems("count", comparing("is more than 3"))(records)), "10 is more than 3 by size, not by text").toEqual(["Bea"]);
		expect(names(whoseItems("count", comparing("is less than 10"))(records)), "an item without the field isn't kept").toEqual(["Ada"]);
		expect(names(whoseItems("generatedAtTime", comparing('is less than "2026-02-01"'))(records)), "a time compares by its text").toEqual(["Bea"]);
		expect(names(whoseItems("name", comparing('is one of "Ada, Dee"'))(records)), "one of the comma-separated values").toEqual(["Ada"]);
		expect(whoseQuery("name", comparing('is one of "Ada, Dee"')), "a store's read compares by its in").toEqual({
			filters: [{ predicate: "name", operator: "in", value: "Ada, Dee", values: ["Ada", "Dee"] }],
		});
	});

	it("read a comparison as a line states it, and refuse one that doesn't start with a comparison", () => {
		expect(comparing("is more than 3")).toEqual({ operator: "gt", value: "3" });
		expect(comparing('is "is less than"'), "is begins the longer comparisons, which a value may hold").toEqual({ operator: "eq", value: "is less than" });
		expect(fieldComparisonSchema.safeParse("holds 3").error?.issues[0]?.message).toBe(notComparison("holds 3"));
	});

	it("refuse a filter by the time of verification, which can't state that a period hasn't ended yet, and compare a text of the same words", () => {
		for (const compared of ["is less than the time of verification", "is less than P14D before the time of verification"])
			expect(fieldComparisonSchema.safeParse(compared).error?.issues[0]?.message, compared).toBe(FILTERED_BY_TIME_REFUSAL);
		expect(comparing('is "the time of verification"')).toEqual({ operator: "eq", value: "the time of verification" });
	});

	it("keep the first items of each value of a field, and count what they keep, as a floor where the list held fewer items than it counted", () => {
		const people: TList = { ...records, items: [...records.items, { name: "Di", role: "dancer" }, { name: "Ed", role: "dancer" }] };
		expect(names(perFieldItems(1, "role")(people)), "an item without the field holds a value of its own").toEqual(["Ada", "Bea"]);
		expect(names(perFieldItems(2, "role")(people))).toEqual(["Ada", "Bea", "Cy", "Di"]);
		const limited = perFieldItems(1, "role")(people);
		expect(limited).toMatchObject({ total: 2, saturated: true });
		expect(atLeastItems(3)(perFieldItems(1, "role")(whole(people.items)) as TList), "four people of two roles aren't three roles").toEqual({
			refused: "the list has 2 items, fewer than 3",
			verdict: VERDICT.refuted,
		});
		expect(perFieldItems(-1, "role")(people)).toEqual({ refused: "can't limit each value to -1 items. Give a count of 0 or more" });
	});
});

describe("the combinators that state how many items a list holds", () => {
	const exact = { ...records, saturated: false };
	it("return the list where it holds exactly the count, and refuse another count or a floor", () => {
		expect(exactlyItems(3)(exact)).toEqual(exact);
		expect(exactlyItems(2)(exact)).toEqual({ refused: "the list has 3 items, not exactly 2", verdict: VERDICT.refuted });
		expect(exactlyItems(3)(records)).toEqual({ refused: "the list has 3 or more items, so it can't be checked for exactly 3. Check for at least 3 instead" });
	});

	it("return the list where it holds at least the count, a floor among them, and refuse fewer", () => {
		expect(atLeastItems(3)(records)).toEqual(records);
		expect(atLeastItems(1)(exact)).toEqual(exact);
		expect(atLeastItems(4)(exact)).toEqual({ refused: "the list has 3 items, fewer than 4", verdict: VERDICT.refuted });
	});
});

describe("a filter of a list that holds fewer items than it counts", () => {
	/** A page of three records of a list that counted fifty. */
	const page: TList = { ...whole(records.items), total: 50 };

	it.each<[string, TListing]>([
		["matching", matchingItems("Dee")],
		["whose", whoseItems("name", { operator: "eq", value: "Dee" })],
		["since", sinceItems(new Date("2027-01-01T00:00:00.000Z"))],
		["limited to 1 per", perFieldItems(1, "name")],
	])("%s counts a floor, so that the list holds fewer than a count is unknown and not refuted", (_combinator, filter) => {
		const kept = filter(page) as TList;
		expect(kept.saturated).toBe(true);
		expect(atLeastItems(4)(kept), "a record past the page could be kept").not.toHaveProperty("verdict");
		expect(exactlyItems(kept.items.length)(kept)).not.toHaveProperty("verdict");
	});

	it("is refuted of a floor that already passes an exact count, and of a list that holds each item it counts", () => {
		expect(exactlyItems(2)(perFieldItems(1, "name")(page) as TList)).toHaveProperty("verdict", VERDICT.refuted);
		expect(atLeastItems(1)(whoseItems("name", { operator: "eq", value: "Dee" })(whole(records.items)) as TList)).toHaveProperty("verdict", VERDICT.refuted);
	});
});

describe("an item a statement is proved for", () => {
	it("binds the variable to its id, or its text without one, and binds the item whose fields the statement reads", () => {
		const step = { in: "passes", seqPath: [0, 1], runtimeArgs: { held: 1 } } as unknown as TFeatureStep;
		const ada = { id: "p-1", name: "Ada", tags: ["dance"] };
		expect(boundTo(step, "person", ada)).toMatchObject({ runtimeArgs: { held: 1, person: "p-1" }, boundItems: { person: ada } });
		expect(boundTo(step, "person", { name: "Bea" }).runtimeArgs).toEqual({ held: 1, person: '{"name":"Bea"}' });
	});
});

describe("the query a read takes in place of a statement's listings", () => {
	const stage = (query?: TListStage["query"]): TListStage => ({ listing: countingItems, ...(query === undefined ? {} : { query }) });
	const order = { field: "name", descending: true };

	it("states each run of an order, an offset and a limit from the first stage, the longest first", () => {
		expect(listQueries([stage({ order }), stage({ skip: 2 }), stage({ limit: 5 }), stage({ skip: 1 })])).toEqual([
			{ query: { order, skip: 3, limit: 4 }, stated: 4 },
			{ query: { order, skip: 2, limit: 5 }, stated: 3 },
			{ query: { order, skip: 2 }, stated: 2 },
			{ query: { order }, stated: 1 },
		]);
		expect(listQueries([stage({ limit: 5 }), stage({ limit: 3 })])[0], "the least limit holds").toEqual({ query: { limit: 3 }, stated: 2 });
	});

	it("stops at a stage without a query and at an order that follows another part", () => {
		expect(listQueries([stage(), stage({ limit: 5 })])).toEqual([]);
		expect(listQueries([stage({ limit: 5 }), stage({ order })])).toEqual([{ query: { limit: 5 }, stated: 1 }]);
	});

	it("join the filters of whose before the list is paged, and leave a comparison it makes without regard to case to the listing", () => {
		const inbox = { predicate: "folder", operator: "eq", value: "INBOX" } as const;
		const big = { predicate: "size", operator: "gt", value: "1000" } as const;
		expect(listQueries([stage({ filters: [inbox] }), stage({ filters: [big] }), stage({ limit: 5 })])[0]).toEqual({ query: { filters: [inbox, big], limit: 5 }, stated: 3 });
		expect(listQueries([stage({ limit: 5 }), stage({ filters: [big] })]), "a filter after a page narrows the page").toEqual([{ query: { limit: 5 }, stated: 1 }]);
		expect(whoseQuery("folder", { operator: "eq", value: "INBOX" })).toEqual({ filters: [inbox] });
		expect(whoseQuery("subject", { operator: "contains", value: "Invoice" })).toEqual({});
	});
});

describe("a list a step's products hold", () => {
	const PeopleSchema = z.object({ people: z.array(z.record(z.string(), z.unknown())), roles: z.array(z.string()), total: z.number(), saturated: z.boolean() });
	const declared = listOf(PeopleSchema, "people", {
		time: "generatedAtTime",
		narrows: { roles: (items) => items.flatMap(({ role }) => (typeof role === "string" ? [role] : [])) },
	});
	const products = { people: records.items, roles: ["dancer", "singer"], ...counted(records.items.length) };

	it("is replaced by the list each stage made in turn, with its counts, its companions narrowed and the products' other fields kept", () => {
		expect(listedProducts({ ...products, site: "here" }, declared, [{ listing: matchingItems("a") }, { listing: limitedItems(1) }], false)).toEqual({
			products: { site: "here", people: records.items.slice(0, 1), roles: [], total: 2, saturated: false },
		});
		expect(listedProducts(products, declared, [{ listing: countingItems }], false), "a count doesn't hold a companion's values").toEqual({
			products: { people: [], roles: [], total: 3, saturated: false },
		});
	});

	it("is refused where the products don't hold the counted list they declare, and with the refusal of a stage", () => {
		expect(listedProducts({ ...products, total: undefined }, declared, [{ listing: countingItems }], false)).toEqual({
			refused: "the step's products are missing the counted list people that their domain declares, so the step returned products that don't fit its domain",
		});
		expect(listedProducts(products, declared, [{ listing: limitedItems(-2) }], false)).toEqual({ refused: "can't limit a list to -2 items. Give a count of 0 or more" });
	});
});

describe("a list whose products declare an item schema", () => {
	const ChangesSchema = z.object({ changes: z.array(z.object({ noteId: z.string(), step: z.string().optional() })), total: z.number(), saturated: z.boolean() });
	const declared = listOf(ChangesSchema, "changes");
	const changes = [{ noteId: "a" }, { noteId: "b", step: "show" }];
	const products = { changes, ...counted(changes.length) };
	const comparing = (written: string): TFieldComparison => fieldComparisonSchema.parse(written);
	const whose = (field: string, text: string) => [{ listing: whoseItems(field, comparing(text)), query: whoseQuery(field, comparing(text)) }];

	it("compares by a field its items declare, which the list applies and no store read takes", () => {
		expect(declared.fields).toEqual(["noteId", "step"]);
		expect(listedProducts(products, declared, whose("noteId", 'is "b"'), false)).toEqual({ products: { changes: [changes[1]], total: 1, saturated: false } });
		expect(listQueries(whose("noteId", 'is "b"'), false)).toEqual([]);
		expect(listQueries(whose("noteId", 'is "b"'))).toHaveLength(1);
	});

	it("refuses a field its items don't declare, naming the fields they declare, where the list is empty too", () => {
		const refused = { refused: "the list's items have no field id. Use compare with one of the fields they declare: noteId, step" };
		expect(listedProducts(products, declared, whose("id", 'is "b"'), false)).toEqual(refused);
		expect(listedProducts({ changes: [], ...counted(0) }, declared, whose("id", 'is "b"'), false)).toEqual(refused);
	});
});
