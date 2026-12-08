import { describe, expect, it } from "vitest";
import { productsViewOf } from "./step-products.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";

describe("productsViewOf", () => {
	const record = { persistedAs: "SeqPath", id: "1796755576543-1.51.-1.49" };
	const products = {
		total: 1,
		saturated: false,
		annotations: [{ id: "a" }],
		_about: { persistedAs: "File", id: "f" },
		_seqPath: [51, -1, 49],
		_type: "annotations",
		_summary: "annotations",
		_description: "The annotations anchored in a record",
		_record: record,
	};

	it("splits products into their domain, their records, the fields that hold one value and the fields that hold a structure", () => {
		expect(productsViewOf(products)).toEqual({
			domain: "annotations",
			summary: "annotations",
			description: "The annotations anchored in a record",
			record,
			about: { persistedAs: "File", id: "f" },
			verdict: undefined,
			fields: [
				{ name: "total", value: "1" },
				{ name: "saturated", value: "false" },
			],
			structures: { annotations: [{ id: "a" }] },
		});
	});

	it("takes the verdict products state of themselves out of their fields", () => {
		const view = productsViewOf({ verdict: VERDICT.refuted, reason: "x", _type: "claim" });
		expect([view.verdict, view.fields]).toEqual([VERDICT.refuted, [{ name: "reason", value: "x" }]]);
	});

	it("states a result that isn't an object as one structure", () => {
		expect(productsViewOf(["a"])).toMatchObject({ domain: undefined, fields: [], structures: { result: ["a"] } });
	});
});
