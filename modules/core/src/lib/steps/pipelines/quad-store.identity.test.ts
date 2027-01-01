/**
 * A record is addressable by its identity field. A record without a value in that field is refused, since a write under
 * the literal subject "undefined" isn't read and the next such record overwrites it.
 */
import { describe, expect, it } from "vitest";
import { QuadStore, newStoreChain } from "./quad-store.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { storeDeclaring } from "../../test/declared-types.js";
import { Access, AccessQuery } from "../../domains/resources.js";
import { idSourceMissingRefusal, statedIdsRefusal } from "../../records/derivations/unit-parts.js";

describe("the identity of a written record", () => {
	it('refuses a record without a value in its identity field, rather than writing it under "undefined"', async () => {
		const store = new QuadStore(newStoreChain());
		await expect(store.merge({ accessLevel: Access.confidential, "@type": "Thing", path: "src/a.ts", name: "a" })).rejects.toThrow(idSourceMissingRefusal("Thing", "id"));
		expect(await store.query({ namedGraph: "Thing" })).toHaveLength(0);
	});

	it("refuses an empty or whitespace identity, which doesn't address a record either", async () => {
		const store = new QuadStore(newStoreChain());
		await expect(store.merge({ accessLevel: Access.confidential, "@type": "Thing", id: "" })).rejects.toThrow(statedIdsRefusal("Thing", "id", "", undefined));
		await expect(store.merge({ accessLevel: Access.confidential, "@type": "Thing", id: "   " })).rejects.toThrow(statedIdsRefusal("Thing", "id", "   ", undefined));
	});

	it("writes each record of a type it doesn't declare under its id", async () => {
		const store = new QuadStore(newStoreChain());
		await store.merge({ "@type": "Thing", id: "a", name: "first", accessLevel: Access.confidential });
		await store.merge({ "@type": "Thing", id: "b", name: "second", accessLevel: Access.confidential });
		const subjects = [...new Set((await store.query({ namedGraph: "Thing" })).map((q) => q.subject))].sort();
		expect(subjects, "two records, which an unaddressable write collapsed into one").toEqual(["a", "b"]);
	});

	it("identifies a record by the field its type's declaration states", async () => {
		const store = storeDeclaring({ File: { id: "path" } });
		await store.merge({ "@type": "File", path: "src/a.ts", name: "a", accessLevel: Access.confidential });
		expect(await recordOf(store, "File", "src/a.ts", AccessQuery.all)).toBeDefined();
	});

	it("refuses a record without the field its type's declaration states, naming the field", async () => {
		const store = storeDeclaring({ File: { id: "path" } });
		await expect(store.merge({ "@type": "File", name: "a", accessLevel: Access.confidential })).rejects.toThrow(idSourceMissingRefusal("File", "path"));
	});
});
