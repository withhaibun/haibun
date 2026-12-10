import { describe, expect, it } from "vitest";
import { STORE_ACCESS_LABEL } from "../../records/domains/access-ring.js";
import { recordOfIri } from "../../records/derivations/record-iri.js";
import { storeDeclaring } from "../../test/declared-types.js";
import { pageBound } from "../domains/quad-types.js";
import { AccessQuery, HELD_BY } from "../../domains/resources.js";

describe("the records of what a store read and wrote", () => {
	it("each state their record IRI as their @id, as every record a store that names its records reads does", async () => {
		const store = storeDeclaring({ Note: {}, [STORE_ACCESS_LABEL]: { heldBy: HELD_BY.accessRing } });
		await store.merge({ "@type": "Note", id: "n1", accessLevel: "public" });
		await store.readRecords({ accessLevel: AccessQuery.all, label: "Note", bound: pageBound(10), offset: 0 });
		const { vertices } = await store.readRecords({ accessLevel: AccessQuery.all, label: STORE_ACCESS_LABEL, bound: pageBound(10), offset: 0 });
		expect(vertices.length, "the store recorded its write and its read").toBeGreaterThan(0);
		for (const vertex of vertices) expect(recordOfIri(vertex["@id"]), JSON.stringify(vertex)).toMatchObject({ lowerLabel: STORE_ACCESS_LABEL.toLowerCase(), id: vertex.id });
	});

	it("reads a second type that declares the same holding as the ring, as the ring's type is read", async () => {
		const SECOND = "RecentTouch";
		const store = storeDeclaring({ Note: {}, [SECOND]: { heldBy: HELD_BY.accessRing } });
		await store.merge({ "@type": "Note", id: "n1", accessLevel: "public" });
		const { vertices } = await store.readRecords({ accessLevel: AccessQuery.all, label: SECOND, bound: pageBound(10), offset: 0 });
		expect(vertices.length, "the store recorded its write").toBeGreaterThan(0);
		for (const vertex of vertices) expect(vertex["@type"], JSON.stringify(vertex)).toBe(SECOND);
	});
});
