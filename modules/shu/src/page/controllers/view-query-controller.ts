/**
 * The page's view query, as views read and set it: the signals of the store the page holds, the hash a change writes, and
 * the access level the address states.
 */
import { pageConcern } from "../../domains/concern-targets.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { ViewQuerySchema, QUERY_PARAMS, type TAccessQueryLevel, type TViewQuery } from "../domains/view-query.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { parseViewQuery, queryParams, serializeViewQuery, typeNotHeldRefusal } from "../derivations/view-query.js";
import { readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { pageHolds, pageProvesDelegation } from "./authority-controller.js";
import * as Address from "../derivations/address.js";
import { Signal } from "@lit-labs/signals";
import { pagePinned } from "../root.js";
import * as PageHash from "./hash-controller.js";
import type { THashWrite } from "../pipelines/page-hash.js";

const VIEW_QUERY_KEY = "__SHU_VIEW_QUERY__";

declare global {
	interface TShuPageValues {
		[VIEW_QUERY_KEY]: TViewQueryStore;
	}
}

/** The view query's signals: one for each query param. */
type TViewQueryStore = { [K in keyof TViewQuery]: Signal.State<TViewQuery[K]> };

/** Returns the view query's signals, which the page holds once, so every importer on the page reads one instance. */
const store = (): TViewQueryStore =>
	pagePinned(VIEW_QUERY_KEY, () => {
		const d = ViewQuerySchema.parse({});
		return Object.fromEntries(QUERY_PARAMS.map((param) => [param, new Signal.State(d[param])])) as TViewQueryStore;
	});

/** Returns the page's refusal of an address that names `label`, where actuality holds the types `held`: the index of each to a page
 *  whose key proves a delegation or that holds a read, and the refusal of a caller without proof to any other page. */
export function typeNotHeld(label: string, held: readonly string[]): TPageRefusal {
	const addresses = held.map((type) => ({
		label: type,
		href: viewQuery.hashWith({ label: type, sort: null, group: null, offset: 0, layout: null }),
		concern: pageConcern("query-held-type", type),
	}));
	return typeNotHeldRefusal(label, addresses, pageProvesDelegation() || readCeilingOf(pageHolds()) !== undefined);
}

function snapshot(): TViewQuery {
	const s = store();
	return Object.fromEntries(QUERY_PARAMS.map((param) => [param, s[param].get()])) as TViewQuery;
}

function assign(q: TViewQuery): void {
	const s = store();
	for (const param of QUERY_PARAMS) (s[param] as Signal.State<TViewQuery[typeof param]>).set(q[param]);
}

/** Returns the current hash with its query params replaced by `next`'s. The pane and affordance params stay. */
function mergedHash(next: TViewQuery): string {
	const merged = Address.hashParams(PageHash.getHash());
	for (const k of QUERY_PARAMS) merged.delete(k);
	for (const [k, v] of queryParams(next)) merged.append(k, v);
	return merged.toString() ? Address.hashOf(Address.panesLast(merged)) : "";
}

/** Returns the query the page's hash states with `patch` applied, whether or not a view has read that hash into the store. */
const changed = (patch: Partial<TViewQuery>): TViewQuery => ViewQuerySchema.parse({ ...parseViewQuery(PageHash.getHash()), ...patch });

export const viewQuery = {
	/** The signal set, read `viewQuery.signals.q.get()` inside a render() to subscribe reactively. */
	get signals(): TViewQueryStore {
		return store();
	},

	/** Non-reactive snapshot of the current query (for dispatch/serialize/compare). */
	get current(): TViewQuery {
		return snapshot();
	},

	/** Whether `hash` states the query the store holds, so an arrival that changes only the panes doesn't read the query again. */
	holds(hash: string): boolean {
		return serializeViewQuery(parseViewQuery(hash)) === serializeViewQuery(snapshot());
	},

	/** Read the URL hash into the store (boot + back/forward). Fail-fast on a malformed param.
	 * `open=` arrivals never reach here: view-hash canonicalizes them into col= entries at its ingress. */
	hydrate(hash: string = PageHash.getHash()): void {
		assign(parseViewQuery(hash));
	},

	/** Validates and applies a partial change of the query the page's hash states, and writes the merged hash through the history `write` states,
	 *  keeping the pane and affordance params. Each view that follows the hash is called. */
	set(patch: Partial<TViewQuery>, write: THashWrite): void {
		const next = changed(patch);
		assign(next);
		PageHash.changeHash(mergedHash(next), write);
	},

	/** Returns the hash a partial change states, with the pane and affordance params kept, without applying it. */
	hashWith(patch: Partial<TViewQuery>): string {
		return mergedHash(changed(patch));
	},
};

/** Returns the page's access level, as its hash states it, which each read and write of a record carries. The hash is the level's one
 *  statement: a reader's choice writes it (`selectAccessLevel`), and each read a view shows follows it (`AccessLevelController`). A page without
 *  a window, a test under Node, reads at every level. */
export function appAccessLevel(): TAccessQueryLevel {
	return typeof window === "undefined" ? AccessQuery.all : parseViewQuery(PageHash.getHash()).access;
}

// C-DECISION: a choice of a level adds a history entry, so Back returns to the page at the level it was read at before.
/** Chooses the level the page's reads select records at, reading the query from its first page. */
export const selectAccessLevel = (access: TAccessQueryLevel): void => PageHash.changeHash(viewQuery.hashWith({ access, offset: 0 }), PageHash.HASH_WRITE.navigation);
