import { ITSELF } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { catalogOf } from "../../../test/catalog-fixture.js";
import { typeDeclarationOf } from "./type-declaration.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

describe("a type's declaration as the type pane lists it", () => {
	const { persisted } = catalogOf({
		types: ["Email", "Person"],
		rels: { Email: { subject: "name", sender: "attributedTo" } },
		edgeRanges: { Email: { sender: ["Person"] } },
		accessLevels: { Email: [Access.unrestricted, Access.confidential] },
	});
	const [emailConcern, personConcern] = [itemAt(Object.values(persisted), 0), itemAt(Object.values(persisted), 1)];
	const email = typeDeclarationOf(emailConcern);

	it("states the id field and the levels of the records", () => {
		expect([email.idField, email.accessLevels]).toEqual(["id", [Access.unrestricted, Access.confidential]]);
	});

	it("lists the properties apart from the edges, and each edge with the types it points at", () => {
		expect(email.properties.map(({ field }) => field)).toEqual(["subject"]);
		expect(email.edges).toEqual([{ field: "sender", term: "sender", rel: "attributedTo", targets: ["Person"], open: false }]);
	});

	it("states what identifies a record of the type, in words", () => {
		expect(email.identity).toBe("an id this instance makes");
		expect(typeDeclarationOf({ ...personConcern, identity: [{ named: "email", by: ITSELF }, { key: ["a", "b"] }] }).identity).toBe("email, or a and b");
	});
});
