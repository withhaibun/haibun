import { describe, expect, it } from "vitest";
import { STORE_WIDE } from "../domains/feature-trace.js";
import { graphKeyOf, readKeysOf, writeKeysOf } from "./store-keys.js";

describe("the store keys of a read", () => {
	it("reads a named graph by its name, and the whole store where a read doesn't name one", () => {
		expect(graphKeyOf("Note")).toBe("Note");
		expect(graphKeyOf(undefined)).toBe(STORE_WIDE);
	});
	it("reads a record query by its label with the CURIE of each record it names, else by each type a term reads, else as the whole store", () => {
		expect(readKeysOf({ label: "Note", named: ["n1", "n2"] })).toEqual(["Note", "Note:n1", "Note:n2"]);
		expect(readKeysOf({ label: "Note", types: ["Email"] })).toEqual(["Note"]);
		expect(readKeysOf({ types: ["Email", "Note"] })).toEqual(["Email", "Note"]);
		expect(readKeysOf({})).toEqual([STORE_WIDE]);
	});
	it("generates a record's CURIE, its type and the store on a write, and the type and the store on a write of each record of a type", () => {
		expect(writeKeysOf("Note", "n1")).toEqual(["Note:n1", "Note", STORE_WIDE]);
		expect(writeKeysOf("Note", undefined)).toEqual(["Note", STORE_WIDE]);
	});
});
