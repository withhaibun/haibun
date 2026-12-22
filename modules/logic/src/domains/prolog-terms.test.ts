/** A value reaches EYE as one Prolog term, whatever its text holds. */
import { describe, expect, it } from "vitest";
import { DataFactory } from "n3";
import { notIriTextRefusal } from "@haibun/core/lib/domains/iri.js";
import { XSD } from "@haibun/core/lib/domains/vocabularies.js";
import { notNativeRefusal, prologOf } from "./prolog-terms.js";

const { literal, namedNode } = DataFactory;

describe("a value as EYE holds it", () => {
	it("is a quoted atom, a number or a boolean", () => {
		expect(prologOf(namedNode("urn:t:o'brien"))).toBe("'<urn:t:o\\'brien>'");
		expect(["7", "-1.5", "1e+21"].map((text) => prologOf(literal(text, namedNode(XSD.decimal))))).toEqual(["7", "-1.5", "1e+21"]);
		expect(prologOf(literal("true", namedNode(XSD.boolean)))).toBe("true");
	});

	it("is refused where its text isn't what its term states, since EYE would read the text as Prolog or print it as N3", () => {
		const iri = "urn:t:a> <urn:t:p> <urn:t:b";
		expect(() => prologOf(namedNode(iri))).toThrow(notIriTextRefusal(iri));
		for (const [text, datatype] of [
			["1). halt", XSD.integer],
			["maybe", XSD.boolean],
		] as const) {
			const value = literal(text, namedNode(datatype));
			expect(() => prologOf(value)).toThrow(notNativeRefusal(value));
		}
	});
});
