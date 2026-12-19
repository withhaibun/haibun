import { describe, expect, it } from "vitest";
import { CONCEPT_LABEL } from "../domains/record-labels.js";
import { fieldComparisonSchema } from "../domains/lists.js";
import { referenceTo } from "../records/domains/unit.js";
import { recordIri } from "../records/derivations/record-iri.js";
import type { TRecordsPage } from "../steps/domains/quad-types.js";
import { conceptComparison, expansionLimitRefusal, MAX_EXPANDED_CONCEPTS } from "./concepts.js";

/** A store that reads `vertices` as its concepts, counting `total`. */
const storeOf = (vertices: TRecordsPage["vertices"], total = vertices.length) => ({
	readRecords: async (): Promise<TRecordsPage> => ({ vertices, total, saturated: false, order: [] }),
});
const read = (id: string, broader?: string) => ({
	"@id": recordIri("rec", CONCEPT_LABEL, id),
	id,
	...(broader === undefined ? {} : { broader: referenceTo(CONCEPT_LABEL, broader) }),
});

describe("a falls under comparison", () => {
	it("compares a field with each concept that falls under its concept", async () => {
		const expanded = await conceptComparison(storeOf([read("baking"), read("sourdough", "baking")]), fieldComparisonSchema.parse('falls under "baking"'));
		expect(expanded).toEqual({ operator: "in", value: "baking", values: ["baking", "sourdough"] });
	});

	it("leaves another comparison as written, without a read", async () => {
		const is = fieldComparisonSchema.parse('is "baking"');
		expect(await conceptComparison({ readRecords: () => Promise.reject(new Error("read")) }, is)).toBe(is);
	});

	it("refuses a store that holds more concepts than its bound", async () => {
		await expect(conceptComparison(storeOf([read("baking")], MAX_EXPANDED_CONCEPTS + 1), fieldComparisonSchema.parse('falls under "baking"'))).rejects.toThrow(
			expansionLimitRefusal(String(MAX_EXPANDED_CONCEPTS + 1)),
		);
	});
});
