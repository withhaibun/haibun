import { describe, expect, it } from "vitest";
import { selectedAfter } from "./row-selection.js";

describe("the records a press selects", () => {
	it("selects a record alone, clears the one record selected, and adds or takes out a record with ctrl", () => {
		expect([...selectedAfter(new Set(["a", "b"]), "c", false)]).toEqual(["c"]);
		expect([...selectedAfter(new Set(["c"]), "c", false)]).toEqual([]);
		expect([...selectedAfter(new Set(["a"]), "c", true)]).toEqual(["a", "c"]);
		expect([...selectedAfter(new Set(["a", "c"]), "c", true)]).toEqual(["a"]);
	});
});
