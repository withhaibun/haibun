import { describe, expect, it } from "vitest";
import { ACCESS_KIND, STORE_ACCESS_FIELD, STORE_ACCESS_LABEL } from "../../records/domains/access-ring.js";
import { recordOfIri } from "../../records/derivations/record-iri.js";
import { storeDeclaring } from "../../test/declared-types.js";
import { GraphQuerySchema, pageBound } from "../domains/quad-types.js";
import { referencedIds } from "../../records/domains/unit.js";
import { AccessQuery, HELD_BY } from "../../domains/resources.js";
import { Access } from "../../domains/access-levels.js";

describe("the records of what a store read and wrote", () => {
	it("each state their record IRI as their @id, as every record a store that names its records reads does", async () => {
		const store = storeDeclaring({ Note: {}, [STORE_ACCESS_LABEL]: { heldBy: HELD_BY.accessRing } });
		await store.merge({ "@type": "Note", id: "n1", accessLevel: Access.unrestricted });
		await store.readRecords({ accessLevel: AccessQuery.all, label: "Note", bound: pageBound(10), offset: 0 });
		const { vertices } = await store.readRecords({ accessLevel: AccessQuery.all, label: STORE_ACCESS_LABEL, bound: pageBound(10), offset: 0 });
		expect(vertices.length, "the store recorded its write and its read").toBeGreaterThan(0);
		for (const vertex of vertices) expect(recordOfIri(vertex["@id"]), JSON.stringify(vertex)).toMatchObject({ lowerLabel: STORE_ACCESS_LABEL.toLowerCase(), id: vertex.id });
	});

	it("is read by its id, also after later accesses, and by a field its type declares", async () => {
		const store = storeDeclaring({ Note: {}, [STORE_ACCESS_LABEL]: { heldBy: HELD_BY.accessRing, filters: [STORE_ACCESS_FIELD.accessKind] } });
		const read = async (query: object) =>
			(await store.readRecords(GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: STORE_ACCESS_LABEL, bound: pageBound(10), ...query }))).vertices;
		await store.merge({ "@type": "Note", id: "n1", accessLevel: Access.unrestricted });
		const [first] = await read({});
		await store.merge({ "@type": "Note", id: "n2", accessLevel: Access.unrestricted });
		await store.readRecords({ accessLevel: AccessQuery.all, label: "Note", bound: pageBound(10), offset: 0 });
		expect(await read({ named: [first?.id] }), "the access of the first write").toEqual([first]);
		expect(await read({ named: ["none"] })).toEqual([]);
		const written = await read({ filters: [{ predicate: STORE_ACCESS_FIELD.accessKind, operator: "eq", value: ACCESS_KIND.write }] });
		expect(
			written.flatMap((vertex) => referencedIds(vertex[STORE_ACCESS_FIELD.accessed])),
			"newest first",
		).toEqual(["n2", "n1"]);
	});

	it("states its earliest access by a page of one, oldest first, which is where what a window of accesses holds begins", async () => {
		const store = storeDeclaring({ Note: {}, [STORE_ACCESS_LABEL]: { heldBy: HELD_BY.accessRing } });
		for (const id of ["n1", "n2", "n3"]) await store.merge({ "@type": "Note", id, accessLevel: Access.unrestricted });
		const oldest = { sortBy: STORE_ACCESS_FIELD.generatedAtTime, sortOrder: "asc" };
		const { vertices } = await store.readRecords(GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: STORE_ACCESS_LABEL, bound: pageBound(1), ...oldest }));
		expect(vertices.flatMap((vertex) => referencedIds(vertex[STORE_ACCESS_FIELD.accessed]))).toEqual(["n1"]);
	});

	it("states no read of a record that a count counts, since a count returns none", async () => {
		const store = storeDeclaring({ Note: { filters: ["status"] }, [STORE_ACCESS_LABEL]: { heldBy: HELD_BY.accessRing } });
		await store.merge({ "@type": "Note", id: "n1", status: "open", accessLevel: Access.unrestricted });
		expect(await store.density({ label: "Note", groupBy: "status", accessLevel: AccessQuery.all })).toEqual({ buckets: [{ open: 1 }] });
		const { vertices } = await store.readRecords({ accessLevel: AccessQuery.all, label: STORE_ACCESS_LABEL, bound: pageBound(10), offset: 0 });
		expect(vertices.map((vertex) => vertex[STORE_ACCESS_FIELD.accessKind])).toEqual([ACCESS_KIND.write]);
	});

	it("reads a second type that declares the same holding as the ring, as the ring's type is read", async () => {
		const SECOND = "RecentTouch";
		const store = storeDeclaring({ Note: {}, [SECOND]: { heldBy: HELD_BY.accessRing } });
		await store.merge({ "@type": "Note", id: "n1", accessLevel: Access.unrestricted });
		const { vertices } = await store.readRecords({ accessLevel: AccessQuery.all, label: SECOND, bound: pageBound(10), offset: 0 });
		expect(vertices.length, "the store recorded its write").toBeGreaterThan(0);
		for (const vertex of vertices) expect(vertex["@type"], JSON.stringify(vertex)).toBe(SECOND);
	});
});
