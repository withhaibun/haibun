/** A store without transactions writes and removes a batch one unit after another, and reports each unit it refuses in its place. */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { storeOfDomains } from "../../test/declared-types.js";
import { declareDomain } from "../../domains/declared-at.js";
import { Access, AccessQuery, LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import { WRITE_VERB, type TRemoval, type TUnitWrite } from "../domains/unit.js";
import { mergeAll, refusedUnitsStart, removeEach, unitRefusedAt, writeAll } from "./write-many.js";
import { pageBound } from "../../steps/domains/quad-types.js";

const ITEM = "Item";
const itemDomain = declareDomain({
	selectors: ["item"],
	schema: PersistedVertexSchema.extend({ id: z.string(), count: z.number() }),
	description: "An item a test writes in batches.",
	topology: {
		persistedAs: ITEM,
		identity: MADE_HERE,
		id: "id",
		accessLevel: Access.confidential,
		properties: { id: LinkRelations.IDENTIFIER.rel, count: LinkRelations.VALUE.rel },
	},
});
const item = (id: string) => ({ "@type": ITEM, id, count: 1, accessLevel: Access.confidential });

describe("a batch of units in a store without transactions", () => {
	it("writes each unit, and reports a create of a record the store holds while the others are written", async () => {
		const store = storeOfDomains([itemDomain]);
		await store.create(item("held"));
		const written = await store.writeMany([
			{ verb: WRITE_VERB.create, node: item("first") },
			{ verb: WRITE_VERB.create, node: item("held") },
			{ verb: WRITE_VERB.merge, node: item("last") },
		]);
		expect(written.map((outcome) => ("refused" in outcome ? "refused" : outcome.id))).toEqual(["first", "refused", "last"]);
	});

	it("removes each unit, and reports a removal the store refuses while the others are made", async () => {
		const store = storeOfDomains([itemDomain]);
		for (const id of ["one", "two"]) await store.create(item(id));
		const refusing = { remove: (removal: TRemoval) => (removal.id === "held" ? Promise.reject(new Error("the store refuses it")) : store.remove(removal)) };
		const removed = await removeEach(
			refusing,
			["one", "held", "two"].map((id) => ({ label: ITEM, id })),
		);
		expect(removed).toEqual([{ removed: { label: ITEM, id: "one" } }, { refused: "the store refuses it" }, { removed: { label: ITEM, id: "two" } }]);
		expect(await store.readRecords({ accessLevel: AccessQuery.all, label: ITEM, bound: pageBound(10) })).toMatchObject({ vertices: [] });
	});
});

describe("mergeAll", () => {
	it("merges each node and returns the id of each node's record in their order", async () => {
		const store = storeOfDomains([itemDomain]);
		expect(await mergeAll(store, [item("first"), item("second"), item("first")])).toEqual(["first", "second", "first"]);
	});
});

describe("writeAll", () => {
	it("returns the id of each unit's record in their order", async () => {
		const store = storeOfDomains([itemDomain]);
		expect(
			await writeAll(store, [
				{ verb: WRITE_VERB.create, node: item("first") },
				{ verb: WRITE_VERB.create, node: item("second") },
			]),
		).toEqual(["first", "second"]);
	});

	it("throws with the refusal of each unit the store refused, while the others are written", async () => {
		const store = storeOfDomains([itemDomain]);
		await store.create(item("one"));
		await store.create(item("two"));
		const units = ["one", "new", "two"].map((id) => ({ verb: WRITE_VERB.create, node: item(id) }));
		const message = await writeAll(store, units).catch((error: Error) => error.message);
		expect(message).toContain(`${refusedUnitsStart(2, 3)}: ${unitRefusedAt(1)}: `);
		expect(message).toContain(`; ${unitRefusedAt(3)}: `);
	});

	/** A store that writes through `store` and holds each batch it was given. */
	const recording = (store: ReturnType<typeof storeOfDomains>) => {
		const batches: TUnitWrite[][] = [];
		return { batches, writeMany: (units: readonly TUnitWrite[]) => (batches.push([...units]), store.writeMany(units)) };
	};

	it("writes a merge that states the same node as an earlier merge of its record once, and returns its id for each", async () => {
		const writer = recording(storeOfDomains([itemDomain]));
		const shared = { verb: WRITE_VERB.merge, node: item("shared") };
		expect(await writeAll(writer, [shared, { verb: WRITE_VERB.create, node: item("own") }, shared])).toEqual(["shared", "own", "shared"]);
		expect(writer.batches).toEqual([[shared, { verb: WRITE_VERB.create, node: item("own") }]]);
	});

	it("writes a merge again where a unit between the two writes its record", async () => {
		const store = storeOfDomains([itemDomain]);
		await store.create(item("shared"));
		const version = await store.versionOf({ label: ITEM, id: "shared" });
		const writer = recording(store);
		const shared = { verb: WRITE_VERB.merge, node: item("shared") };
		const units: TUnitWrite[] = [{ verb: WRITE_VERB.update, node: { ...item("shared"), count: 2 }, version }, shared, shared];
		await writeAll(writer, [shared, ...units]);
		expect(writer.batches.flat().length).toBe(3);
	});
});
