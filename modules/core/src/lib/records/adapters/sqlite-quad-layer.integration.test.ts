import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Access, declaredLevels, AccessQuery } from "../../domains/resources.js";
import { mapDefinitionsToDomains, persistedDomainOf } from "../../domains/domains.js";
import { readDeclarationsOf } from "../derivations/read-records.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { CONFORMANCE_DOMAINS, CONFORMANCE_RELATIONS, CONFORMANCE_TYPES, describeQuadStore } from "../../test/quad-store-conformance.js";
import { describeStoreWriters } from "../../test/store-writers-conformance.js";
import { OPEN_TEST_LEVELS, TEST_LEVELS } from "../../test/declared-types.js";
import { runSpatialConformance } from "../../test/spatial-conformance.js";
import { describeEngineFields, ENGINE_FIELDS_DOMAINS } from "../../test/engine-fields-conformance.js";
import { SqliteQuadLayer, storeFullStatement, storeLimitRefusal, storeLayoutRefusal, storeShapeRefusal } from "./sqlite-quad-layer.js";
import { UNITS_PER_TRANSACTION } from "../pipelines/write-many.js";
import { isWritten, referenceTo, WRITE_VERB } from "../domains/unit.js";
import { QuadLayer } from "../machines/quad-layer.js";
import type { IQuadLayer } from "../../steps/ports.js";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { PRIVATE_DIRECTORY_MODE } from "../../domains/file-modes.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { pageBound } from "../../steps/domains/quad-types.js";

const domains = mapDefinitionsToDomains(Object.values(CONFORMANCE_DOMAINS), resolveOrigin);
/** The bound of each store these tests open, above what any test writes, apart from the test of the bound. */
const BOUND = 100_000;
/** A store of the conformance domains, or of `held`, over `layer`. */
const storeOver = (layer: SqliteQuadLayer, held = domains) =>
	new QuadStore(newStoreChain(), { ...TEST_LEVELS, declared: (label) => declaredLevels(persistedDomainOf(held, label)) }, () => readDeclarationsOf(held), undefined, layer);
const storeOf = (path: string, opts: { wal: boolean; disposable: boolean; bound: number }) => storeOver(new SqliteQuadLayer({ path, ...opts, shapes: {} }));

describeQuadStore("SqliteQuadLayer (:memory:)", () => storeOf(":memory:", { wal: false, disposable: false, bound: BOUND }), {
	nature: { discards: true, searches: false, bounds: true },
});
describeStoreWriters("SqliteQuadLayer (:memory:)", (domains) => {
	const layer = new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} });
	return new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(domains), undefined, layer);
});

describeEngineFields("SQLite", () => storeOver(new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} }), ENGINE_FIELDS_DOMAINS));

runSpatialConformance("SqliteQuadLayer (:memory:)", (spatialDomains) =>
	Promise.resolve(
		new QuadStore(
			newStoreChain(),
			{ ...TEST_LEVELS, declared: (label) => declaredLevels(persistedDomainOf(spatialDomains, label)) },
			() => readDeclarationsOf(spatialDomains),
			undefined,
			new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} }),
		),
	),
);

describe("SqliteQuadLayer file persistence, WAL and layout", () => {
	const tempDirs: string[] = [];
	const tempFile = (name: string): string => {
		const dir = mkdtempSync(join(tmpdir(), "haibun-sqlite-"));
		tempDirs.push(dir);
		return join(dir, name);
	};

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	it("persists records across close and reopen with WAL", async () => {
		const file = tempFile("archive.sqlite");
		const writer = storeOf(file, { wal: true, disposable: false, bound: BOUND });
		await writer.create({ "@type": CONFORMANCE_TYPES.issue, id: "iss-1", status: "open", accessLevel: Access.unrestricted, generatedAtTime: "2026-01-01T00:00:00.000Z" });
		await writer.close();
		const reader = storeOf(file, { wal: true, disposable: true, bound: BOUND });
		const page = await reader.readRecords({ accessLevel: AccessQuery.all, label: CONFORMANCE_TYPES.issue, bound: pageBound(10) });
		expect(
			page.vertices.map((v) => v.id),
			"a disposable file of this layout keeps what it holds",
		).toEqual(["iss-1"]);
		await reader.close();
	});

	it("creates the folder of its file where there is none, which only its own account reads", async () => {
		const file = join(tempFile("kept"), "attachments", "observations.sqlite");
		const store = storeOf(file, { wal: true, disposable: false, bound: BOUND });
		await store.close();
		expect(statSync(dirname(file)).mode & 0o777).toBe(PRIVATE_DIRECTORY_MODE);
	});

	it("refuses a new quad once it holds its bound, counting the quads a reopened file holds, and replaces a quad it holds", () => {
		const file = tempFile("bounded.sqlite");
		const quad = (subject: string) => ({ accessLevel: Access.confidential, namedGraph: "g", subject, predicate: "p", object: "o", timestamp: 1 });
		const first = new SqliteQuadLayer({ path: file, wal: true, disposable: false, bound: 2, shapes: {} });
		first.add(quad("a"));
		first.close();
		const reopened = new SqliteQuadLayer({ path: file, wal: true, disposable: false, bound: 2, shapes: {} });
		reopened.add(quad("b"));
		expect(() => reopened.add(quad("c")), "the third quad is over the bound of the file that holds two").toThrow(storeFullStatement(file, 2));
		reopened.add(quad("b"));
		reopened.delete(quad("a"));
		reopened.add(quad("c"));
		expect([...reopened].map(({ subject }) => subject).sort()).toEqual(["b", "c"]);
		reopened.close();
		expect(() => new SqliteQuadLayer({ path: file, wal: false, disposable: false, bound: 0, shapes: {} })).toThrow(storeLimitRefusal(file, 0));
	});

	it("holds a field beside the edge that names the same record", () => {
		const quad = (objectType?: string): TQuad => ({
			accessLevel: Access.confidential,
			namedGraph: "g",
			subject: "edge",
			predicate: "config",
			object: "suite/config.json",
			...(objectType === undefined ? {} : { objectType }),
			timestamp: 1,
		});
		const layer = new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: 2, shapes: {} });
		for (const held of [quad("Config"), quad(), quad()]) layer.add(held);
		expect([...layer]).toEqual([quad("Config"), quad()]);
		layer.delete(quad("Config"));
		expect([...layer]).toEqual([quad()]);
		layer.close();
	});

	it("starts a disposable file of another layout again empty, and refuses one that isn't disposable, which it leaves as it is", () => {
		const file = tempFile("laid-out-otherwise.sqlite");
		const other = new DatabaseSync(file);
		other.exec("CREATE TABLE quads (subject TEXT NOT NULL, object TEXT NOT NULL); INSERT INTO quads VALUES ('s', 'o');");
		expect(() => new SqliteQuadLayer({ path: file, wal: true, disposable: false, bound: BOUND, shapes: {} })).toThrow(storeLayoutRefusal(file));
		expect(other.prepare("SELECT COUNT(*) AS held FROM quads").get()).toEqual({ held: 1 });
		other.close();
		const layer = new SqliteQuadLayer({ path: file, wal: true, disposable: true, bound: 1, shapes: {} });
		expect([...layer]).toEqual([]);
		const quad: TQuad = { accessLevel: Access.confidential, namedGraph: "g", subject: "s", predicate: "p", object: "o", timestamp: 1 };
		layer.add(quad);
		expect([...layer]).toEqual([quad]);
		layer.close();
	});

	it("starts a disposable file that holds records of another shape again empty, and refuses one that isn't disposable, naming their types and leaving it as it is", () => {
		const file = tempFile("shaped-otherwise.sqlite");
		const quad = (namedGraph: string): TQuad => ({ accessLevel: Access.confidential, namedGraph, subject: "s", predicate: "p", object: "o", timestamp: 1 });
		const holding = (shapes: Record<string, string>, disposable: boolean, written: readonly TQuad[] = []): TQuad[] => {
			const layer = new SqliteQuadLayer({ path: file, wal: true, disposable, bound: BOUND, shapes });
			for (const each of written) layer.add(each);
			const held = [...layer];
			layer.close();
			return held;
		};
		const held = [quad("Changed"), quad("Kept")];
		holding({ Changed: "one", Kept: "one", Unheld: "one" }, false, held);
		expect(holding({ Kept: "one", Unheld: "two" }, true), "a type the process doesn't declare, and one the file holds no record of, aren't compared").toEqual(held);
		expect(() => holding({ Changed: "two", Kept: "one" }, false)).toThrow(storeShapeRefusal(file, ["Changed"]));
		expect(holding({ Changed: "one", Kept: "one" }, false), "a refused file holds what it held, at the shape it states").toEqual(held);
		expect(holding({ Changed: "two", Kept: "one" }, true)).toEqual([]);
		expect(holding({ Changed: "two" }, false, [quad("Changed")]), "and is then written at the later shape").toEqual([quad("Changed")]);
	});

	it("reads the quads of a graph, a predicate and an object, and of an object in every graph, and no other quad of the predicate", () => {
		const layer = new SqliteQuadLayer({ path: tempFile("indexed.sqlite"), wal: false, disposable: false, bound: BOUND, shapes: {} });
		const quad = (namedGraph: string, subject: string, predicate: string, object: unknown): TQuad => ({
			accessLevel: Access.confidential,
			namedGraph,
			subject,
			predicate,
			object,
			timestamp: 1,
		});
		const [five, text, other, elsewhere] = [quad("g", "a", "p", 5), quad("g", "b", "p", "5"), quad("g", "c", "q", 5), quad("h", "d", "p", 5)];
		for (const one of [five, text, other, elsewhere, quad("g", "e", "p", true)]) layer.add(one);
		expect(layer.candidates({ namedGraph: "g", predicate: "p", object: 5 }), "the number, and not the text that writes as it").toEqual([five]);
		expect(layer.candidates({ namedGraph: "g", predicate: "p", object: "5" })).toEqual([text]);
		expect(layer.candidates({ namedGraph: "g", predicate: "p", object: "absent" })).toEqual([]);
		expect(layer.candidates({ object: 5 }), "the object in each graph, under each predicate").toEqual([five, other, elsewhere]);
		layer.close();
	});

	it("counts the quads another connection to the file added, so two runs hold one bound", () => {
		const file = tempFile("shared.sqlite");
		const quad = (subject: string): TQuad => ({ accessLevel: Access.confidential, namedGraph: "g", subject, predicate: "p", object: "o", timestamp: 1 });
		const one = new SqliteQuadLayer({ path: file, wal: true, disposable: false, bound: 2, shapes: {} });
		const other = new SqliteQuadLayer({ path: file, wal: true, disposable: false, bound: 2, shapes: {} });
		one.add(quad("a"));
		other.add(quad("b"));
		expect(() => one.add(quad("c")), "the file holds two quads, one written by each connection").toThrow(storeFullStatement(file, 2));
		other.delete(quad("a"));
		one.add(quad("c"));
		expect([...one].map(({ subject }) => subject).sort()).toEqual(["b", "c"]);
		one.close();
		other.close();
	});

	it("waits for another process's write to commit, and then writes", async () => {
		const file = tempFile("waited.sqlite");
		const layer = new SqliteQuadLayer({ path: file, wal: true, disposable: false, bound: BOUND, shapes: {} });
		const holding = [
			'const { DatabaseSync } = require("node:sqlite");',
			`const db = new DatabaseSync(${JSON.stringify(file)});`,
			'db.exec("BEGIN IMMEDIATE");',
			"db.prepare(\"INSERT INTO quads (named_graph, subject, predicate, object_json, object_type, access_level, timestamp) VALUES ('g', 'held', 'p', '\\\"o\\\"', '', 'confidential', 1)\").run();",
			'process.stdout.write("held");',
			"Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);",
			'db.exec("COMMIT");',
		].join("\n");
		const writer = spawn(process.execPath, ["-e", holding], { stdio: ["ignore", "pipe", "inherit"] });
		await once(writer.stdout, "data");
		layer.add({ accessLevel: Access.confidential, namedGraph: "g", subject: "waited", predicate: "p", object: "o", timestamp: 2 });
		const [code] = await once(writer, "exit");
		expect(code, "the other process commits its write").toBe(0);
		expect([...layer].map(({ subject }) => subject).sort()).toEqual(["held", "waited"]);
		layer.close();
	});

	it("computes a write's changes, and checks its levels, in the transaction that applies them", async () => {
		const layer = new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} });
		let depth = 0;
		const transact = layer.transact.bind(layer);
		layer.transact = <T>(fn: () => T): T => {
			depth++;
			try {
				return transact(fn);
			} finally {
				depth--;
			}
		};
		const store = storeOver(layer);
		const outside: string[] = [];
		const watched = ["changesOf", "writableOwnUnit"] as const;
		const prototype = QuadStore.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
		const spies = watched.map((method) => {
			const original = prototype[method];
			if (original === undefined) throw new Error(`QuadStore doesn't define ${method}, which this test watches`);
			return vi.spyOn(prototype, method).mockImplementation(function (this: unknown, ...args: unknown[]) {
				if (depth === 0) outside.push(method);
				return Reflect.apply(original, this, args);
			});
		});
		const issue = { "@type": CONFORMANCE_TYPES.issue, id: "iss-1", accessLevel: Access.unrestricted, generatedAtTime: "2026-01-01T00:00:00.000Z" };
		await store.create({ ...issue, status: "open" });
		await store.merge({ ...issue, status: "closed" });
		const called = spies.map((spy) => spy.mock.calls.length > 0);
		expect(called, "the write computes changes and checks its levels").toEqual([true, true]);
		expect(outside, "each runs inside the write's transaction, apart from the checks a batch's planning makes first").toEqual(["writableOwnUnit", "writableOwnUnit"]);
		for (const spy of spies) spy.mockRestore();
		await store.close();
	});

	it("keeps a record whole where its removal fails partway", async () => {
		const layer = new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} });
		const store = storeOver(layer);
		await store.create({ "@type": CONFORMANCE_TYPES.issue, id: "iss-1", status: "open", accessLevel: Access.unrestricted, generatedAtTime: "2026-01-01T00:00:00.000Z" });
		const held = [...layer];
		const failure = new Error("the second quad's removal failed");
		const remove = layer.delete.bind(layer);
		const failing = vi
			.spyOn(layer, "delete")
			.mockImplementationOnce(remove)
			.mockImplementationOnce(() => {
				throw failure;
			});
		await expect(store.remove({ label: CONFORMANCE_TYPES.issue, id: "iss-1" })).rejects.toThrow(failure);
		expect([...layer], "the quad removed before the failure is held again").toEqual(held);
		failing.mockRestore();
		await store.remove({ label: CONFORMANCE_TYPES.issue, id: "iss-1" });
		expect([...layer]).toEqual([]);
		await store.close();
	});
});

describe("a batch in a store whose layer has transactions", () => {
	const batchOf = (count: number) => Array.from({ length: count }, (_, at) => ({ label: CONFORMANCE_TYPES.issue, id: `iss-${at}` }));
	const issue = ({ id }: { id: string }) => ({
		"@type": CONFORMANCE_TYPES.issue,
		id,
		status: "open",
		accessLevel: Access.unrestricted,
		generatedAtTime: "2026-01-01T00:00:00.000Z",
	});
	const opened = () => {
		const layer = new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} });
		return { layer, store: storeOver(layer) };
	};

	it("writes and removes its units, and pauses before the first of its transactions and after each", async () => {
		const { layer, store } = opened();
		const pause = vi.fn(layer.pausing());
		vi.spyOn(layer, "pausing").mockReturnValue(pause);
		const names = batchOf(2 * UNITS_PER_TRANSACTION + 1);
		const written = await store.writeMany(names.map((name) => ({ verb: WRITE_VERB.create, node: issue(name) })));
		expect(written.map((one) => isWritten(one) && one.id)).toEqual(names.map(({ id }) => id));
		expect(pause).toHaveBeenCalledTimes(4);
		expect(await store.removeMany(names)).toEqual(names.map((removed) => ({ removed })));
		expect(pause).toHaveBeenCalledTimes(8);
		expect([...layer]).toEqual([]);
		await store.close();
	});

	it("undoes a unit that fails partway, and keeps the units beside it", async () => {
		const { layer, store } = opened();
		const names = batchOf(3);
		const [first, second, last] = names.map(({ id }) => id);
		const failure = new Error("the second record's status failed");
		const add = layer.add.bind(layer);
		const failing = vi.spyOn(layer, "add").mockImplementation((quad) => {
			add(quad);
			if (quad.subject === second && quad.predicate === "status") throw failure;
		});
		const written = await store.writeMany(names.map((name) => ({ verb: WRITE_VERB.create, node: issue(name) })));
		expect(written.map((one) => (isWritten(one) ? one.id : one.refused))).toEqual([first, failure.message, last]);
		expect([...new Set([...layer].map(({ subject }) => subject))]).toEqual([first, last]);
		failing.mockRestore();
		await store.close();
	});

	it("refuses each unit of a transaction that doesn't commit, and holds none of them", async () => {
		const { layer, store } = opened();
		const failure = new Error("the commit failed");
		const transact = layer.transact.bind(layer);
		let depth = 0;
		const failing = vi.spyOn(layer, "transact").mockImplementation((fn) => {
			depth++;
			try {
				return transact(() => {
					const result = fn();
					if (depth === 1) throw failure;
					return result;
				});
			} finally {
				depth--;
			}
		});
		const written = await store.writeMany(batchOf(2).map((name) => ({ verb: WRITE_VERB.create, node: issue(name) })));
		expect(written.map((one) => !isWritten(one) && one.refused)).toEqual([failure.message, failure.message]);
		expect([...layer]).toEqual([]);
		failing.mockRestore();
		await store.close();
	});
});

describe("the quads of a graph a read of their object reads", () => {
	it("are each quad of that graph whose object is the value, an edge's or a field's, and no quad of another graph", () => {
		const layer = new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} });
		const quad = (namedGraph: string, subject: string, predicate: string, object: unknown, objectType?: string): TQuad => ({
			namedGraph,
			subject,
			predicate,
			object,
			...(objectType === undefined ? {} : { objectType }),
			accessLevel: Access.confidential,
			timestamp: 1,
		});
		const edge = quad("Note", "n1", "about", "t1", "Topic");
		const field = quad("Note", "n2", "title", "t1");
		for (const held of [edge, field, quad("Note", "n3", "about", "t2", "Topic"), quad("Comment", "c1", "about", "t1", "Topic")]) layer.add(held);
		expect(layer.candidates({ namedGraph: "Note", object: "t1" })).toEqual([edge, field]);
		expect(
			layer.edgesTo({ label: "Topic", id: "t1" }).map(({ subject }) => subject),
			"the edges alone, of every graph",
		).toEqual(["c1", "n1"]);
		layer.close();
	});
});

/** The layers a store keeps its quads in. */
const LAYERS: [string, () => IQuadLayer][] = [
	["memory", () => new QuadLayer()],
	["a file", () => new SqliteQuadLayer({ path: ":memory:", wal: false, disposable: false, bound: BOUND, shapes: {} })],
];

describe.each(LAYERS)("the records of a layer in %s that weren't written since a time", (_, opened) => {
	const WRITTEN = 1000;
	const written = (subject: string, predicate: string, timestamp: number): TQuad => ({
		namedGraph: "Note",
		subject,
		predicate,
		object: predicate,
		accessLevel: Access.confidential,
		timestamp,
	});

	it("are those whose every quad is older, over every page, while each page is removed before the next is read", () => {
		const layer = opened();
		const old = Array.from({ length: 1200 }, (_each, n) => `old-${n}`);
		for (const subject of old) layer.add(written(subject, "title", WRITTEN - 1));
		layer.add(written("edited", "title", WRITTEN - 1));
		layer.add(written("edited", "body", WRITTEN));
		const named: string[] = [];
		for (const page of layer.writtenBefore(WRITTEN)) {
			named.push(...page.map(({ id }) => id));
			for (const { label, id } of page) layer.removeWhere(layer.ofSubject(label, id), () => true);
		}
		expect(named.sort()).toEqual(old.sort());
		expect([...layer].map(({ subject }) => subject)).toEqual(["edited", "edited"]);
	});
});

describe.each(LAYERS)("a store in %s that removes the records that weren't written since a time", (_, opened) => {
	const later = () => Date.now() + 1;
	const held = (layer: IQuadLayer) => [...new Set([...layer].map(({ namedGraph, subject }) => `${namedGraph}:${subject}`))];
	const memo = (id: string, fields: Record<string, unknown> = {}) => ({
		"@type": CONFORMANCE_TYPES.memo,
		"@id": id,
		accessLevel: Access.confidential,
		generatedAtTime: new Date().toISOString(),
		...fields,
	});

	it("removes each, and the references that nothing reaches then, and counts the records", async () => {
		const layer = opened();
		const observed = new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(domains), undefined, layer);
		await observed.merge({ "@type": CONFORMANCE_TYPES.issue, "@id": "unheld", accessLevel: Access.confidential });
		await observed.merge(memo("m1", { content: "The first memo", [CONFORMANCE_RELATIONS.addressedTo]: referenceTo(CONFORMANCE_TYPES.issue, "unheld") }));
		await observed.merge(memo("m2"));
		expect(await observed.removeWrittenBefore(0)).toEqual({ removed: 0, refused: [] });
		expect(held(layer), "two memos and a reference").toHaveLength(3);
		expect(await observed.removeWrittenBefore(later())).toEqual({ removed: 2, refused: [] });
		expect(held(layer)).toEqual([]);
	});
});
