import { describe, expect, it } from "vitest";
import { CONCEPT_LABEL } from "../../domains/record-labels.js";
import { referenceTo } from "../domains/unit.js";
import { recordIri } from "./record-iri.js";
import { conceptLinksOf, conceptsUnder, type TConceptLinks } from "./concepts.js";

/** A concept with its record IRI under the `rec` prefix, the broader concepts it names and the IRI it matches exactly. */
const concept = (id: string, broader: string[] = [], exactMatch?: string): TConceptLinks => ({
	id,
	iri: recordIri("rec", CONCEPT_LABEL, id),
	broader,
	...(exactMatch === undefined ? {} : { exactMatch }),
});

describe("the concepts that fall under a concept", () => {
	it("are the concept and each concept whose broader chain reaches it", () => {
		const held = [concept("baking"), concept("sourdough", ["baking"]), concept("rye", ["sourdough"]), concept("knitting")];
		expect(conceptsUnder(held, "baking")).toEqual(["baking", "sourdough", "rye"]);
		expect(conceptsUnder(held, "sourdough"), "a broader concept doesn't fall under a narrower one").toEqual(["sourdough", "rye"]);
	});

	it("hold each concept of a cycle of broader concepts once", () => {
		expect(conceptsUnder([concept("a", ["c"]), concept("b", ["a"]), concept("c", ["b"])], "a")).toEqual(["a", "b", "c"]);
	});

	it("include a concept that matches one of them exactly, either way, and the concepts narrower than it", () => {
		const remote = "https://social.example/tags/baking";
		const held = [
			concept("baking", [], remote),
			concept("remote-baking", [], remote),
			concept("bread", [], recordIri("rec", CONCEPT_LABEL, "baking")),
			concept("rye", ["remote-baking"]),
			concept("knitting", [], "https://social.example/tags/knitting"),
		];
		expect(conceptsUnder(held, "baking").sort()).toEqual(["baking", "bread", "remote-baking", "rye"]);
		expect(conceptsUnder(held, "bread").sort(), "a concept whose exactMatch is another's record IRI").toEqual(["baking", "bread", "remote-baking", "rye"]);
	});

	it("are the concept alone where the list doesn't hold it", () => {
		expect(conceptsUnder([concept("baking")], "unknown")).toEqual(["unknown"]);
	});

	it("read a concept's links as a store reads its record", () => {
		const read = { "@id": recordIri("rec", CONCEPT_LABEL, "sourdough"), id: "sourdough", broader: referenceTo(CONCEPT_LABEL, "baking"), exactMatch: "https://x.example/t" };
		expect(conceptLinksOf(read)).toEqual({ id: "sourdough", iri: "rec:concept/sourdough", broader: ["baking"], exactMatch: "https://x.example/t" });
	});
});
