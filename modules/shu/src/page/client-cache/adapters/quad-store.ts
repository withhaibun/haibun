/**
 * The quads one actuality's database holds on the device. A quad observation is an upsert by subject, predicate and named
 * graph, so the database holds one row per fact rather than a row per update. Without IndexedDB (a report, or a context
 * without it) every read returns empty and a write is dropped. The database holds at most its bound: past it,
 * the records that changed least recently are dropped whole, so a read doesn't show a part of a record as the record, and the database states how
 * many quads it dropped (CA4D13).
 *
 * The page writes the database one write at a time, in the order the writes were requested, and the facts that arrive while
 * a write runs wait together for the next one. The browser runs every database of an origin through one queue, so writes
 * requested as fast as facts arrive queued work that outlasted the page: a page opened again after a reload waited behind
 * it for its key, which the browser keeps in another database of the same origin, and stood blank until the queue drained.
 */
import * as z from "zod";
import { matchesQuadPattern, QuadSchema, type TQuad, type TQuadPattern } from "@haibun/core/lib/quad-types.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { DEVICE_STORES, META_KEY, QUAD_INDEX, type TDeviceChange, type TDeviceDatabase, type TDeviceQuads, type TGraphSaturation } from "../ports.js";
import { done } from "./device-store.js";

/** A stored quad carries a derived `spg` (namedGraph|subject|predicate) key so `set`/`get` can upsert without a scan. */
type StoredQuad = TQuad & { spg: string };
/** The rows a read returns, parsed as the quads they are held as. */
const StoredQuadsSchema = z.array(QuadSchema.extend({ spg: z.string() }));
const storedQuads = (rows: unknown): StoredQuad[] => StoredQuadsSchema.parse(rows);
const spgKey = ({ namedGraph, subject, predicate }: Pick<TQuad, "namedGraph" | "subject" | "predicate">): string => `${namedGraph}|${subject}|${predicate}`;
const strip = ({ spg, ...quad }: StoredQuad): TQuad => quad;

/** What a read returns: the quads it read, or an empty list where the browser lacks IndexedDB, as the module states. */
const heldOrEmpty = (rows: TQuad[] | undefined): TQuad[] => (rows === undefined ? [] : rows);

/** The rows a database holds under a quad's subject, predicate and graph: their keys, and the rows. */
type THeld = { keys: IDBValidKey[]; rows: StoredQuad[] };

/** The facts waiting for the next replace, by their subject, predicate and graph, and that replace. */
type TWaiting = { facts: Map<string, TQuad>; written: Promise<void> };

/** The keys of a record's rows, and how many of them a read by time hasn't passed. */
type TRecordRows = { keys: IDBValidKey[]; left: number };
const recordOf = ({ namedGraph, subject }: TQuad): string => `${namedGraph}|${subject}`;

export class IndexedDbQuads implements TDeviceQuads {
	readonly database: string;

	/** `db` holds the records of one actuality, and `bound` is the most quads it holds. */
	constructor(
		private readonly db: TDeviceDatabase,
		private readonly bound: number,
	) {
		this.database = db.name;
	}

	/** Reads the quads in one transaction; `undefined` when IndexedDB is unavailable. */
	private read<T>(fn: (store: IDBObjectStore) => Promise<T>): Promise<T | undefined> {
		return this.db.within("readonly", [DEVICE_STORES.QUADS], (tx) => fn(tx.objectStore(DEVICE_STORES.QUADS)));
	}

	/** Writes the quads in one transaction, whose requests `fn` issues without awaiting a result. */
	private async write(fn: (store: IDBObjectStore) => void): Promise<void> {
		await this.db.within("readwrite", [DEVICE_STORES.QUADS], (tx) => fn(tx.objectStore(DEVICE_STORES.QUADS)));
	}

	/** The latest of the database's writes. Each starts once the one before it ends, whether that held or failed, and a
	 *  failure reaches the caller of its own write. */
	private writes: Promise<void> = Promise.resolve();

	/** The replace the facts that arrive now wait for, until it starts. */
	private waiting: TWaiting | undefined;

	/** Runs `write` once the database's write before it ends, and returns it. */
	private inTurn(write: () => Promise<void>): Promise<void> {
		this.writes = this.writes.then(write, write);
		return this.writes;
	}

	/** The rows the database holds under each quad's subject, predicate and graph, read in one transaction. */
	private held(quads: readonly Omit<TQuad, "timestamp">[]): Promise<THeld[] | undefined> {
		return this.read((store) =>
			Promise.all(
				quads.map(async (quad) => {
					const index = store.index(QUAD_INDEX.SPG);
					const spg = spgKey(quad);
					const [keys, rows] = await Promise.all([done(index.getAllKeys(spg)), done(index.getAll(spg))]);
					return { keys, rows: storedQuads(rows) };
				}),
			),
		);
	}

	/** Holds each fact in place of the rows held under its subject, predicate and graph, and drops the records that changed
	 *  least recently past the bound. A fact the device holds as it is isn't written again: an object is compared as the JSON it is held as, so a record
	 *  read back from the device compares as what was held, whenever it was held. Without IndexedDB, the facts drop. */
	private async replace(quads: readonly TQuad[]): Promise<void> {
		const held = await this.held(quads);
		if (held === undefined) return;
		const changed = quads.flatMap((quad, at) => {
			const { keys, rows } = itemAt(held, at);
			return rows.length === 1 && JSON.stringify(itemAt(rows, 0).object) === JSON.stringify(quad.object) ? [] : [{ quad, keys }];
		});
		if (changed.length === 0) return;
		await this.write((store) => {
			for (const { quad, keys } of changed) {
				for (const key of keys) store.delete(key);
				store.add({ ...quad, spg: spgKey(quad) } satisfies StoredQuad);
			}
		});
		await this.keepWithinBound();
	}

	/** Drops the records whose newest quad is the oldest, each whole, until the graph is within the bound, and adds the count dropped to what the database states
	 *  it dropped, so a record that changed in one field goes after the records that didn't change since. A write calls it in its turn, so two writes don't drop
	 *  the same quads and count them twice. */
	private async keepWithinBound(): Promise<void> {
		const { held, dropped } = await this.saturation();
		const excess = held - this.bound;
		if (excess <= 0) return;
		const gone = await this.leastRecent(excess);
		if (gone === undefined) return;
		await this.db.within("readwrite", [DEVICE_STORES.QUADS, DEVICE_STORES.META], (tx) => {
			for (const key of gone) tx.objectStore(DEVICE_STORES.QUADS).delete(key);
			tx.objectStore(DEVICE_STORES.META).put(dropped + gone.length, META_KEY.DROPPED);
		});
	}

	/** The keys of the rows of the records that changed least recently, whole records and at least `excess` rows. It reads the rows in the order of their time, and a
	 *  record is passed at its newest row, so it reads twice as many until enough records are passed. */
	private async leastRecent(excess: number): Promise<IDBValidKey[] | undefined> {
		const records = new Map<string, TRecordRows>();
		const gone: IDBValidKey[] = [];
		for (let passed = 0, take = excess; ; take *= 2) {
			const oldest = await this.read(async (store) => storedQuads(await done(store.index(QUAD_INDEX.TIME).getAll(null, take))));
			if (oldest === undefined) return undefined;
			const met = oldest.slice(passed);
			const unread = [...new Map(met.map((quad) => [recordOf(quad), quad]))].filter(([record]) => !records.has(record));
			const rows = await this.rowsOf(unread.map(([, quad]) => quad));
			if (rows === undefined) return undefined;
			for (const [at, [record]] of unread.entries()) records.set(record, itemAt(rows, at));
			for (const quad of met) {
				const record = records.get(recordOf(quad));
				if (record === undefined || --record.left > 0) continue;
				gone.push(...record.keys);
				if (gone.length >= excess) return gone;
			}
			if (oldest.length < take) return gone;
			passed = oldest.length;
		}
	}

	/** The rows of the record each of `quads` states a fact of, read in one transaction. */
	private rowsOf(quads: readonly TQuad[]): Promise<TRecordRows[] | undefined> {
		return this.read((store) =>
			Promise.all(
				quads.map(async ({ subject, namedGraph }) => {
					const index = store.index(QUAD_INDEX.SUBJECT);
					const [held, rows] = await Promise.all([done(index.getAllKeys(subject)), done(index.getAll(subject))]);
					const stored = storedQuads(rows);
					const keys = held.filter((_, at) => itemAt(stored, at).namedGraph === namedGraph);
					return { keys, left: keys.length };
				}),
			),
		);
	}

	/** Returns how full the database's graph is: what it holds, its bound, and how many quads it dropped to stay within it. */
	async saturation(): Promise<TGraphSaturation> {
		const counted = await this.db.within("readonly", [DEVICE_STORES.QUADS, DEVICE_STORES.META], (tx) =>
			Promise.all([done(tx.objectStore(DEVICE_STORES.QUADS).count()), done(tx.objectStore(DEVICE_STORES.META).get(META_KEY.DROPPED))]),
		);
		if (counted === undefined) return { held: 0, bound: this.bound, dropped: 0 };
		const [held, dropped] = counted;
		return { held, bound: this.bound, dropped: typeof dropped === "number" ? dropped : 0 };
	}

	async get(subject: string, predicate: string, namedGraph?: string): Promise<unknown | undefined> {
		const matches = await this.query({ subject, predicate, namedGraph });
		return matches.length ? matches.reduce((a, b) => (b.timestamp > a.timestamp ? b : a)).object : undefined;
	}

	/** Makes one unit's change in its turn: it reads the keys of the rows each removal matches, then deletes them and adds each
	 *  quad in one transaction, so the browser commits the unit whole or not at all. */
	change({ removes, adds }: TDeviceChange): Promise<void> {
		return this.inTurn(async () => {
			const removed = await this.read((store) =>
				Promise.all(
					removes.map(async (pattern) => {
						const subject = pattern.subject === undefined ? undefined : store.index(QUAD_INDEX.SUBJECT);
						const [keys, rows] = await Promise.all([
							done(subject ? subject.getAllKeys(pattern.subject) : store.getAllKeys()),
							done(subject ? subject.getAll(pattern.subject) : store.getAll()),
						]);
						const held = storedQuads(rows);
						return keys.filter((_, at) => matchesQuadPattern(itemAt(held, at), pattern));
					}),
				),
			);
			if (removed === undefined) return;
			const timestamp = Date.now();
			await this.write((store) => {
				for (const key of removed.flat()) store.delete(key);
				for (const quad of adds) store.add({ ...quad, timestamp, spg: spgKey(quad) } satisfies StoredQuad);
			});
			await this.keepWithinBound();
		});
	}

	async query(pattern: TQuadPattern): Promise<TQuad[]> {
		const rows = await this.read(async (store) => {
			// Narrow with the most selective index the pattern names, then filter the remaining fields. An object is an
			// index key where it names an individual (an id); any other value is matched after the widest read.
			const keyed = typeof pattern.object === "string" || typeof pattern.object === "number" ? pattern.object : undefined;
			const by: [string, IDBValidKey] | undefined =
				pattern.subject !== undefined
					? [QUAD_INDEX.SUBJECT, pattern.subject]
					: keyed !== undefined
						? [QUAD_INDEX.OBJECT, keyed]
						: pattern.namedGraph !== undefined
							? [QUAD_INDEX.NAMED_GRAPH, pattern.namedGraph]
							: undefined;
			const indexed = by ? await done(store.index(by[0]).getAll(by[1])) : await done(store.getAll());
			return storedQuads(indexed)
				.filter((q) => matchesQuadPattern(q, pattern))
				.map(strip);
		});
		return heldOrEmpty(rows);
	}

	clear(namedGraph?: string): Promise<void> {
		return this.inTurn(async () => {
			if (namedGraph === undefined) return this.write((store) => store.clear());
			const keys = await this.read((store) => done(store.index(QUAD_INDEX.NAMED_GRAPH).getAllKeys(namedGraph)));
			if (keys !== undefined) await this.write((store) => keys.forEach((key) => store.delete(key)));
		});
	}

	async all(): Promise<TQuad[]> {
		const rows = await this.read(async (store) => storedQuads(await done(store.getAll())).map(strip));
		return heldOrEmpty(rows);
	}

	/** Holds each fact, replacing what is held under its subject, predicate and graph. A page reloaded over what it held doesn't
	 *  rewrite a fact the device holds as it is, so the device's other reads don't queue behind a rewrite. The facts wait for the
	 *  next replace, each in place of a waiting fact under its subject, predicate and graph, and the replace is returned. Once it
	 *  starts, the facts that arrive wait for the replace after it. */
	setMany(quads: TQuad[]): Promise<void> {
		if (quads.length === 0) return Promise.resolve();
		if (this.waiting === undefined) {
			const facts = new Map<string, TQuad>();
			const replace = () => {
				this.waiting = undefined;
				return this.replace([...facts.values()]);
			};
			this.waiting = { facts, written: this.inTurn(replace) };
		}
		for (const quad of quads) this.waiting.facts.set(spgKey(quad), quad);
		return this.waiting.written;
	}
}
