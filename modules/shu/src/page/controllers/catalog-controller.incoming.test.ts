import { describe, it, expect } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { typeNotDeclaredRefusal } from "@haibun/core/lib/records/derivations/concern-type.js";
import { catalog, incomingRelationsOf } from "./catalog-controller.js";
import { declareSpec } from "../../test/catalog-fixture.js";

describe("the relations that reach a type and the fields its record pane shows first", () => {
	it("names each edge of a shown type whose range holds the type, by its declared phrase, and leaves the hidden groups out", () => {
		declareSpec({
			types: ["Person", "Mail", "Step"],
			rels: { Mail: { from: LinkRelations.FROM_ACTOR.rel, cc: "linksTo" }, Step: { by: "linksTo" } },
			edgeRanges: { Mail: { from: ["Person"], cc: ["Person", "Group"] }, Step: { by: ["Person"] } },
			instrumentationTypes: ["Step"],
		});
		expect(incomingRelationsOf("Person").map(({ from, edge }) => `${from}.${edge}`)).toEqual(["Mail.from", "Mail.cc"]);
		expect(incomingRelationsOf("Mail")).toEqual([]);
	});

	it("lists the properties and then the edges a type declares, in its order", () => {
		declareSpec({ types: ["Mail"], rels: { Mail: { subject: "name", from: "linksTo" } }, edgeRanges: { Mail: { from: ["Person"] } } });
		expect(catalog().requireType("Mail").primaryFields).toEqual(["subject", "from"]);
		expect(() => catalog().requireType("Unknown").primaryFields).toThrow(typeNotDeclaredRefusal("Unknown"));
	});
});
