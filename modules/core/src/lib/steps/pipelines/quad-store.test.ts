import * as z from "zod";
import { QuadStore, newStoreChain } from "./quad-store.js";
import { OPEN_TEST_LEVELS, storeDeclaring, TEST_LEVELS, testCurrentStep } from "../../test/declared-types.js";
import { bucketOf } from "../derivations/quad-sample.js";
import { GraphQuerySchema, PAGE_ROWS, pageBound } from "../domains/quad-types.js";
import { readUpTo, recordOf } from "../../records/pipelines/record-reads.js";
import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import { runAuthorizedWith, runReadingAt } from "../../domains/capability-context.js";
import { readAction, readCeilingOf, undeclaredLevelRefusal, writeAction } from "../../domains/actions.js";
import { Access, GeneratedAtTimeTextSchema, LinkRelations, SEQ_PATH_LABEL, type AccessLevel, AccessQuery } from "../../domains/resources.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal-terms.js";
import { itemAt } from "../../domains/item-at.js";
import { COUNT_CEILING, MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { notUniqueRefusal, NotUnique, referenceTo, WRITE_VERB } from "../../records/domains/unit.js";
import { edgeDeclarationsOf } from "../../records/derivations/edge-declarations.js";
import { referenceNotTypedRefusal, undeclaredEdgeRefusal } from "../../records/derivations/unit-parts.js";
import { unfitRecordRefusal, MISSING_VALUE } from "../../domains/json-text.js";
import { typedReadSchemaRefusal } from "../domains/quad-types.js";
import { federatedSiteRefusal, termSpansStoresRefusal } from "./quad-store.js";
import { recordIri } from "../../records/derivations/record-iri.js";

/** The edge from a record to the step that wrote it, which no type here declares. */
const WRITTEN_BY = LinkRelations.WAS_GENERATED_BY.rel;

describe("QuadStore Contexts", () => {
	let store: QuadStore;

	beforeEach(() => {
		store = new QuadStore(newStoreChain());
	});

	it("should store and retrieve quads with default namedGraph", async () => {
		await store.merge({ "@type": "default", "@id": "s", p: "o", accessLevel: Access.confidential });
		const results = await store.query({ subject: "s", predicate: "p" });
		expect(results).toHaveLength(1);
		expect(itemAt(results, 0).namedGraph).toBe("default");
	});

	it("should store and retrieve quads with arbitrary namedGraph", async () => {
		await store.merge({ "@type": "trust-registry", "@id": "s", p: "o", accessLevel: Access.confidential });
		const results = await store.query({ namedGraph: "trust-registry", predicate: "p" });
		expect(results).toHaveLength(1);
		expect(itemAt(results, 0).namedGraph).toBe("trust-registry");
	});

	it("should isolate namedGraphs", async () => {
		await store.merge({ "@type": "A", "@id": "s", p: "o1", accessLevel: Access.confidential });
		await store.merge({ "@type": "B", "@id": "s", p: "o2", accessLevel: Access.confidential });
		const resultsA = await store.query({ namedGraph: "A", predicate: "p" });
		expect(resultsA).toHaveLength(1);
		expect(itemAt(resultsA, 0).object).toBe("o1");
		const resultsB = await store.query({ namedGraph: "B", predicate: "p" });
		expect(resultsB).toHaveLength(1);
		expect(itemAt(resultsB, 0).object).toBe("o2");
	});

	it("should query across namedGraphs if namedGraph not specified", async () => {
		await store.merge({ "@type": "A", "@id": "s", p: "o1", accessLevel: Access.confidential });
		await store.merge({ "@type": "B", "@id": "s", p: "o2", accessLevel: Access.confidential });
		const results = await store.query({ subject: "s", predicate: "p" });
		expect(results).toHaveLength(2);
	});

	it("should clear specific namedGraph", async () => {
		await store.merge({ "@type": "A", "@id": "s", p: "o1", accessLevel: Access.confidential });
		await store.merge({ "@type": "B", "@id": "s", p: "o2", accessLevel: Access.confidential });
		await store.clear("A");
		expect(await store.query({ namedGraph: "A", predicate: "p" })).toHaveLength(0);
		expect(await store.query({ namedGraph: "B", predicate: "p" })).toHaveLength(1);
	});

	it("should set and get values", async () => {
		await store.merge({ "@type": "variables", "@id": "x", string: "hello", accessLevel: Access.confidential });
		expect(await store.get("x", "string")).toBe("hello");
	});

	it("should upsert on set", async () => {
		await store.merge({ "@type": "variables", "@id": "x", string: "first", accessLevel: Access.confidential });
		await store.merge({ "@type": "variables", "@id": "x", string: "second", accessLevel: Access.confidential });
		expect(await store.get("x", "string")).toBe("second");
		expect(await store.query({ subject: "x", predicate: "string", namedGraph: "variables" })).toHaveLength(1);
	});
});

describe("backing routing is shared along the store chain, and a registration never outlives its owner", () => {
	/** The minimal backing a routing test needs: `query` and `all` return one quad. */
	const fakeBacking = () => {
		const quad = { accessLevel: Access.confidential, subject: "e1", predicate: "subject", object: "hello", namedGraph: "Letter", timestamp: 1 };
		return { backing: { query: async () => [quad], all: async () => [quad] } as unknown as import("../ports.js").IQuadStore, quad };
	};

	it("a store carried from another sees its registrations without copying, and new registrations flow both ways", async () => {
		const { backing } = fakeBacking();
		const first = new QuadStore(newStoreChain());
		await first.registerStore(backing, ["Letter"]);
		const second = new QuadStore(first.storeChain());
		first.carryNonVariableQuadsTo(second);
		expect(await second.query({ namedGraph: "Letter" })).toHaveLength(1);
		// A registration made on the LATER store is visible to the earlier one: one table, not copies.
		const { backing: other } = fakeBacking();
		await second.registerStore(other, ["Person"]);
		expect(await first.query({ namedGraph: "Person" })).toHaveLength(1);
	});

	it("a term's types read in the store that routes them, a type that holds no record aside, and a type this store's own layer holds refused", async () => {
		const page = { vertices: [], edges: [] };
		const backing = { merge: async () => undefined, readRecords: async () => page } as unknown as import("../ports.js").IQuadStore;
		const store = new QuadStore(newStoreChain());
		await store.registerStore(backing, ["Letter"]);
		const term = (types: string[]) => store.readRecords(GraphQuerySchema.parse({ textQuery: "hello", types, accessLevel: Access.confidential, bound: pageBound(PAGE_ROWS) }));
		expect(await term(["Letter", "Unwritten"]), "a type before its first write holds no record").toBe(page);
		await store.merge({ "@type": "Draft", "@id": "d1", subject: "hello", accessLevel: Access.confidential });
		await expect(term(["Letter", "Draft"])).rejects.toThrow(termSpansStoresRefusal(["Letter", "Draft"], 2));
	});

	it("an id prefix's types read in each store that holds them, as one page in the read's order with the count of every store's records", async () => {
		const letter = (id: string) => ({ "@id": recordIri("Letter", id), "@type": "Letter", id });
		const asked: unknown[] = [];
		const readRecords = async (query: { types?: string[] }) => (asked.push(query.types), { vertices: [letter("ab"), letter("abcd")], total: 2, saturated: false, order: [] });
		const store = storeDeclaring({ Letter: { filters: [] }, Note: { filters: [] } });
		await store.registerStore({ merge: async () => undefined, readRecords } as unknown as import("../ports.js").IQuadStore, ["Letter"]);
		for (const id of ["abc", "a", "b"]) await store.merge({ "@type": "Note", id, accessLevel: Access.confidential });
		const page = await store.readRecords(GraphQuerySchema.parse({ idPrefix: "a", types: ["Letter", "Note"], accessLevel: AccessQuery.all, bound: pageBound(3) }));
		expect(page.vertices.map(({ id }) => id)).toEqual(["a", "ab", "abc"]);
		expect({ total: page.total, asked }).toEqual({ total: 4, asked: [["Letter"]] });
	});

	it("a type's records are counted by the store that routes them, as its own count states them, and this store counts those of its own layer", async () => {
		const buckets = [{ sent: 12_000 }];
		const asked: unknown[] = [];
		const store = storeDeclaring({ Letter: { filters: ["status"] }, Note: { filters: ["status"] } });
		const backing = { merge: async () => undefined, density: async (query: unknown) => (asked.push(query), { buckets }) } as unknown as import("../ports.js").IQuadStore;
		await store.registerStore(backing, ["Letter"]);
		await store.merge({ "@type": "Note", id: "n1", status: "sent", accessLevel: Access.confidential });
		const letters = { label: "Letter", groupBy: "status", accessLevel: AccessQuery.all };
		expect(await store.density(letters)).toEqual({ buckets });
		expect(await store.density({ ...letters, label: "Note" })).toEqual({ buckets: [{ sent: 1 }] });
		expect(asked).toEqual([letters]);
	});

	it("a backing that refuses a record isn't registered, and the records stay where they were", async () => {
		const store = new QuadStore(newStoreChain());
		await store.merge({ "@type": "Letter", "@id": "e1", subject: "hello", accessLevel: Access.confidential });
		const refusal = new Error("the backing's pages are unreadable");
		const refusing = { merge: async () => Promise.reject(refusal) } as unknown as import("../ports.js").IQuadStore;
		await expect(store.registerStore(refusing, ["Letter"])).rejects.toBe(refusal);
		expect(await store.get("e1", "subject", "Letter"), "the record is read where it was written").toBe("hello");
	});

	it("moves each record it holds to a store registered for its type as the record was stated, after the records its edges reach", async () => {
		const [CITES, HOLDS] = ["cites", "holds"];
		const types = { Letter: { edges: edgeDeclarationsOf({ [CITES]: { range: "Letter", reference: true }, [HOLDS]: { range: "Sheet" } }) }, Sheet: { edges: {} } };
		const store = storeDeclaring(types, OPEN_TEST_LEVELS);
		const backing = storeDeclaring(types);
		const record = { "@type": "Letter", id: "e1", subject: "hello", accessLevel: Access.confidential };
		await store.merge({ "@type": "Sheet", id: "s1", accessLevel: Access.confidential });
		await store.merge({ ...record, [CITES]: [referenceTo("Letter", "e2"), referenceTo("Letter", "e3")], [HOLDS]: referenceTo("Sheet", "s1") });
		const stated = async (held: QuadStore) => {
			const read = await recordOf(held, "Letter", "e1", AccessQuery.all);
			return [CITES, HOLDS, WRITTEN_BY].map((edge) => read?.[edge]);
		};
		const before = await stated(store);
		expect(before).toEqual([[referenceTo("Letter", "e2"), referenceTo("Letter", "e3")], [referenceTo("Sheet", "s1")], [referenceTo(SEQ_PATH_LABEL, testCurrentStep())]]);
		await store.registerStore(backing, ["Letter", "Sheet"]);
		expect(await stated(backing)).toEqual(before);
	});

	it("unregisterStore removes the backing from every store in the chain at once", async () => {
		const { backing } = fakeBacking();
		const first = new QuadStore(newStoreChain());
		await first.registerStore(backing, ["Letter", "Body"]);
		const second = new QuadStore(first.storeChain());
		const third = new QuadStore(second.storeChain());
		second.unregisterStore(backing);
		expect(await first.all()).toHaveLength(0);
		expect(await second.query({ namedGraph: "Letter" })).toHaveLength(0);
		expect(await third.query({ namedGraph: "Body" })).toHaveLength(0);
	});
});

describe("a clustered read of the records a caller names", () => {
	it("samples the named records of a type in this store's own layer, and counts the type's every record", async () => {
		const store = storeDeclaring({ Step: {} });
		await Promise.all(["s0", "s1", "s2"].map((id) => store.merge({ "@type": "Step", id, name: id, accessLevel: Access.confidential })));
		const { quads, clusters } = await store.getClusteredQuads({
			perTypeLimit: 10,
			accessLevel: Access.confidential,
			records: "whole",
			only: { Step: { expression: "Step", ids: ["s1"] } },
		});
		expect(new Set(quads.map((q) => q.subject))).toEqual(new Set(["s1"]));
		expect(clusters.find((c) => c.type === "Step")).toMatchObject({ sampledSubjects: ["s1"], totalCount: 3, omittedCount: 2 });
	});
});

describe("federated clustered reads (reads-first federation)", () => {
	const peer = (site: string, type: string, subject: string) => ({
		site,
		getClusteredQuads: () =>
			Promise.resolve({
				quads: [{ accessLevel: Access.confidential, subject, predicate: "name", object: subject, namedGraph: type, timestamp: 1 }],
				clusters: [{ type, totalCount: 1, sampledCount: 1, omittedCount: 0, sampledSubjects: [subject], displayLabels: { [subject]: subject }, sites: { [subject]: site } }],
				site,
			}),
	});

	it("merges a peer's very large quad result without overflowing the stack", async () => {
		const store = new QuadStore(newStoreChain());
		const quad = (i: number) => ({ accessLevel: Access.confidential, subject: `r${i}`, predicate: "name", object: `r${i}`, namedGraph: "Document", timestamp: 1 });
		const large = {
			site: "did:site:big",
			getClusteredQuads: () => Promise.resolve({ quads: Array.from({ length: 300_000 }, (_, i) => quad(i)), clusters: [], site: "did:site:big" }),
		};
		store.federate(large);
		const { quads } = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "whole" });
		expect(quads).toHaveLength(300_000);
	});

	it("writes a relation its type declares as an edge, of its one range or of the type its reference states, so the graph draws it", async () => {
		const store = storeDeclaring({ Step: { relations: { isPartOf: ["Step"], seenBy: ["Step", "Other"] } } });
		await Promise.all([
			store.merge({ "@type": "Step", id: "s0", accessLevel: Access.confidential }),
			store.merge({ "@type": "Other", id: "o0", accessLevel: Access.confidential }),
		]);
		await store.merge({ "@type": "Step", id: "s1", isPartOf: referenceTo("Step", "s0"), seenBy: referenceTo("Other", "o0"), name: "one", accessLevel: Access.confidential });
		const { quads } = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "whole" });
		expect(Object.fromEntries(quads.map((q) => [q.predicate, q.objectType]))).toMatchObject({ isPartOf: "Step", seenBy: "Other", name: undefined });
		await expect(store.merge({ "@type": "Step", id: "s2", seenBy: referenceTo("Elsewhere", "o0"), accessLevel: Access.confidential })).rejects.toThrow(
			referenceNotTypedRefusal("Step", "seenBy", ["Step", "Other"], "Elsewhere:o0"),
		);
	});

	it("merges a peer's clusters into getClusteredQuads with per-subject site stamps intact; local subjects stay unstamped", async () => {
		const store = new QuadStore(newStoreChain());
		await store.merge({ "@type": "Document", "@id": "local-1", name: "local-1", accessLevel: Access.confidential });
		store.federate(peer("did:site:remote.1", "Document", "remote-1"));
		const result = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "whole" });
		const document = result.clusters.find((c) => c.type === "Document");
		expect([...(document?.sampledSubjects ?? [])].sort()).toEqual(["local-1", "remote-1"]);
		expect(document?.sites).toEqual({ "remote-1": "did:site:remote.1" });
	});

	it("touches only getClusteredQuads: a federated peer never appears in raw queries or all()", async () => {
		const store = new QuadStore(newStoreChain());
		store.federate(peer("did:site:remote.1", "Document", "remote-1"));
		expect(await store.query({ namedGraph: "Document" })).toHaveLength(0);
		expect(await store.all()).toHaveLength(0);
	});

	it('serves scope "own" without reading peers: the scope a federated read states, so a federation cycle cannot recurse', async () => {
		const store = new QuadStore(newStoreChain());
		await store.merge({ "@type": "Document", "@id": "local-1", name: "local-1", accessLevel: Access.confidential });
		store.federate(peer("did:site:remote.1", "Document", "remote-1"));
		const own = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "whole", scope: "own" });
		expect(own.clusters.find((c) => c.type === "Document")?.sampledSubjects).toEqual(["local-1"]);
	});

	it("refuses a second source for the same site, site principals must be unique in a federation", () => {
		const store = new QuadStore(newStoreChain());
		store.federate(peer("did:site:remote.1", "Document", "a"));
		expect(() => store.federate(peer("did:site:remote.1", "Document", "b"))).toThrow(federatedSiteRefusal("did:site:remote.1"));
	});

	it("carries federation along the store chain by reference, and unfederate removes it everywhere", async () => {
		const store = new QuadStore(newStoreChain());
		const source = peer("did:site:remote.1", "Document", "remote-1");
		store.federate(source);
		const next = new QuadStore(store.storeChain());
		const seen = await next.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "whole" });
		expect(seen.clusters.find((c) => c.type === "Document")?.sampledSubjects).toEqual(["remote-1"]);
		store.unfederate(source);
		const after = await next.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "whole" });
		expect(after.clusters.find((c) => c.type === "Document")).toBeUndefined();
	});
});

describe("the page a store of quads returns for a graph query", () => {
	// The site's own query and a page reading its own copy of the graph both read this page, so the two never drift.
	const declared = { Letter: { filters: ["folder"] }, Note: { filters: ["generatedAtTime"] } };
	const store = storeDeclaring(declared);
	beforeAll(async () => {
		await store.merge({ "@type": "Letter", id: "a", folder: "INBOX", accessLevel: Access.confidential });
		await store.merge({ "@type": "Letter", id: "b", folder: "Sent", accessLevel: Access.confidential });
	});

	it("lists a type's records, narrowed by equality and windowed", async () => {
		expect((await store.readRecords(GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: "Letter", bound: pageBound(PAGE_ROWS) }))).total).toBe(2);
		const [inbox, sent] = [
			{ "@id": recordIri("Letter", "a"), "@type": "Letter", id: "a", folder: "INBOX", accessLevel: Access.confidential },
			{ "@id": recordIri("Letter", "b"), "@type": "Letter", id: "b", folder: "Sent", accessLevel: Access.confidential },
		];
		expect(
			(
				await store.readRecords(
					GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: "Letter", filters: [{ predicate: "folder", operator: "eq", value: "Sent" }], bound: pageBound(PAGE_ROWS) }),
				)
			).vertices,
		).toEqual([sent]);
		expect(
			(await store.readRecords(GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: "Letter", bound: pageBound(1), offset: 1 }))).vertices,
			"each row carries its type, and records without a time order by id",
		).toEqual([inbox]);
	});

	it("reads a range of time, which paging through a long run by time reads", async () => {
		const at = (t: string) =>
			GraphQuerySchema.parse({
				accessLevel: AccessQuery.all,
				label: "Note",
				filters: [{ predicate: "generatedAtTime", operator: "gt", value: t }],
				sortBy: "generatedAtTime",
				sortOrder: "asc",
				bound: pageBound(PAGE_ROWS),
			});
		const times = storeDeclaring(declared);
		await times.merge({ "@type": "Note", id: "a", generatedAtTime: "2026-01-01T00:00:00.000Z", accessLevel: Access.confidential });
		await times.merge({ "@type": "Note", id: "b", generatedAtTime: "2026-06-01T00:00:00.000Z", accessLevel: Access.confidential });
		await times.merge({ "@type": "Note", id: "c", generatedAtTime: "2026-12-01T00:00:00.000Z", accessLevel: Access.confidential });
		expect((await times.readRecords(at("2026-05-01T00:00:00.000Z"))).vertices.map((v) => v.id)).toEqual(["b", "c"]);
		const between = GraphQuerySchema.parse({
			accessLevel: AccessQuery.all,
			label: "Note",
			filters: [{ predicate: "generatedAtTime", operator: "between", value: "2026-02-01T00:00:00.000Z", value2: "2026-07-01T00:00:00.000Z" }],
			bound: pageBound(PAGE_ROWS),
		});
		expect((await times.readRecords(between)).vertices.map((v) => v.id)).toEqual(["b"]);
	});

	it("windows what the conditions matched, not what the store returned before they were applied", async () => {
		const times = storeDeclaring(declared);
		for (const [id, month] of [
			["a", "01"],
			["b", "06"],
			["c", "12"],
		])
			await times.merge({ "@type": "Note", id, generatedAtTime: `2026-${month}-01T00:00:00.000Z`, accessLevel: Access.confidential });
		const after = {
			label: "Note",
			accessLevel: AccessQuery.all,
			filters: [{ predicate: "generatedAtTime", operator: "gt", value: "2026-05-01T00:00:00.000Z" }],
			sortOrder: "asc",
			bound: pageBound(1),
		};
		const page = await times.readRecords(GraphQuerySchema.parse(after));
		expect(
			page.vertices.map((v) => v.id),
			"the first of what matched",
		).toEqual(["b"]);
		expect(page.total, "and how many matched, which is what a reader is told there are").toBe(2);
	});

	it("orders what matched before windowing it, so a page of the newest is the newest of what matched", async () => {
		const times = storeDeclaring(declared);
		for (const [id, month] of [
			["b", "06"],
			["c", "12"],
			["a", "01"],
		])
			await times.merge({ "@type": "Note", id, generatedAtTime: `2026-${month}-01T00:00:00.000Z`, accessLevel: Access.confidential });
		const newest = GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: "Note", sortBy: "generatedAtTime", sortOrder: "desc", bound: pageBound(2) });
		expect((await times.readRecords(newest)).vertices.map((v) => v.id)).toEqual(["c", "b"]);
		const oldest = GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: "Note", sortBy: "generatedAtTime", sortOrder: "asc", bound: pageBound(2) });
		expect((await times.readRecords(oldest)).vertices.map((v) => v.id)).toEqual(["a", "b"]);
	});
});

describe("which division of a span an instant falls in", () => {
	it("divides by the span, so a span that does not divide evenly still returns the buckets the read states", () => {
		// 10 units over 3 buckets: a bucket width isn't a whole number, and every instant still lands in one of the three.
		expect([0, 1, 3, 4, 6, 7, 9].map((at) => bucketOf(at, 0, 10, 3))).toEqual([0, 0, 0, 1, 1, 2, 2]);
	});

	it("puts the end of the span in the last bucket, since a bucket after it doesn't exist to hold it", () => {
		expect(bucketOf(10, 0, 10, 3)).toBe(2);
	});

	it("returns an instant outside the span isn't in a bucket", () => {
		expect(bucketOf(-1, 0, 10, 3)).toBe(-1);
		expect(bucketOf(11, 0, 10, 3)).toBe(-1);
	});

	it("puts everything in the first bucket when the span is one instant", () => {
		expect(bucketOf(5, 5, 5, 4)).toBe(0);
	});
});

describe("the level each quad a run holds is written and read at", () => {
	const [NOTICE, FACTS] = ["Notice", "facts"];
	const DECLARED: Record<string, AccessLevel[]> = { [NOTICE]: [Access.unrestricted], [FACTS]: [Access.confidential] };
	const levels = { ...TEST_LEVELS, declared: (type: string) => (DECLARED[type] === undefined ? undefined : { type, levels: DECLARED[type] }) };
	const [reader, publicReader] = [[readAction(Access.confidential)], [readAction(Access.unrestricted)]];
	const as = <T>(held: string[], within: () => Promise<T>): Promise<T> => runAuthorizedWith(held, () => runReadingAt(readCeilingOf(held), within));
	let store: QuadStore;

	beforeEach(() => {
		store = storeDeclaring({ [NOTICE]: {} }, levels);
	});

	it("refuses a write that doesn't state a level with the cause and the remedy that name the level", async () => {
		// @ts-expect-error a write states the level its record is written at
		await expect(store.merge({ "@type": "undeclared", "@id": "note-1", says: "kept" })).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: LinkRelations.ACCESS_LEVEL.rel },
			remedy: { do: REMEDY.edit, field: LinkRelations.ACCESS_LEVEL.rel },
		});
	});

	it("doesn't return actuality's own facts to an unrestricted reader", async () => {
		await store.merge({ accessLevel: Access.confidential, "@type": FACTS, "@id": "fact-1", says: "kept" });
		expect(await as(publicReader, () => store.query({ namedGraph: FACTS }))).toEqual([]);
		expect((await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.unrestricted, records: "whole" })).quads, "nor to a read at unrestricted").toEqual([]);
		expect(await as(reader, () => store.get("fact-1", "says", FACTS)), "and to a confidential reader").toBe("kept");
	});

	it("refuses a confidential reader a record it states at unrestricted, and writes actuality's at the unrestricted level it states", async () => {
		await expect(as(reader, () => store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-1", text: "read privately" }))).rejects.toThrow(
			writeAction(Access.unrestricted),
		);
		await store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-2", text: "actuality's" });
		const read = await as(publicReader, () => readUpTo(store, { accessLevel: AccessQuery.all, label: NOTICE }, MAX_PAGE_ROWS));
		expect(read.map(({ id, accessLevel }) => [id, accessLevel])).toEqual([["notice-2", Access.unrestricted]]);
	});

	it("refuses a level above the writer's capability alike through a one-unit write and a batch, which leaves the record unwritten", async () => {
		const node = { "@type": NOTICE, id: "notice-1", text: "read privately", accessLevel: Access.unrestricted };
		await expect(
			as(reader, () => store.merge(node)),
			"a merge",
		).rejects.toThrow(writeAction(Access.unrestricted));
		const [batched] = await as(reader, () => store.writeMany([{ verb: WRITE_VERB.merge, node }]));
		expect(batched, "a unit of a batch").toMatchObject({ refused: expect.stringContaining(writeAction(Access.unrestricted)) });
		expect(await store.query({ subject: "notice-1", namedGraph: NOTICE }), "and neither writes the record").toEqual([]);
	});

	it("refuses a record, a field and an edge at a level the record's type doesn't declare", async () => {
		await expect(store.merge({ "@type": NOTICE, id: "notice-1", text: "kept", accessLevel: Access.confidential })).rejects.toThrow(
			undeclaredLevelRefusal(NOTICE, Access.confidential, [Access.unrestricted]),
		);
		await store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-2", text: "published" });
		await expect(store.merge({ "@type": NOTICE, "@id": "notice-2", accessLevel: Access.confidential })).rejects.toThrow(
			undeclaredLevelRefusal(NOTICE, Access.confidential, [Access.unrestricted]),
		);
		expect(await store.query({ subject: "notice-1", namedGraph: NOTICE }), "and the refused record isn't held").toEqual([]);
	});

	it("refuses a confidential reader a write into an unrestricted record, and a removal from one", async () => {
		await store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-1", text: "published" });
		await expect(as(reader, () => store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, "@id": "notice-1", text: "read privately" }))).rejects.toThrow(
			writeAction(Access.unrestricted),
		);
		await expect(as(reader, () => store.remove({ label: NOTICE, id: "notice-1" }))).rejects.toThrow(writeAction(Access.unrestricted));
		expect(await store.get("notice-1", "text", NOTICE), "and the record is as it was published").toBe("published");
	});

	it("refuses a confidential reader a change of an unrestricted record's level to confidential, and keeps the record at unrestricted", async () => {
		const levelled = storeDeclaring({ [NOTICE]: {} }, { ...levels, declared: (type: string) => ({ type, levels: [Access.confidential, Access.unrestricted] }) });
		await levelled.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-1", text: "published" });
		await expect(as(reader, () => levelled.merge({ accessLevel: Access.confidential, "@type": NOTICE, "@id": "notice-1", text: "read privately" }))).rejects.toThrow(
			writeAction(Access.unrestricted),
		);
		expect(new Set((await levelled.query({ subject: "notice-1", namedGraph: NOTICE })).map(({ accessLevel }) => accessLevel)), "the level of each of its quads").toEqual(
			new Set([Access.unrestricted]),
		);
		expect(await levelled.get("notice-1", "text", NOTICE)).toBe("published");
	});
});

describe("the provenance a store states for each record a unit writes", () => {
	const [NOTICE, MESSAGE] = ["Notice", "Message"];
	const STEP = "actuality-1:0.1";
	const levels = { ...TEST_LEVELS, declared: (type: string) => ({ type, levels: [Access.unrestricted] }), currentStep: () => STEP };
	const generatedBy = (store: QuadStore, label: string, id: string) => store.query({ subject: id, predicate: LinkRelations.WAS_GENERATED_BY.rel, namedGraph: label });

	it("holds the link of a new record at the level the record states, where its type doesn't declare one", async () => {
		const store = storeDeclaring({ [NOTICE]: {} }, { ...levels, declared: () => undefined });
		await store.merge({ "@type": NOTICE, id: "notice-1", text: "stated", accessLevel: Access.confidential });
		expect((await generatedBy(store, NOTICE, "notice-1")).map(({ accessLevel }) => accessLevel)).toEqual([Access.confidential]);
	});

	it("holds the time a record states as its generatedAtTime, and doesn't state a time the writer doesn't state", async () => {
		const store = storeDeclaring({ [NOTICE]: {}, [MESSAGE]: { time: "receivedAt" } }, levels);
		await store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-1", text: "unstated" });
		await store.merge({ accessLevel: Access.unrestricted, "@type": NOTICE, id: "notice-2", text: "stated", generatedAtTime: "2026-01-01T00:00:00.000Z" });
		await store.merge({ accessLevel: Access.unrestricted, "@type": MESSAGE, id: "message-1", receivedAt: "2026-02-01T00:00:00.000Z" });
		expect(await store.get("notice-1", LinkRelations.GENERATED_AT_TIME.rel, NOTICE), "a time the writer doesn't state").toBeUndefined();
		expect(await store.get("notice-2", LinkRelations.GENERATED_AT_TIME.rel, NOTICE), "the time the record states").toBe("2026-01-01T00:00:00.000Z");
		expect(await store.get("message-1", LinkRelations.GENERATED_AT_TIME.rel, MESSAGE), "a record placed in time by its domain time field").toBeUndefined();
	});
});

describe("the time a record states it was generated", () => {
	const SCHEMA = z.object({ id: z.string(), title: z.string(), generatedAtTime: GeneratedAtTimeTextSchema, accessLevel: z.string().optional() });
	const DATED = { Dated: { schema: SCHEMA } };
	const UNDATED = `generatedAtTime is ${MISSING_VALUE}`;
	it("refuses a write of a type whose schema holds generatedAtTime where the record doesn't state it", async () => {
		const store = storeDeclaring(DATED, OPEN_TEST_LEVELS);
		await expect(store.merge({ accessLevel: Access.confidential, "@type": "Dated", id: "d1", title: "undated" })).rejects.toThrow(
			`${unfitRecordRefusal("Dated", true)}: ${UNDATED}`,
		);
		await store.merge({ accessLevel: Access.confidential, "@type": "Dated", id: "d2", title: "dated", generatedAtTime: "2026-07-01T00:00:00.000Z" });
		expect(await store.get("d2", LinkRelations.GENERATED_AT_TIME.rel, "Dated")).toBe("2026-07-01T00:00:00.000Z");
	});
	it("refuses a stored record without it on read", async () => {
		const undeclared = new QuadStore(newStoreChain());
		await undeclared.merge({ "@type": "Dated", id: "d1", title: "undated", accessLevel: Access.confidential });
		const store = storeDeclaring(DATED, OPEN_TEST_LEVELS);
		undeclared.carryNonVariableQuadsTo(store);
		await expect(readUpTo(store, { accessLevel: AccessQuery.all, label: "Dated" }, MAX_PAGE_ROWS)).rejects.toThrow(`${unfitRecordRefusal("Dated", false)}: ${UNDATED}`);
	});
});

describe("the distinct values of a property", () => {
	const GRAPH = "Note";
	const FIELD = "folder";
	it("counts the values to the ceiling, and states where the count stopped", async () => {
		const store = new QuadStore(newStoreChain());
		for (let n = 0; n <= COUNT_CEILING; n++)
			await store.merge({ "@type": GRAPH, "@id": `note-${n}`, [FIELD]: `folder-${String(n).padStart(4, "0")}`, accessLevel: Access.confidential });
		const held = await store.distinctPropertyValues(GRAPH, FIELD);
		expect(held).toMatchObject({ total: COUNT_CEILING, saturated: true });
		expect(held.values).toHaveLength(COUNT_CEILING);
		for (const subject of ["note-0", "note-1"]) await store.remove({ label: GRAPH, id: subject });
		expect(await store.distinctPropertyValues(GRAPH, FIELD), "a count below the ceiling states every value").toMatchObject({ total: COUNT_CEILING - 1, saturated: false });
	});
});

describe("the edges a store of quads writes", () => {
	it("writes an edge its type declares, and refuses one its type doesn't declare and the vocabulary doesn't hold", async () => {
		const store = storeDeclaring({ Step: { relations: { isPartOf: ["Step"] } } });
		await store.merge({ "@type": "Step", "@id": "b", name: "b", accessLevel: Access.confidential });
		await store.merge({ "@type": "Step", "@id": "a", isPartOf: referenceTo("Step", "b"), accessLevel: Access.confidential });
		expect((await store.query({ subject: "a", predicate: "isPartOf" })).map(({ object }) => object)).toEqual(["b"]);
		await expect(store.merge({ "@type": "Step", "@id": "a", wroteBy: referenceTo("Step", "b"), accessLevel: Access.confidential })).rejects.toThrow(
			undeclaredEdgeRefusal("Step", "wroteBy"),
		);
	});
});

describe("a typed read of one record", () => {
	const NoteSchema = z.object({ id: z.string(), text: z.string(), generatedAtTime: z.string() });
	const NOTE = { label: "Note", schema: NoteSchema };
	const store = (): QuadStore => storeDeclaring({ [NOTE.label]: { schema: NoteSchema } });

	it("returns the record as its type's schema parses it, and undefined where the store doesn't hold it", async () => {
		const notes = store();
		await notes.merge({ "@type": NOTE.label, id: "n1", text: "a note", generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
		const read: z.output<typeof NoteSchema> | undefined = await notes.readRecord(NOTE, "n1", AccessQuery.all);
		expect(read).toEqual({ id: "n1", text: "a note", generatedAtTime: "2026-07-01T00:00:00.000Z" });
		expect(await notes.readRecord(NOTE, "n2", AccessQuery.all)).toBeUndefined();
	});

	it("refuses a schema other than the one the type's declaration registers", async () => {
		await expect(store().readRecord({ label: NOTE.label, schema: NoteSchema.extend({}) }, "n1", AccessQuery.all)).rejects.toThrow(typedReadSchemaRefusal("Note"));
	});
});

describe("the sets of properties a type declares unique", () => {
	const PLACED = "Placed";
	const placed = (id: string, list: string | undefined, place: number) => ({
		"@type": PLACED,
		id,
		...(list === undefined ? {} : { list }),
		place,
		accessLevel: Access.confidential,
	});
	const store = (): QuadStore => storeDeclaring({ [PLACED]: { unique: [["list", "place"]] } });

	it("refuses a record that holds another record's values of the set, names the fields and values, and doesn't write it", async () => {
		const held = store();
		await held.merge(placed("a", "/lists/1", 5));
		await expect(held.merge(placed("b", "/lists/1", 5))).rejects.toThrow(NotUnique);
		await expect(held.merge(placed("b", "/lists/1", 5))).rejects.toThrow(notUniqueRefusal({ label: PLACED, id: "b" }, { list: "/lists/1", place: 5 }));
		expect(await held.query({ subject: "b", namedGraph: PLACED })).toEqual([]);
	});

	it("writes a record whose values of the set differ in one field, that doesn't state every field, or that is the holder itself", async () => {
		const held = store();
		await held.merge(placed("a", "/lists/1", 5));
		await held.merge(placed("b", "/lists/2", 5));
		await held.merge(placed("c", undefined, 5));
		await held.merge(placed("d", undefined, 5));
		await held.merge(placed("a", "/lists/1", 5));
		expect((await held.query({ predicate: "place", namedGraph: PLACED })).map(({ subject }) => subject).sort()).toEqual(["a", "b", "c", "d"]);
	});

	it("refuses fields that move a record onto another's values, and writes a record into the values another record left", async () => {
		const held = store();
		await held.merge(placed("a", "/lists/1", 5));
		await held.merge(placed("b", "/lists/1", 6));
		await expect(held.merge({ "@type": PLACED, "@id": "b", place: 5, accessLevel: Access.confidential })).rejects.toThrow(NotUnique);
		await held.merge({ "@type": PLACED, "@id": "a", place: 7, accessLevel: Access.confidential });
		await held.merge({ "@type": PLACED, "@id": "b", place: 5, accessLevel: Access.confidential });
		expect(await held.get("b", "place", PLACED)).toBe(5);
	});

	it("gives one place to each of records written at once", async () => {
		const held = store();
		const outcomes = await Promise.allSettled([1, 2, 3].map((n) => held.merge(placed(`r${n}`, "/lists/1", 5))));
		expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
	});
});

describe("the calls a record offers", () => {
	const [DELIVERY, NOTICE] = ["Delivery", "Notice"];
	const deliver = { method: "Stepper-deliver", params: ["inbox"], summary: "Deliver again" };
	const store = () =>
		storeDeclaring({
			[DELIVERY]: { links: { approve: { method: "Stepper-approve", param: "delivery", summary: "Approve this delivery" }, deliver } },
			[NOTICE]: { links: { deliver } },
		});

	it("are stated under _links, each with the params the record holds", async () => {
		const held = store();
		await held.create({ "@type": DELIVERY, id: "d-1", inbox: "https://example.org/inbox", accessLevel: Access.confidential });
		expect((await recordOf(held, DELIVERY, "d-1", AccessQuery.all))?._links).toEqual({
			approve: { method: "Stepper-approve", params: { delivery: { id: "d-1" } }, summary: "Approve this delivery" },
			deliver: { method: "Stepper-deliver", params: { inbox: "https://example.org/inbox" }, summary: "Deliver again" },
		});
	});

	it("leave out _links where the record doesn't hold the params of a call its type offers", async () => {
		const held = store();
		await held.create({ "@type": NOTICE, id: "n-1", accessLevel: Access.confidential });
		expect(await recordOf(held, NOTICE, "n-1", AccessQuery.all)).not.toHaveProperty("_links");
	});
});
