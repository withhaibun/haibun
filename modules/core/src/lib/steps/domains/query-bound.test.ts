import { describe, expect, it } from "vitest";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { carriedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { BOUND_PER, pageBound, QUERY_BOUND, typeBound } from "./quad-types.js";
import { queriedList, statedBound } from "./query-bound.js";

/** The refusal a call throws, as its cause and its remedy. */
const refusalOf = (call: () => unknown) => {
	try {
		call();
	} catch (err) {
		return carriedRefusal(err);
	}
	throw new Error("the call returned where it is refused");
};

describe("a stated bound", () => {
	it("returns a whole number from 1 to MAX_PAGE_ROWS", () => {
		expect(statedBound("limit", 1)).toBe(1);
		expect(statedBound("limit", MAX_PAGE_ROWS)).toBe(MAX_PAGE_ROWS);
	});

	it.each([
		[0, "too_small"],
		[-1, "too_small"],
		[1.5, "invalid_type"],
		[MAX_PAGE_ROWS + 1, "too_big"],
	])("refuses %s with the field, the issue and the field to correct", (limit, issue) => {
		expect(refusalOf(() => statedBound("limit", limit))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "limit", issue }, remedy: { do: REMEDY.edit, field: "limit" } });
	});
});

describe("a list query over a step's ceiling", () => {
	const ceiling = { label: "Note", bound: pageBound(50) };

	it("reads the step's limit where the list doesn't state one, and the list's where it is smaller", () => {
		expect(queriedList(ceiling, {}, QUERY_BOUND.ceiling)?.query.bound).toEqual(pageBound(50));
		expect(queriedList(ceiling, { limit: 10 }, QUERY_BOUND.ceiling)?.query.bound).toEqual(pageBound(10));
	});

	it("reads the step's limit where the list's is larger, up to MAX_PAGE_ROWS", () => {
		expect(queriedList(ceiling, { limit: 200 }, QUERY_BOUND.ceiling)?.query.bound).toEqual(pageBound(50));
		expect(queriedList(ceiling, { limit: MAX_PAGE_ROWS }, QUERY_BOUND.ceiling)?.query.bound).toEqual(pageBound(50));
	});

	it("refuses a list's limit above MAX_PAGE_ROWS, rather than reading the ceiling", () => {
		expect(refusalOf(() => queriedList(ceiling, { limit: MAX_PAGE_ROWS + 1 }, QUERY_BOUND.ceiling))).toEqual({
			refused: { cause: REFUSAL_CAUSE.invalid, field: "count", issue: "too_big" },
			remedy: { do: REMEDY.edit, field: "count" },
		});
		expect(() => queriedList(ceiling, { limit: MAX_PAGE_ROWS + 1 }, QUERY_BOUND.stated), "a stated page refuses it alike").toThrow();
	});

	it("narrows the read by the list's filters at the store under a ceiling, and not under a stated page", () => {
		const filters = [{ predicate: "name", operator: "eq" as const, value: "a" }];
		expect(queriedList(ceiling, { filters }, QUERY_BOUND.ceiling)?.query.expression).toBeDefined();
		expect(queriedList(ceiling, { filters }, QUERY_BOUND.stated)).toBeUndefined();
	});

	it("holds a stated page's offset and limit within it", () => {
		expect(queriedList(ceiling, { skip: 20, limit: 40 }, QUERY_BOUND.stated)?.query).toMatchObject({ offset: 20, bound: pageBound(30) });
		expect(queriedList(ceiling, { skip: 50 }, QUERY_BOUND.stated), "an offset past the page").toBeUndefined();
	});

	it("reads a bound per type only without a list's filters, offset or limit", () => {
		const perType = { label: "Note", bound: typeBound(5) };
		expect(queriedList(perType, {}, QUERY_BOUND.stated)?.query.bound).toEqual({ limit: 5, per: BOUND_PER.type });
		expect(queriedList(perType, { limit: 2 }, QUERY_BOUND.stated)).toBeUndefined();
	});
});
