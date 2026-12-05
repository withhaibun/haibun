/**
 * The count a read returns.
 *
 * Counting every record of a type takes work that grows with the records, so a read counts up to a ceiling and stops.
 * A total alone doesn't distinguish a count that reached the end from a count that stopped at the ceiling. A reader
 * that receives only the total can present a partial count as exact. `saturated` distinguishes the two.
 */
import { describe, it, expect } from "vitest";
import { CountedSchema, counted, countedTo, statedRecords } from "./hypermedia.js";

describe("the count a read returns", () => {
	it("states a total that reached the end as exact", () => {
		expect(counted(37)).toEqual({ total: 37, saturated: false });
	});

	it("states a total that reached its ceiling as a lower bound, so a reader can show that more records exist", () => {
		expect(countedTo(1000, 1000)).toEqual({ total: 1000, saturated: true });
	});

	it("states a total under its ceiling as exact, since the count reached the last record", () => {
		expect(countedTo(42, 1000)).toEqual({ total: 42, saturated: false });
	});

	it("distinguishes an exact total of 1000 from a count that stopped at a ceiling of 1000", () => {
		expect(counted(1000).saturated).toBe(false);
		expect(countedTo(1000, 1000).saturated).toBe(true);
		expect(counted(1000).total, "the two hold the same total, so a reader reads `saturated` and not the total").toBe(countedTo(1000, 1000).total);
	});

	it("rejects a count that holds a total without `saturated`", () => {
		expect(() => CountedSchema.parse({ total: 12 })).toThrow();
		expect(() => CountedSchema.parse({ total: -1, saturated: false }), "a count below zero isn't a count").toThrow();
	});

	it("states a count of records in words with its unit, and how many of them a view shows where it shows fewer (A9)", () => {
		expect(statedRecords(counted(1))).toBe("1 record");
		expect(statedRecords(counted(40))).toBe("40 records");
		expect(statedRecords(counted(40), 3)).toBe("3 of 40 records");
		expect(statedRecords(counted(40), 40), "a view that shows every record states the count alone").toBe("40 records");
		expect(statedRecords(countedTo(200, 200), 50)).toBe("50 of 200 or more records");
		expect(statedRecords(countedTo(1, 1)), "a count that stopped at its ceiling is a floor, which counts more than one").toBe("1 or more records");
	});
});
