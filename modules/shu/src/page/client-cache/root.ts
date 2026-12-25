/**
 * The client cache's composition root: the page's one connection to each device database, the device's store and graph
 * of each actuality, the readers told of a write to the device, the actuality feature the page reads, and the readings of
 * actuality the views share. Each is held on the page by key, so every bundle on the page shares it.
 */
import { machine, type Machine } from "@haibun/core/lib/machines/machine.js";
import { pagePinned } from "../adapters/page-held.js";
import { pageHydration, pageLog } from "../root.js";
import {
	databaseOf,
	deleteDeviceDatabase,
	deviceDatabase,
	heldDatabaseNames,
	IndexedDbDeviceStore,
	MemoryDeviceStore,
	type TDatabaseLayout,
	type TDeviceConnections,
} from "./adapters/device-store.js";
import { IndexedDbQuads } from "./adapters/quad-store.js";
import { indexedDbSummary, type TIdbDatabaseSummary } from "./adapters/idb-summary.js";
import { INITIAL_ACTUALITY_FEATURES, actualityFeaturesTransition, type TActualityFeaturesEvent, type TActualityFeaturesState } from "./machines/actuality-features.js";
import { GRAPH_BOUND, type TCachedGraph, type TDeviceDatabase, type TDeviceQuads, type TDeviceReport, type TDeviceStore, type TActualityRegistry } from "./ports.js";

export { CACHE_SHAPE } from "./ports.js";
export { actualityOfDatabase } from "./adapters/device-store.js";
import type { TGraphActualitySource } from "./pipelines/actuality-sources.js";

/** The source the device reports under. */
const DEVICE_STORE = "device-store";
/** The source a reading of actuality reports under. */
const ACTUALITY_SOURCE = "actuality-source";

const CONNECTIONS_KEY = "__SHU_DEVICE_DB__";
const WRITE_LISTENERS_KEY = "__SHU_CLIENT_CACHE_WRITE_LISTENERS__";
const STORE_KEY = "__SHU_DEVICE_STORE__";
const ACTUALITY_FEATURES_KEY = "__SHU_READING_ACTUALITY_FEATURE__";
const ACTUALITY_REGISTRY_KEY = "__SHU_READINGS__";
const ACTUALITY_SOURCES_KEY = "__SHU_ACTUALITY_SOURCES__";
export const GRAPH_SLOT_KEY = "__SHU_CACHED_GRAPH_STORE__";

declare global {
	interface TShuPageValues {
		[CONNECTIONS_KEY]: TDeviceConnections;
		[WRITE_LISTENERS_KEY]: Set<() => void>;
		[STORE_KEY]: { store?: TDeviceStore };
		[ACTUALITY_FEATURES_KEY]: Machine<TActualityFeaturesState, TActualityFeaturesEvent>;
		[ACTUALITY_REGISTRY_KEY]: TActualityRegistry;
		[ACTUALITY_SOURCES_KEY]: Map<string, TGraphActualitySource>;
		[GRAPH_SLOT_KEY]: TGraphSlot;
	}
}

export const deviceReport: TDeviceReport = {
	warn: (message) => pageLog.report("warn", DEVICE_STORE, message),
	failure: (message, err) => pageLog.failure(DEVICE_STORE, message, err),
};
/** Reports a reading of actuality that failed. */
export const actualityReport = (message: string, err: unknown): void => pageLog.failure(ACTUALITY_SOURCE, message, err);
const connections = (): TDeviceConnections => pagePinned(CONNECTIONS_KEY, () => ({ opened: new Map(), report: deviceReport }));

/** The name of the database of the actuality the page reads. */
export const servedDatabase = (): string => databaseOf(pageHydration().actualityId());

/** The names of the databases this device holds, one per actuality. */
export const heldDatabases = (): Promise<string[]> => heldDatabaseNames();

/** The database `name` names, of an actuality's stores unless `layout` states others. */
export const databaseNamed = (name: string, layout?: TDatabaseLayout): TDeviceDatabase => deviceDatabase(name, connections(), layout);

/** The readers told of each write to the device. */
const deviceWrites = (): Set<() => void> => pagePinned(WRITE_LISTENERS_KEY, () => new Set());

/** Adds a reader of each write to the device, and returns its removal. A write is sent without waiting on it, so a view
 *  that read the device only at its own write would report an older state than the device holds. */
export function followDeviceWrites(fn: () => void): () => void {
	deviceWrites().add(fn);
	return () => deviceWrites().delete(fn);
}

const wrote = (): void => {
	for (const fn of deviceWrites()) fn();
};

/** Deletes the database `name` names, and calls the page's readers of the device. */
export async function deleteDatabase(name: string): Promise<void> {
	await deleteDeviceDatabase(name, connections());
	wrote();
}

/** The device's store a report or a test installs, else the one the page makes of the actuality it reads. */
const storeSlot = () => pagePinned(STORE_KEY, () => ({}));

/** The device's store of the actuality the page reads. */
export function pageDeviceStore(): TDeviceStore {
	const slot = storeSlot();
	if (slot.store === undefined) slot.store = new IndexedDbDeviceStore(databaseNamed(servedDatabase()), wrote);
	return slot.store;
}

/** Installs `store` as the device's store of the actuality the page reads. */
export function installDeviceStore(store: TDeviceStore): TDeviceStore {
	storeSlot().store = store;
	return store;
}

/** Installs a device store held in memory, which a report reads, since every report shares one origin. */
export const installMemoryDeviceStore = (): TDeviceStore => installDeviceStore(new MemoryDeviceStore(wrote));

/** The device's quads of the actuality `database` names. */
export const deviceQuads = (database: string): TDeviceQuads => new IndexedDbQuads(databaseNamed(database), GRAPH_BOUND);

/** The graph a report installs, which holds what it carries; the device's graph of the actuality the page serves; and the
 *  graph of another actuality the device holds, while a reader reads it. */
type TGraphSlot = { installed?: TCachedGraph; served?: TCachedGraph; reading?: TCachedGraph };

/** The graphs the page reads. */
export const graphSlot = (): TGraphSlot => pagePinned(GRAPH_SLOT_KEY, () => ({}));

/** What IndexedDB holds for this origin: each database, its stores and their counts. */
export const deviceSummary = (): Promise<TIdbDatabaseSummary[]> => indexedDbSummary();

/** The actuality feature the page reads. */
export const pageActualityFeatures = (): Machine<TActualityFeaturesState, TActualityFeaturesEvent> =>
	pagePinned(ACTUALITY_FEATURES_KEY, () => machine(INITIAL_ACTUALITY_FEATURES, actualityFeaturesTransition));

/** The readings of actuality the views share. */
export const actualityRegistry = (): TActualityRegistry => pagePinned(ACTUALITY_REGISTRY_KEY, () => ({ reading: new Set(), made: new Set(), at: undefined, span: {} }));

/** The readings made, by their level and whether they read substeps. Ending the page stops each. */
export const graphActualitySources = (): Map<string, TGraphActualitySource> =>
	pagePinned(
		ACTUALITY_SOURCES_KEY,
		() => new Map(),
		(held) => {
			for (const source of held.values()) source.close();
		},
	);
