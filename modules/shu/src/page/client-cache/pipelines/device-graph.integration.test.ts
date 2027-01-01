// @vitest-environment jsdom
// The client IQuadStore serves every read over what this page caches, its query surface included: without a server, a
// view is offered what the reader holds rather than an empty result. The conformance specification of both stores
// covers the quad primitives; these are the reads the site otherwise serves.
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { hydrate, serveThePage } from "../../../test/setup.js";
import { hydrateFromDom } from "../../controllers/hydration-controller.js";
import "fake-indexeddb/auto";
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import * as z from "zod";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { Access, AccessQuery, type AccessQueryLevel, LinkRelations, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { ConcernCatalogSchema, type TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { readDeclarationsOfCatalog } from "@haibun/core/lib/records/derivations/read-records.js";
import { equalTo, readUpTo, recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { DeviceGraph } from "./device-graph.js";
import { deviceQuads, heldDatabases, servedDatabase } from "../root.js";
import { IndexedDbQuads } from "../adapters/quad-store.js";
import { cacheFormatClearedWarning, deviceDatabase } from "../adapters/device-store.js";
import { DEVICE_STORES, META_KEY } from "../ports.js";
import { GraphQuerySchema, leveledQuad, pageBound } from "@haibun/core/lib/quad-types.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { servedTypes } from "@haibun/core/lib/test/declared-types.js";
import { ChangedSinceRead, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { idSourceMissingRefusal } from "@haibun/core/lib/records/derivations/unit-parts.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SPATIAL_CELL_FIELD } from "@haibun/core/lib/domains/query-surface.js";
import { cellKeyOf } from "@haibun/core/lib/records/derivations/spatial-cell.js";

/** The types these tests write, declared so the device store reads their records. */
const declared = () => servedTypes({ Email: { filters: ["folder"] }, Note: {}, SeqPath: {} });

const CITES = LinkRelations.CITES.rel;

/** The device's graph of the actuality the page reads, reading the types these tests declare. */
const servedGraph = (): DeviceGraph => new DeviceGraph(deviceQuads(servedDatabase()), declared);

// The page is served, so its device store is the database of the actuality the page reads.
beforeAll(serveThePage);

describe("the reads the site serves, made of the graph this page caches", () => {
	const access = { perTypeLimit: 10, accessLevel: AccessQuery.all, records: "drawn" as const };
	let store: DeviceGraph;
	beforeEach(async () => {
		store = servedGraph();
		await store.clear();
		await store.merge({ "@type": "Email", "@id": recordIri("Email", "a"), folder: "INBOX", subject: "one", accessLevel: Access.unrestricted });
		await store.merge({ "@type": "Email", "@id": recordIri("Email", "b"), folder: "Sent", subject: "two", accessLevel: Access.unrestricted });
		await store.merge({ "@type": "Note", "@id": recordIri("Note", "c"), content: "hello", accessLevel: Access.unrestricted });
	});

	it("samples the records stored at exactly the level a read states, and at `all` the records of every level", async () => {
		await store.merge({ "@type": "Email", "@id": recordIri("Email", "p"), accessLevel: Access.confidential, folder: "INBOX" });
		await store.merge({ "@type": "Email", "@id": recordIri("Email", "o"), accessLevel: Access.unrestricted, folder: "INBOX" });
		const sampled = async (accessLevel: AccessQueryLevel) =>
			[...new Set((await store.getClusteredQuads({ ...access, types: ["Email"], accessLevel })).quads.map((q) => q.subject))].sort();
		expect(await sampled(AccessQuery.unrestricted)).toEqual(["a", "b", "o"]);
		expect(await sampled(AccessQuery.confidential)).toEqual(["p"]);
		expect(await sampled(AccessQuery.all)).toEqual(["a", "b", "o", "p"]);
	});

	it("names no record above the level a bounded read is within, which the page still holds", async () => {
		const graph = new DeviceGraph(deviceQuads(servedDatabase()), () => servedTypes({ Email: {}, Note: { relations: { [CITES]: ["Email"] } } }));
		for (const [id, accessLevel] of Object.entries({ open: Access.unrestricted, secret: Access.confidential }))
			await graph.merge({ "@type": "Email", "@id": recordIri("Email", id), subject: id, accessLevel });
		const cited = ["open", "secret", "unheld"].map((id) => referenceTo("Email", id));
		await graph.merge({ "@type": "Note", "@id": recordIri("Note", "citing"), accessLevel: Access.unrestricted, [CITES]: cited });
		const query = GraphQuerySchema.parse({ label: "Note", named: ["citing"], accessLevel: AccessQuery.all, bound: pageBound(1) });
		const citedWithin = async (limit?: Visibility) => itemAt((await graph.within(limit).readRecords(query)).vertices, 0)[CITES];
		expect(await citedWithin(Access.unrestricted)).toEqual([cited[0], cited[2]]);
		expect(await citedWithin()).toEqual(cited);
		// A site serves a field that holds the ids of its edge's targets beside the edges.
		const ids = ["open", "secret", "unheld"];
		await graph.setMany([leveledQuad({ subject: "citing", predicate: CITES, object: ids, namedGraph: "Note", accessLevel: Access.unrestricted, timestamp: 0 })]);
		expect(await citedWithin(Access.unrestricted)).toEqual(["open", "unheld"]);
		expect(await citedWithin()).toEqual(ids);
	});

	it("reads a record once before it writes it", async () => {
		const quads = deviceQuads(servedDatabase());
		const read = vi.spyOn(quads, "query");
		const change = quads.change.bind(quads);
		let readBefore: unknown[] = [];
		vi.spyOn(quads, "change").mockImplementation((made) => {
			readBefore = read.mock.calls.map(([pattern]) => pattern);
			return change(made);
		});
		await new DeviceGraph(quads, declared).merge({ "@type": "Email", "@id": recordIri("Email", "a"), folder: "Sent", accessLevel: Access.unrestricted });
		expect(readBefore).toEqual([{ subject: "a", namedGraph: "Email" }]);
		expect(await store.get("a", "folder", "Email")).toBe("Sent");
	});

	it("returns what points at an individual by its id, and a value that is not an id the same way", async () => {
		// An id is looked up; a value that cannot be a key is matched after the widest read. Both return the same quads.
		await store.merge({ "@type": "Email", "@id": recordIri("Email", "e"), inReplyTo: "a", flagged: true, tags: ["x", "y"], accessLevel: Access.unrestricted });
		await store.merge({ "@type": "Note", "@id": recordIri("Note", "d"), inReplyTo: "a", accessLevel: Access.unrestricted });
		expect((await store.query({ object: "a" })).map((q) => `${q.namedGraph}:${q.subject}`).sort()).toEqual(["Email:e", "Note:d"]);
		expect((await store.query({ object: true })).map((q) => q.subject)).toEqual(["e"]);
		expect((await store.query({ object: ["x", "y"], namedGraph: "Email" })).map((q) => q.predicate)).toEqual(["tags"]);
		expect((await store.query({ object: "nothing points here" })).length).toBe(0);
	});

	it("groups what it caches by type, with each type's total", async () => {
		const clustered = await store.getClusteredQuads(access);
		expect(clustered.clusters.map((c) => c.type).sort()).toEqual(["Email", "Note"]);
		expect(clustered.clusters.find((c) => c.type === "Email")?.totalCount).toBe(2);
		expect((await store.getClusteredQuads({ ...access, types: ["Note"] })).clusters.map((c) => c.type)).toEqual(["Note"]);
	});

	it("keeps a type's sample within the limit, and reports how many it left out", async () => {
		const one = itemAt((await store.getClusteredQuads({ ...access, perTypeLimit: 1, types: ["Email"] })).clusters, 0);
		expect(one.sampledCount).toBe(1);
		expect(one.omittedCount).toBe(1);
	});

	it("lists a type's records, narrowed by a field and windowed", async () => {
		expect((await readUpTo(store, { accessLevel: AccessQuery.all, label: "Email" }, MAX_PAGE_ROWS)).length).toBe(2);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: "Email", filters: equalTo({ folder: "Sent" }) }, MAX_PAGE_ROWS)).toEqual([
			{ "@id": recordIri("Email", "b"), "@type": "Email", id: "b", folder: "Sent", subject: "two", accessLevel: Access.unrestricted },
		]);
		const window = await store.readRecords(GraphQuerySchema.parse({ label: "Email", accessLevel: AccessQuery.all, offset: 1, bound: pageBound(1) }));
		expect(
			window.vertices.map((i) => i["@id"]),
			"records without a time order by id, newest first",
		).toEqual([recordIri("Email", "a")]);
	});

	it("reports the distinct values a field holds, for the dropdowns a reader filters by", async () => {
		expect(await store.distinctPropertyValues("Email", "folder")).toEqual({ values: ["INBOX", "Sent"], total: 2, saturated: false });
		expect(await store.distinctPropertyValues("Email", "nothing")).toEqual({ values: [], total: 0, saturated: false });
	});

	it("counts spatial cell prefixes from the type declarations the device graph holds", async () => {
		const catalog: TConcernCatalog = ConcernCatalogSchema.parse({
			persisted: {
				Place: {
					domainKey: "place",
					label: "Place",
					idField: "id",
					identity: MADE_HERE,
					subClassOf: [],
					jsonSchema: {},
					properties: {
						id: { term: "example:id", rel: LinkRelations.IDENTIFIER.rel },
						lat: { term: "schema:latitude", rel: LinkRelations.LATITUDE.rel },
						lon: { term: "schema:longitude", rel: LinkRelations.LONGITUDE.rel },
						generatedAtTime: { term: "prov:generatedAtTime", rel: LinkRelations.GENERATED_AT_TIME.rel },
					},
					edges: {},
					enums: {},
					queryable: [],
					sortable: ["generatedAtTime"],
					defaultOrder: { field: "generatedAtTime", order: "desc" },
					accessLevels: [Access.unrestricted],
					validTimeField: "generatedAtTime",
					configuration: false,
					keepsRevisions: false,
					forksWhenSent: false,
					links: {},
					description: "A place",
					incomingTallies: [],
				},
			},
			targets: {},
		});
		const graph = new DeviceGraph(deviceQuads(`spatial-density-${crypto.randomUUID()}`), () => readDeclarationsOfCatalog(catalog));
		await graph.merge({ "@type": "Place", "@id": recordIri("Place", "toronto"), id: "toronto", lat: 43.6532, lon: -79.3832, accessLevel: Access.unrestricted });
		await graph.merge({ "@type": "Place", "@id": recordIri("Place", "montreal"), id: "montreal", lat: 45.5017, lon: -73.5673, accessLevel: Access.unrestricted });
		const counts = await graph.density({ label: "Place", groupBy: SPATIAL_CELL_FIELD, prefixLength: 4, accessLevel: AccessQuery.all });
		expect(counts.buckets).toEqual([{ [cellKeyOf(43.6532, -79.3832).slice(0, 4)]: 1, [cellKeyOf(45.5017, -73.5673).slice(0, 4)]: 1 }]);
	});
});

describe("a typed read of a record the page holds", () => {
	const NoteSchema = z.object({ id: z.string(), text: z.string(), accessLevel: z.string() }).strict();
	const NOTE = { label: "Note", schema: NoteSchema };

	it("parses the record's fields with a strict schema, without the @id and @type the page holds it under", async () => {
		const store = new DeviceGraph(deviceQuads(servedDatabase()), () => servedTypes({ Note: { schema: NoteSchema } }));
		await store.clear();
		await store.merge({ "@type": "Note", "@id": recordIri("Note", "n1"), id: "n1", text: "held", accessLevel: Access.unrestricted });
		expect(await store.readRecord(NOTE, "n1", AccessQuery.all)).toEqual({ id: "n1", text: "held", accessLevel: Access.unrestricted });
	});
});

describe("an individual in the page's cache", () => {
	// The page caches a record under the id its record IRI states, and reads it back by that IRI: the identity a view holds and reads again. The authoritative store instead requires the identity field the type declares, and validates the record.
	beforeEach(async () => {
		await servedGraph().clear();
	});

	it("caches a record by the id its record IRI states, reads it back with its type, replaces it in place and deletes it", async () => {
		const store = servedGraph();
		await store.merge({ "@type": "Note", "@id": recordIri("Note", "c1"), content: "hello", author: "did:example:a", accessLevel: Access.unrestricted });
		expect(await recordOf(store, "Note", "c1", AccessQuery.all)).toMatchObject({ "@id": recordIri("Note", "c1"), "@type": "Note", content: "hello", author: "did:example:a" });
		await store.merge({ accessLevel: Access.unrestricted, "@type": "Note", "@id": recordIri("Note", "c1"), content: "changed" });
		expect(await recordOf(store, "Note", "c1", AccessQuery.all)).toMatchObject({ content: "changed", author: "did:example:a" });
		await store.remove({ label: "Note", id: "c1" });
		expect(await recordOf(store, "Note", "c1", AccessQuery.all)).toBeUndefined();
	});

	it("does not write again a fact the device holds as it is, and writes one that changed", async () => {
		const store = servedGraph();
		const fact = (object: unknown, timestamp: number) => ({ accessLevel: Access.confidential, subject: "c1", predicate: "content", object, namedGraph: "Note", timestamp });
		await store.setMany([fact({ text: "hello" }, 1)]);
		await store.setMany([fact({ text: "hello" }, 2)]);
		expect(await store.query({ subject: "c1" }), "held as it was, so not written again").toMatchObject([{ object: { text: "hello" }, timestamp: 1 }]);
		await store.setMany([fact({ text: "changed" }, 3)]);
		expect(await store.query({ subject: "c1" }), "a changed fact replaces what was held").toMatchObject([{ object: { text: "changed" }, timestamp: 3 }]);
	});

	it("keeps a change the site served over a write of a version the page read before it, and refuses that write", async () => {
		const store = servedGraph();
		await store.create({ "@type": "Note", "@id": recordIri("Note", "c1"), content: "first", accessLevel: Access.unrestricted });
		const read = await store.versionOf({ label: "Note", id: "c1" });
		await store.setMany([{ accessLevel: Access.confidential, subject: "c1", predicate: "content", object: "from the site", namedGraph: "Note", timestamp: 1 }]);
		await expect(store.update({ accessLevel: Access.unrestricted, "@type": "Note", "@id": recordIri("Note", "c1"), content: "stale" }, read)).rejects.toThrow(ChangedSinceRead);
		expect(await store.get("c1", "content", "Note")).toBe("from the site");
	});

	it("refuses a record that doesn't state an identity, since a view can't read it again", async () => {
		await expect(servedGraph().merge({ accessLevel: Access.confidential, "@type": "Note", content: "no id" })).rejects.toThrow(idSourceMissingRefusal("Note", "id"));
	});

	it("holds a record by the identity it states, whether that is its record IRI or the id it records", async () => {
		const store = servedGraph();
		await store.merge({ "@type": "Note", "@id": recordIri("Note", "c1"), content: "served", accessLevel: Access.unrestricted });
		expect(await recordOf(store, "Note", "c1", AccessQuery.all), "what a site serves names itself by its record IRI").toMatchObject({ content: "served" });
		await store.merge({ "@type": "SeqPath", id: "1700000000000-1.0.1", stepText: "a step", accessLevel: Access.unrestricted });
		expect(await recordOf(store, "SeqPath", "1700000000000-1.0.1", AccessQuery.all), "what an actuality records names itself id").toMatchObject({ stepText: "a step" });
	});
});

describe("the records of another actuality", () => {
	it("aren't read by a page served for another actuality, and the device holds each actuality's records apart", async () => {
		serveThePage();
		const first = servedGraph();
		await first.merge({ "@type": "SeqPath", "@id": recordIri("SeqPath", "s1"), stepText: "a step of the first actuality", accessLevel: Access.unrestricted });
		hydrate({ actualityId: crypto.randomUUID() });
		hydrateFromDom();
		const second = servedGraph();
		expect(await recordOf(second, "SeqPath", "s1", AccessQuery.all), "the other actuality's record").toBeUndefined();
		expect(await recordOf(first, "SeqPath", "s1", AccessQuery.all), "still held in its own").toMatchObject({ stepText: "a step of the first actuality" });
		await second.merge({ "@type": "SeqPath", "@id": recordIri("SeqPath", "s2"), stepText: "a step of the second actuality", accessLevel: Access.unrestricted });
		expect(await heldDatabases()).toEqual(expect.arrayContaining([first.database, second.database]));
	});
});

describe("a clustered read of named types", () => {
	it("reads each named type through the type index, rather than every quad the device holds", async () => {
		const store = servedGraph();
		await store.clear();
		await store.merge({ "@type": "Email", "@id": recordIri("Email", "a"), folder: "INBOX", accessLevel: Access.unrestricted });
		await store.merge({ "@type": "Note", "@id": recordIri("Note", "c"), content: "hello", accessLevel: Access.unrestricted });
		const everyQuad = vi.spyOn(IDBObjectStore.prototype, "getAll");
		const clustered = await store.getClusteredQuads({ perTypeLimit: 10, types: ["Note"], accessLevel: Access.unrestricted, records: "drawn" });
		expect(clustered.clusters.map((c) => c.type)).toEqual(["Note"]);
		expect(
			everyQuad.mock.calls.filter((args) => args.length === 0 || args[0] === undefined),
			"a read of every quad without a key",
		).toEqual([]);
		everyQuad.mockRestore();
	});
});

/** A database's graph, new for each test, that holds at most `bound` quads. */
const boundedQuads = (bound: number) =>
	new IndexedDbQuads(deviceDatabase(`bound-${crypto.randomUUID()}`, { opened: new Map(), report: { warn: () => undefined, failure: () => undefined } }), bound);
/** The shape of a database an earlier build wrote. */
const EARLIER_SHAPE = "an earlier shape";
const fact = (n: number) => ({ accessLevel: Access.confidential, subject: `s${n}`, predicate: "content", object: `text ${n}`, namedGraph: "Note", timestamp: 1000 + n });

describe("the bound of a database's graph", () => {
	it("drops the oldest quads past its bound, and states how full it is and how many it dropped", async () => {
		const quads = boundedQuads(5);
		await quads.setMany([1, 2, 3, 4, 5, 6, 7, 8].map(fact));
		expect(await quads.saturation()).toEqual({ held: 5, bound: 5, dropped: 3 });
		expect((await quads.all()).map((q) => q.subject).sort(), "the oldest three are the ones dropped").toEqual(["s4", "s5", "s6", "s7", "s8"]);
		await quads.setMany([fact(9)]);
		expect(await quads.saturation(), "the count dropped adds up across writes").toEqual({ held: 5, bound: 5, dropped: 4 });
	});

	it("drops whole records, those that changed least recently first, so a record that changed in one field stays", async () => {
		const quads = boundedQuads(4);
		const later = { ...fact(1), predicate: "author", timestamp: 2000 };
		const ofAnotherType = { ...fact(1), namedGraph: "Task", timestamp: 2001 };
		await quads.setMany([fact(1), fact(2), fact(3), later, ofAnotherType]);
		expect((await quads.all()).map(({ namedGraph, subject }) => `${namedGraph} ${subject}`).sort()).toEqual(["Note s1", "Note s1", "Note s3", "Task s1"]);
		expect(await quads.saturation()).toEqual({ held: 4, bound: 4, dropped: 1 });
		await quads.setMany([
			{ ...fact(4), timestamp: 3000 },
			{ ...fact(5), timestamp: 3001 },
		]);
		expect((await quads.all()).map(({ namedGraph, subject }) => `${namedGraph} ${subject}`).sort(), "a record goes with each of its quads").toEqual([
			"Note s4",
			"Note s5",
			"Task s1",
		]);
	});
});

describe("the transactions of a database's graph", () => {
	it("issue each request in the task that opens the transaction, so a busy page doesn't leave a transaction idle", async () => {
		// Chromium aborts a transaction its page leaves idle for 60 s while another waits on it: a transaction that awaits a
		// result before its next request waits on the page, and a page busy that long had its transaction aborted. A request
		// issued after the transaction delivered a result is such a wait.
		const waits: string[] = [];
		const answered = new WeakSet<IDBTransaction>();
		const watched = (proto: IDBObjectStore | IDBIndex, methods: string[]) => {
			for (const method of methods) {
				const issue = Reflect.get(proto, method) as (...args: unknown[]) => IDBRequest;
				vi.spyOn(proto as unknown as Record<string, (...args: unknown[]) => IDBRequest>, method).mockImplementation(function (this: IDBObjectStore | IDBIndex, ...args: unknown[]) {
					const tx = this instanceof IDBIndex ? this.objectStore.transaction : this.transaction;
					if (answered.has(tx)) waits.push(`${tx.mode} ${method}`);
					const request = issue.apply(this, args);
					request.addEventListener("success", () => answered.add(tx));
					return request;
				});
			}
		};
		watched(IDBObjectStore.prototype, ["add", "put", "delete", "clear", "get", "getAll", "getAllKeys", "count", "openCursor"]);
		watched(IDBIndex.prototype, ["get", "getAll", "getAllKeys", "count", "openCursor"]);
		const quads = boundedQuads(3);
		await quads.setMany([1, 2, 3].map(fact));
		await quads.setMany([{ ...fact(1), object: "text 1, again" }]);
		await quads.change({ removes: [], adds: [fact(4)] });
		await quads.change({ removes: [{ subject: "s2" }], adds: [] });
		await quads.clear("Note");
		const saturation = await quads.saturation();
		vi.restoreAllMocks();
		expect(waits).toEqual([]);
		expect(saturation, "the writes held and dropped as they state").toEqual({ held: 0, bound: 3, dropped: 1 });
	});
});

describe("the writes of a database's graph", () => {
	it("run one at a time, and the facts that arrive before a write starts are held in it, so each fact is held once", async () => {
		// The browser runs every database of an origin through one queue. A page that wrote each batch of facts as it arrived
		// held a fact two writes upserted at once twice, and queued writes that a page opened again after a reload waited behind.
		const quads = boundedQuads(1000);
		expect(await quads.saturation(), "the database opens before the writes are watched").toMatchObject({ held: 0 });
		let open = 0;
		let most = 0;
		let written = 0;
		const begin = IDBDatabase.prototype.transaction;
		vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, ...args: Parameters<IDBDatabase["transaction"]>) {
			const tx = begin.apply(this, args);
			if (tx.mode === "readwrite" && tx.objectStoreNames.contains(DEVICE_STORES.QUADS)) {
				written++;
				most = Math.max(most, ++open);
				const ended = () => open--;
				tx.addEventListener("complete", ended);
				tx.addEventListener("abort", ended);
			}
			return tx;
		});
		const versions = Array.from({ length: 30 }, (_, n) => n);
		await Promise.all(versions.map((n) => quads.setMany([{ ...fact(1), object: `text 1, version ${n}` }, fact(100 + n)])));
		const afterOne = written;
		await Promise.all([quads.setMany([fact(2)]), quads.setMany([fact(3)]), quads.change({ removes: [], adds: [fact(4)] }), quads.setMany([fact(5)])]);
		vi.restoreAllMocks();
		expect(most, "a write of the page at a time").toBe(1);
		expect(afterOne, "the facts that arrived before the first write started are held in it").toBe(1);
		expect(await quads.query({ subject: "s1" }), "and a fact upserted by every one of them is held once, as the last set it").toEqual([
			expect.objectContaining({ object: "text 1, version 29" }),
		]);
		expect((await quads.all()).length).toBe(versions.length + 5);
	});
});

describe("a database written under another shape", () => {
	it("opens cleared, so the first read after it opens doesn't return what the other shape held", async () => {
		const name = `shape-${crypto.randomUUID()}`;
		const warned: string[] = [];
		const opened = () => deviceDatabase(name, { opened: new Map(), report: { warn: (message) => warned.push(message), failure: () => undefined } });
		await new IndexedDbQuads(opened(), 10).setMany([fact(1)]);
		await opened().within("readwrite", [DEVICE_STORES.META], (tx) => tx.objectStore(DEVICE_STORES.META).put(EARLIER_SHAPE, META_KEY.SHAPE));
		expect(await new IndexedDbQuads(opened(), 10).all()).toEqual([]);
		expect(warned).toEqual([cacheFormatClearedWarning(EARLIER_SHAPE)]);
	});
});

describe("the catalog declarations used offline", () => {
	it("titles each sampled record by its type's declared title, in words where the catalog declares that field markdown", async () => {
		const catalog: TConcernCatalog = ConcernCatalogSchema.parse({
			persisted: {
				Task: {
					domainKey: "task",
					label: "Task",
					idField: "id",
					identity: MADE_HERE,
					subClassOf: [],
					jsonSchema: {},
					properties: {
						id: { term: "example:id", rel: LinkRelations.IDENTIFIER.rel },
						name: { term: "schema:name", rel: LinkRelations.NAME.rel, mediaType: MEDIA_TYPE.markdown },
						generatedAtTime: { term: "prov:generatedAtTime", rel: LinkRelations.GENERATED_AT_TIME.rel },
					},
					edges: {},
					enums: {},
					queryable: [],
					sortable: ["generatedAtTime"],
					defaultOrder: { field: "generatedAtTime", order: "desc" },
					accessLevels: [Access.confidential],
					validTimeField: "generatedAtTime",
					displayLabel: "name",
					configuration: false,
					keepsRevisions: false,
					forksWhenSent: false,
					links: {},
					description: "A task",
					incomingTallies: [],
				},
			},
			targets: {},
		});
		const store = new DeviceGraph(deviceQuads(`catalog-labels-${crypto.randomUUID()}`), () => readDeclarationsOfCatalog(catalog));
		const uri = "https://rye.example/tasks/mill";
		await store.setMany([
			{ subject: uri, predicate: "id", object: uri, namedGraph: "Task", accessLevel: Access.confidential, timestamp: 1 },
			{ subject: uri, predicate: "name", object: "Mill the [rye](grain.md) `flour`", namedGraph: "Task", accessLevel: Access.confidential, timestamp: 1 },
		]);
		const clustered = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: AccessQuery.all, records: "drawn" });
		expect(clustered.clusters.find((c) => c.type === "Task")?.displayLabels[uri]).toBe("Mill the rye flour");
	});
});
