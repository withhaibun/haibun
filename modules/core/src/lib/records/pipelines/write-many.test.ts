/** A store without transactions writes and removes a batch one unit after another, and reports each unit it refuses in its place. */
import { describe, expect, it } from "vitest";
import { storeOfDomains } from "../../test/declared-types.js";
import { factDomainDefinition, FACT_FIELD } from "../domains/facts.js";
import { Access, FACT_LABEL, AccessQuery } from "../../domains/resources.js";
import { WRITE_VERB, type TRemoval, type TUnitWrite } from "../domains/unit.js";
import { mergeAll, refusedUnitsStart, removeEach, unitRefusedAt, writeAll } from "./write-many.js";
import { pageBound } from "../../steps/domains/quad-types.js";

const fact = (id: string) => ({
	"@type": FACT_LABEL,
	[FACT_FIELD.id]: id,
	[FACT_FIELD.domain]: "d",
	[FACT_FIELD.value]: 1,
	[FACT_FIELD.actuality]: "a-1",
	[FACT_FIELD.generatedAtTime]: "2026-11-10T00:00:00.000Z",
	accessLevel: Access.private,
});

describe("a batch of units in a store without transactions", () => {
	it("writes each unit, and reports a create of a record the store holds while the others are written", async () => {
		const store = storeOfDomains([factDomainDefinition]);
		await store.create(fact("held"));
		const written = await store.writeMany([
			{ verb: WRITE_VERB.create, node: fact("first") },
			{ verb: WRITE_VERB.create, node: fact("held") },
			{ verb: WRITE_VERB.merge, node: fact("last") },
		]);
		expect(written.map((outcome) => ("refused" in outcome ? "refused" : outcome.id))).toEqual(["first", "refused", "last"]);
	});

	it("removes each unit, and reports a removal the store refuses while the others are made", async () => {
		const store = storeOfDomains([factDomainDefinition]);
		for (const id of ["one", "two"]) await store.create(fact(id));
		const refusing = { remove: (removal: TRemoval) => (removal.id === "held" ? Promise.reject(new Error("the store refuses it")) : store.remove(removal)) };
		const removed = await removeEach(
			refusing,
			["one", "held", "two"].map((id) => ({ label: FACT_LABEL, id })),
		);
		expect(removed).toEqual([{ removed: { label: FACT_LABEL, id: "one" } }, { refused: "the store refuses it" }, { removed: { label: FACT_LABEL, id: "two" } }]);
		expect(await store.readRecords({ accessLevel: AccessQuery.all, label: FACT_LABEL, bound: pageBound(10) })).toMatchObject({ vertices: [] });
	});
});

describe("mergeAll", () => {
	it("merges each node and returns the id of each node's record in their order", async () => {
		const store = storeOfDomains([factDomainDefinition]);
		expect(await mergeAll(store, [fact("first"), fact("second"), fact("first")])).toEqual(["first", "second", "first"]);
	});
});

describe("writeAll", () => {
	it("returns the id of each unit's record in their order", async () => {
		const store = storeOfDomains([factDomainDefinition]);
		expect(
			await writeAll(store, [
				{ verb: WRITE_VERB.create, node: fact("first") },
				{ verb: WRITE_VERB.create, node: fact("second") },
			]),
		).toEqual(["first", "second"]);
	});

	it("throws with the refusal of each unit the store refused, while the others are written", async () => {
		const store = storeOfDomains([factDomainDefinition]);
		await store.create(fact("one"));
		await store.create(fact("two"));
		const units = ["one", "new", "two"].map((id) => ({ verb: WRITE_VERB.create, node: fact(id) }));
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
		const writer = recording(storeOfDomains([factDomainDefinition]));
		const shared = { verb: WRITE_VERB.merge, node: fact("shared") };
		expect(await writeAll(writer, [shared, { verb: WRITE_VERB.create, node: fact("own") }, shared])).toEqual(["shared", "own", "shared"]);
		expect(writer.batches).toEqual([[shared, { verb: WRITE_VERB.create, node: fact("own") }]]);
	});

	it("writes a merge again where a unit between the two writes its record", async () => {
		const store = storeOfDomains([factDomainDefinition]);
		await store.create(fact("shared"));
		const version = await store.versionOf({ label: FACT_LABEL, id: "shared" });
		const writer = recording(store);
		const shared = { verb: WRITE_VERB.merge, node: fact("shared") };
		const units: TUnitWrite[] = [{ verb: WRITE_VERB.update, node: { ...fact("shared"), [FACT_FIELD.value]: 2 }, version }, shared, shared];
		await writeAll(writer, [shared, ...units]);
		expect(writer.batches.flat().length).toBe(3);
	});
});
