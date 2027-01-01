/** A read of one type in pages after an id, as the in-memory store reads it: in the order of the ids, ascending, each record once. */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, PersistedVertexSchema, AccessQuery } from "../../domains/resources.js";
import { storeOfDomains } from "../../test/declared-types.js";
import { NODE_KEY } from "../domains/unit.js";
import { declareDomain } from "../../domains/declared-at.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { keysetStatedRefusal, NOT_ASCENDING_STATED, offsetStated } from "./read-records.js";

const ITEM = "Item";
const ItemSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string() });
const ITEM_DOMAIN = declareDomain({
	selectors: ["item"],
	schema: ItemSchema,
	description: "An item a test reads in pages.",
	topology: { persistedAs: ITEM, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel } },
});
/** Ids whose punctuation orders them apart from their letters. */
const IDS = ["p/f1#follows/1", "p/f10#follows/1", "p/f2#follows/1", "p/f1/x", "p/f1-y", "p.f1"];

async function storeOfItems() {
	const store = storeOfDomains([ITEM_DOMAIN]);
	for (const id of IDS) await store.merge({ [NODE_KEY.type]: ITEM, id, name: id, accessLevel: Access.confidential });
	return store;
}

describe("a read of a type in pages after an id", () => {
	it("starts at the first id after the empty id, and reads each record once across its pages, where one already read is removed between two pages", async () => {
		const store = await storeOfItems();
		const pageAfter = async (after: string) =>
			(await store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, bound: pageBound(2), sortOrder: "asc", skipCount: true, after })).vertices.map((vertex) =>
				String(vertex.id),
			);
		const read = await pageAfter("");
		expect(read).toEqual([...IDS].sort().slice(0, 2));
		const removed = read[0] as string;
		await store.remove({ label: ITEM, id: removed });
		const last = () => read.at(-1) as string;
		for (let page = await pageAfter(last()); page.length > 0; page = await pageAfter(last())) read.push(...page);
		expect(read, "each record once, in the order of the ids, where an offset would have skipped the one past the removed record").toEqual([...IDS].sort());
	});

	it("refuses a page after an id that states a sort field, an offset, named records, or a sort that isn't ascending", async () => {
		const store = await storeOfItems();
		await expect(store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, after: "", sortOrder: "asc", sortBy: "name", bound: pageBound(1) })).rejects.toThrow(
			keysetStatedRefusal(["sortBy"]),
		);
		await expect(store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, after: "", sortOrder: "asc", offset: 1, bound: pageBound(1) })).rejects.toThrow(
			keysetStatedRefusal([offsetStated(1)]),
		);
		await expect(store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, after: "", sortOrder: "asc", named: ["p.f1"], bound: pageBound(1) })).rejects.toThrow(
			keysetStatedRefusal(["named"]),
		);
		await expect(store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, after: "", bound: pageBound(1) })).rejects.toThrow(keysetStatedRefusal([NOT_ASCENDING_STATED]));
	});
});
