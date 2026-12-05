import { describe, expect, it } from "vitest";
import { STORE_WIDE } from "../domains/feature-trace.js";
import { graphKeyOf, readKeysOf } from "./store-keys.js";

describe("the store keys of a read", () => {
	it("reads a named graph by its name, and the whole store where a read doesn't name one", () => {
		expect(graphKeyOf("Note")).toBe("Note");
		expect(graphKeyOf(undefined)).toBe(STORE_WIDE);
	});
	it("reads a record query by its label, else by each type a term reads, else as the whole store", () => {
		expect(readKeysOf({ label: "Note", types: ["Email"] })).toEqual(["Note"]);
		expect(readKeysOf({ types: ["Email", "Note"] })).toEqual(["Email", "Note"]);
		expect(readKeysOf({})).toEqual([STORE_WIDE]);
	});
});
