import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { catalogOf } from "../../../test/catalog-fixture.js";
import { typeDeclarationOf } from "./type-declaration.js";

describe("a type's declaration as the type pane lists it", () => {
	const { persisted } = catalogOf({
		types: ["Email", "Person"],
		rels: { Email: { subject: "name", sender: "attributedTo" } },
		edgeRanges: { Email: { sender: ["Person"] } },
		accessLevels: { Email: ["public", "private"] },
	});
	const [emailConcern, personConcern] = [itemAt(Object.values(persisted), 0), itemAt(Object.values(persisted), 1)];
	const email = typeDeclarationOf(emailConcern);

	it("states the description, the id field and the levels of the records", () => {
		expect([email.description, email.idField, email.accessLevels]).toEqual(["Email", "id", ["public", "private"]]);
	});

	it("lists the properties apart from the edges, and each edge with the types it points at", () => {
		expect(email.properties.map(({ field }) => field)).toEqual(["subject"]);
		expect(email.edges).toEqual([{ field: "sender", term: "sender", rel: "attributedTo", targets: ["Person"], open: false }]);
	});

	it("states no keys for a type whose records state their ids, and the fields of each key otherwise", () => {
		expect(email.keys).toBeUndefined();
		expect(typeDeclarationOf({ ...personConcern, keys: [{ inverseFunctional: "email" }, { address: ["a", "b"] }] }).keys).toBe("email, or a and b");
	});
});
