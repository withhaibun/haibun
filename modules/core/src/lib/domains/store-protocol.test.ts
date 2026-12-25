import { describe, expect, it } from "vitest";
import { QuadStore, newStoreChain } from "../steps/pipelines/quad-store.js";
import { handleStoreCall, isStoreMethod, requiredStoreCapability, STORE_READ, STORE_WRITE, UnitsWrittenSchema } from "./store-protocol.js";
import { itemAt } from "./item-at.js";
import { GraphQueryResultSchema, pageBound } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { storeDeclaring, TEST_LEVELS, testServedWrite } from "../test/declared-types.js";
import { referenceTo } from "../records/domains/unit.js";
import { Access, AccessQuery, LinkRelations } from "./resources.js";
import { REFUSAL_CAUSE, REMEDY } from "./refusal-terms.js";
import { rejectionOf } from "../test/refusals.js";
import { recordIri } from "../records/derivations/record-iri.js";

describe("store protocol capability classification", () => {
	it("requires store.write for anything that changes the store and store.read otherwise", () => {
		for (const m of ["create", "update", "merge", "remove", "clear"]) expect(requiredStoreCapability(`store.${m}`)).toBe(STORE_WRITE);
		for (const m of ["get", "query", "all", "readRecords", "distinctPropertyValues", "getClusteredQuads"]) expect(requiredStoreCapability(`store.${m}`)).toBe(STORE_READ);
	});

	it("recognizes exactly the wire methods", () => {
		expect(isStoreMethod("store.merge")).toBe(true);
		expect(isStoreMethod("store.write"), "a write states its verb").toBe(false);
		expect(isStoreMethod("store.dropTables")).toBe(false);
		expect(isStoreMethod("GraphSourceStepper-getClusteredQuads")).toBe(false);
	});
});

/** Runs a store call as the serving instance runs it for its caller. */
const callStore = (store: IQuadStore, method: string, params: unknown) => handleStoreCall(store, method, params, testServedWrite);

describe("handleStoreCall", () => {
	it("round-trips an individual and envelopes results so undefined survives JSON", async () => {
		const store = storeDeclaring({ Widget: {} });
		const written = await callStore(store, "store.create", { node: { "@type": "Widget", id: "w-1", name: "One", accessLevel: Access.private } });
		expect(written.result, "a write outside a step doesn't list the records it wrote").toEqual({ value: "w-1", written: [], refused: [] });
		const got = await callStore(store, "store.readRecords", { query: { label: "Widget", accessLevel: AccessQuery.all, named: ["w-1"], bound: pageBound(1) } });
		expect(GraphQueryResultSchema.parse(got.result).vertices).toEqual([
			{ "@id": recordIri("Widget", "w-1"), "@type": "Widget", id: "w-1", name: "One", accessLevel: Access.private },
		]);
		const missing = await callStore(store, "store.get", { subject: "w-2", predicate: "name", namedGraph: "Widget" });
		expect(missing).toEqual({ result: undefined });
	});

	it("fails fast on params that do not match the wire contract", async () => {
		const store = new QuadStore(newStoreChain());
		await expect(callStore(store, "store.create", { node: { id: "w-1" } })).rejects.toThrow();
		await expect(callStore(store, "store.getClusteredQuads", { perTypeLimit: 10 })).rejects.toThrow();
	});

	it("returns the level and the version the store wrote each unit at, and a transport refuses an outcome without either", async () => {
		const store = new QuadStore(newStoreChain());
		const { result } = await callStore(store, "store.writeMany", { units: [{ verb: "merge", node: { "@type": "Widget", id: "w-1", accessLevel: Access.opened } }] });
		const [written] = UnitsWrittenSchema.parse(JSON.parse(JSON.stringify(result)).value);
		expect(written, "a written unit states its level, and the version a read after it returns").toEqual({
			id: "w-1",
			accessLevel: Access.opened,
			version: await store.versionOf({ label: "Widget", id: "w-1" }),
		});
		expect(UnitsWrittenSchema.safeParse([{ id: "w-1", version: "1" }]).success, "an outcome without its level").toBe(false);
		expect(UnitsWrittenSchema.safeParse([{ id: "w-1", accessLevel: Access.opened }]).success, "an outcome without its version").toBe(false);
	});

	it("refuses a write whose node doesn't state its level, naming the node's level field, with its edit as the remedy, and writes nothing", async () => {
		const store = new QuadStore(newStoreChain());
		const unleveled = { "@type": "Widget", id: "w-2" };
		const refusalAt = (field: string) => ({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue: "invalid_union" }, remedy: { do: REMEDY.edit, field } });
		const LEVEL = LinkRelations.ACCESS_LEVEL.rel;
		const units = [
			{ verb: "merge", node: { "@type": "Widget", id: "w-1", accessLevel: Access.opened } },
			{ verb: "merge", node: unleveled },
		];
		expect(await rejectionOf(() => callStore(store, "store.writeMany", { units })), "a unit of a batch").toEqual(refusalAt(`units.1.node.${LEVEL}`));
		expect(await rejectionOf(() => callStore(store, "store.merge", { node: unleveled })), "a merge").toEqual(refusalAt(`node.${LEVEL}`));
		expect(await store.query({ subject: "w-1" }), "a refused batch writes none of its units").toEqual([]);
	});

	it("writes a unit's edge, which a read returns with its target's type", async () => {
		const store = new QuadStore(newStoreChain());
		await callStore(store, "store.merge", { node: { "@type": "Widget", "@id": "w-1", isPartOf: referenceTo("Widget", "w-2"), accessLevel: Access.private } });
		const quads = await store.query({ subject: "w-1", predicate: "isPartOf" });
		expect(quads).toHaveLength(1);
		expect(itemAt(quads, 0).objectType).toBe("Widget");
	});

	it("checks a write against the writes of the caller's step, returns each record it wrote, and returns the refusal of a write outside them", async () => {
		const store = storeDeclaring({ Widget: {} }, TEST_LEVELS);
		const writes = { step: "Widgets-make", products: [], changes: [{ persistedAs: "Widget", key: "name" }], unitsGiven: false };
		expect((await callStore(store, "store.merge", { node: { "@type": "Widget", id: "w-1", name: "One", accessLevel: Access.private }, writes })).result).toEqual({
			value: "w-1",
			written: [{ label: "Widget", id: "w-1" }],
			refused: [],
		});
		const refused = await callStore(store, "store.merge", { node: { "@type": "Widget", id: "w-1", colour: "red", accessLevel: Access.private }, writes });
		expect(refused.result).toEqual({ refusal: { outsideContract: { step: "Widgets-make", outside: ["Widget.colour"] } }, written: [], refused: ["Widget.colour"] });
		expect(await store.get("w-1", "colour", "Widget")).toBeUndefined();
	});

	it("refuses a graph query and a density query that don't state accessLevel, naming the field, with its edit as the remedy", async () => {
		const store = storeDeclaring({ Widget: {} });
		const field = `query.${LinkRelations.ACCESS_LEVEL.rel}`;
		const unstated = { refused: { cause: REFUSAL_CAUSE.invalid, field, issue: "invalid_value" }, remedy: { do: REMEDY.edit, field } };
		expect(await rejectionOf(() => callStore(store, "store.readRecords", { query: { label: "Widget", bound: pageBound(1) } }))).toEqual(unstated);
		const span = { label: "Widget", span: { timeField: "generatedAtTime", from: "2026-01-01", to: "2026-02-01", buckets: 1 }, groupBy: "status" };
		expect(await rejectionOf(() => callStore(store, "store.density", { query: span }))).toEqual(unstated);
	});

	it("serves clustered reads with scope passed through", async () => {
		const store = new QuadStore(newStoreChain());
		await store.merge({ "@type": "Widget", "@id": "w-1", name: "One", accessLevel: Access.private });
		const r = (await callStore(store, "store.getClusteredQuads", { perTypeLimit: 10, accessLevel: "private", records: "whole", scope: "own" })).result as {
			clusters: Array<{ type: string }>;
		};
		expect(r.clusters.map((c) => c.type)).toEqual(["Widget"]);
	});
});
