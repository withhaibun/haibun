/**
 * The device's databases: one per actuality, named by its actuality id, each holding the graph the page holds of that
 * actuality and the site's registry, off the JS heap and surviving a reload. A device holds each actuality a page read, and a
 * tab without a server still reads those actualities and the site's declarations.
 *
 * Without IndexedDB (a standalone report, a context without it) a transaction resolves undefined: every read returns
 * empty and every write drops. It uses raw IndexedDB, promisified, without a dependency.
 */
import * as z from "zod";
import { CACHE_SHAPE, DEVICE_STORES, META_KEY, QUAD_INDEX, type TDeviceDatabase, type TDeviceReport, type TDeviceStore, type TStoredRegistry } from "../ports.js";

/** The site's registry as the device holds it, parsed as it is read back. */
const StoredRegistrySchema = z.object({ savedAt: z.number(), response: z.unknown() }) satisfies z.ZodType<TStoredRegistry>;

/** The device keeps each actuality's records in a database of its own, so a page never reads one actuality's records as another's. */
const DB_PREFIX = "shu-client-cache/";
/** Bumped when the shape changes. An upgrade creates what is missing, keeps the stores its layout names and removes the others, and a page holding an
 *  earlier version closes its connection as soon as another page upgrades, so a page doesn't wait on another. */
const VERSION = 7;

/** Returns the name of the database of the actuality `actualityId` names. */
export const databaseOf = (actualityId: string): string => `${DB_PREFIX}${actualityId}`;

/** Returns the id of the actuality whose database `name` names. */
export function actualityOfDatabase(name: string): string {
	if (!name.startsWith(DB_PREFIX)) throw new Error(`the database ${name} isn't an actuality's: an actuality's database is named ${DB_PREFIX} and its id`);
	return name.slice(DB_PREFIX.length);
}

/** The warning reported when a cache written in another shape is cleared. */
export const cacheFormatClearedWarning = (writtenIn: string): string =>
	`the cache on this device was written in the format ${writtenIn}, and this build reads ${CACHE_SHAPE}, so the cache is cleared`;

/** Returns the names of the databases this device holds, one per actuality. */
export const heldDatabaseNames = async (): Promise<string[]> =>
	typeof indexedDB === "undefined" ? [] : (await indexedDB.databases()).flatMap(({ name }) => (name?.startsWith(DB_PREFIX) ? [name] : []));

/** Resolves a request's result, or rejects with its error. */
export const done = <T>(req: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});

/** The page's one connection to each database, which every bundle on the page shares. */
export type TDeviceConnections = { opened: Map<string, Promise<IDBDatabase | null>>; report: TDeviceReport };

/** Returns the store of an upgrade's database that `name` names, created where the database lacks it. */
type TUpgradedStore = (name: string, options?: IDBObjectStoreParameters) => IDBObjectStore;

/** The stores of a database: its version, what an upgrade to that version creates or keeps, and what is done with an opened database before the page uses it. */
export type TDatabaseLayout = {
	readonly version: number;
	readonly create: (store: TUpgradedStore) => void;
	readonly opened: (db: IDBDatabase, report: TDeviceReport) => Promise<void>;
};

/** The stores of one actuality's database. */
const CACHE_LAYOUT: TDatabaseLayout = {
	version: VERSION,
	create: (store) => {
		const quads = store(DEVICE_STORES.QUADS, { autoIncrement: true });
		const index = (indexName: string, keyPath: string): void => {
			if (!quads.indexNames.contains(indexName)) quads.createIndex(indexName, keyPath, { unique: false });
		};
		index(QUAD_INDEX.SPG, "spg");
		index(QUAD_INDEX.SUBJECT, "subject");
		index(QUAD_INDEX.NAMED_GRAPH, "namedGraph");
		index(QUAD_INDEX.OBJECT, "object");
		index(QUAD_INDEX.TIME, "timestamp");
		store(DEVICE_STORES.META);
	},
	opened: clearIfIncompatible,
};

function openDb(name: string, connections: TDeviceConnections, layout: TDatabaseLayout): Promise<IDBDatabase | null> {
	const opened = connections.opened.get(name);
	if (opened) return opened;
	const opening = new Promise<IDBDatabase | null>((resolve) => {
		if (typeof indexedDB === "undefined") return resolve(null);
		const req = indexedDB.open(name, layout.version);
		// A version that adds a store or an index creates what is missing and keeps what a reader holds. A store that the layout doesn't name is one nothing reads, so it is removed with what it holds.
		req.onupgradeneeded = () => {
			const db = req.result;
			const tx = req.transaction;
			if (tx === null)
				throw new Error(`the upgrade of the IndexedDB database ${name} has no transaction, though IndexedDB provides one for every upgrade. Open the database again.`);
			const named = new Set<string>();
			layout.create((storeName, options) => {
				named.add(storeName);
				return db.objectStoreNames.contains(storeName) ? tx.objectStore(storeName) : db.createObjectStore(storeName, options);
			});
			for (const storeName of [...db.objectStoreNames]) if (!named.has(storeName)) db.deleteObjectStore(storeName);
		};
		// Another page of this origin is upgrading: this connection closes at once so it isn't the reason that page waits.
		req.onblocked = () => connections.report.warn("another page of this origin has an earlier version of the device's database open, and this page waits for it to close");
		req.onsuccess = () => {
			const db = req.result;
			db.onversionchange = () => {
				db.close();
				connections.opened.delete(name);
			};
			void layout.opened(db, connections.report).then(() => resolve(db));
		};
		req.onerror = () => {
			resolve(null);
			connections.report.failure("the browser's database on this device didn't open, so the page keeps nothing in it between visits", req.error);
		};
	});
	connections.opened.set(name, opening);
	return opening;
}

/** Deletes the database `name` names, with everything it holds. The page's connection to it closes first, and the page doesn't
 *  open it again: a read that began before the deletion reads nothing, where opening the database would create it anew. */
export async function deleteDeviceDatabase(name: string, connections: TDeviceConnections): Promise<void> {
	const opened = await connections.opened.get(name);
	opened?.close();
	connections.opened.set(name, Promise.resolve(null));
	const deletion = indexedDB.deleteDatabase(name);
	deletion.onblocked = () => connections.report.warn("another page of this origin has the database open that this page deletes, and this page waits for it to close");
	await done(deletion).catch((err: unknown) => {
		connections.opened.delete(name);
		throw err;
	});
}

/** Clears what was cached under a different shape, and records the shape this build reads. The shape is read first, and the
 *  read and the clear each commit as they issue their requests, as every transaction here does. The database opens once the
 *  read ends and the clear is issued: the browser starts a later transaction over the same stores only after the clear ends. */
function clearIfIncompatible(db: IDBDatabase, report: TDeviceReport): Promise<void> {
	return new Promise((resolve) => {
		const read = db.transaction(DEVICE_STORES.META);
		const found = read.objectStore(DEVICE_STORES.META).get(META_KEY.SHAPE);
		read.commit();
		found.onerror = () => resolve();
		found.onsuccess = () => {
			if (found.result === CACHE_SHAPE) return resolve();
			if (found.result !== undefined) report.warn(cacheFormatClearedWarning(String(found.result)));
			const tx = db.transaction([DEVICE_STORES.META, DEVICE_STORES.QUADS], "readwrite");
			tx.objectStore(DEVICE_STORES.QUADS).clear();
			tx.objectStore(DEVICE_STORES.META).clear();
			tx.objectStore(DEVICE_STORES.META).put(CACHE_SHAPE, META_KEY.SHAPE);
			tx.commit();
			resolve();
		};
	});
}

/** Returns the database `name` names, of an actuality's stores unless `layout` states others, opened once through `connections`. A read or a write issues each of its requests in
 *  the task that opens its transaction and commits it there, so the browser ends the transaction without waiting for the page
 *  to take each result. Chromium aborts a transaction that waits on a page busy for 60 s while another transaction waits on
 *  it. */
export function deviceDatabase(name: string, connections: TDeviceConnections, layout: TDatabaseLayout = CACHE_LAYOUT): TDeviceDatabase {
	/** Runs `fn` in a transaction over `stores` and commits the requests it issues, and resolves with its result once the
	 *  transaction commits, or rejects with why it aborted; resolves undefined without IndexedDB. */
	const within = async <T>(mode: IDBTransactionMode, stores: string[], fn: (tx: IDBTransaction) => T | Promise<T>): Promise<T | undefined> => {
		const db = await openDb(name, connections, layout);
		if (db === null) return undefined;
		const tx = db.transaction(stores, mode);
		const committed = new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onabort = () => reject(tx.error);
		});
		const issued = (async () => fn(tx))();
		tx.commit();
		// Awaited together, so the abort that follows a failure of `fn` doesn't reject a second time, unhandled.
		const [result] = await Promise.all([issued, committed]);
		return result;
	};
	return { name, within };
}

/** The site's registry and the clearing of what is cached, in one actuality's database. `wrote` calls the page's readers
 *  on each change of the device. */
export class IndexedDbDeviceStore implements TDeviceStore {
	constructor(
		private readonly database: TDeviceDatabase,
		private readonly wrote: () => void,
	) {}

	async registry(): Promise<TStoredRegistry | undefined> {
		const found = await this.database.within("readonly", [DEVICE_STORES.META], (tx) => done(tx.objectStore(DEVICE_STORES.META).get(META_KEY.REGISTRY)));
		return found === undefined ? undefined : StoredRegistrySchema.parse(found);
	}

	async setRegistry(response: unknown): Promise<void> {
		const cached: TStoredRegistry = { savedAt: Date.now(), response };
		await this.database.within("readwrite", [DEVICE_STORES.META], (tx) => tx.objectStore(DEVICE_STORES.META).put(cached, META_KEY.REGISTRY));
		this.wrote();
	}

	async clear(): Promise<void> {
		await this.database.within("readwrite", [DEVICE_STORES.META, DEVICE_STORES.QUADS], (tx) => {
			tx.objectStore(DEVICE_STORES.META).clear();
			tx.objectStore(DEVICE_STORES.QUADS).clear();
		});
		this.wrote();
	}
}

/** The same store in memory: what a report reads, and what the unit tests install. */
export class MemoryDeviceStore implements TDeviceStore {
	#registry: TStoredRegistry | undefined;

	constructor(private readonly wrote: () => void) {}

	registry(): Promise<TStoredRegistry | undefined> {
		return Promise.resolve(this.#registry);
	}

	setRegistry(response: unknown): Promise<void> {
		this.#registry = { savedAt: Date.now(), response };
		this.wrote();
		return Promise.resolve();
	}

	clear(): Promise<void> {
		this.#registry = undefined;
		this.wrote();
		return Promise.resolve();
	}
}
