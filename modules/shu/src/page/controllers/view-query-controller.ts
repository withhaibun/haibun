/**
 * The page's view query, as views read and set it: the signals of the store the page holds, the hash a change writes, and
 * the access level the address states.
 */
import { pageConcern } from "../../domains/concern-targets.js";
import { AccessQuery, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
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
type TViewQueryStore = {
	label: Signal.State<string | null>;
	q: Signal.State<string | null>;
	sort: Signal.State<string | null>;
	order: Signal.State<"asc" | "desc">;
	offset: Signal.State<number>;
	access: Signal.State<TAccessQueryLevel>;
	x: Signal.State<string | null>;
	layout: Signal.State<TIndexLayout | null>;
};

/** Returns the view query's signals, which the page holds once, so every importer on the page reads one instance. */
const store = (): TViewQueryStore =>
	pagePinned(VIEW_QUERY_KEY, () => {
		const d = ViewQuerySchema.parse({});
		return {
			label: new Signal.State(d.label),
			q: new Signal.State(d.q),
			sort: new Signal.State(d.sort),
			order: new Signal.State(d.order),
			offset: new Signal.State(d.offset),
			access: new Signal.State<TAccessQueryLevel>(d.access),
			x: new Signal.State(d.x),
			layout: new Signal.State<TIndexLayout | null>(d.layout),
		};
	});

/** Returns the page's refusal of an address that names `label`, where actuality holds the types `held`: the index of each to a page
 *  whose key proves a delegation or that holds a read, and the refusal of a caller without proof to any other page. */
export function typeNotHeld(label: string, held: readonly string[]): TPageRefusal {
	const addresses = held.map((type) => ({
		label: type,
		href: viewQuery.hashWith({ label: type, sort: null, offset: 0, layout: null }),
		concern: pageConcern("query-held-type", type),
	}));
	return typeNotHeldRefusal(label, addresses, pageProvesDelegation() || readCeilingOf(pageHolds()) !== undefined);
}

function snapshot(): TViewQuery {
	const s = store();
	return { label: s.label.get(), q: s.q.get(), sort: s.sort.get(), order: s.order.get(), offset: s.offset.get(), access: s.access.get(), x: s.x.get(), layout: s.layout.get() };
}

function assign(q: TViewQuery): void {
	const s = store();
	s.label.set(q.label);
	s.q.set(q.q);
	s.sort.set(q.sort);
	s.order.set(q.order);
	s.offset.set(q.offset);
	s.access.set(q.access);
	s.x.set(q.x);
	s.layout.set(q.layout);
}

/** Returns the current hash with its query params replaced by `next`'s. The pane and affordance params stay. */
function mergedHash(next: TViewQuery): string {
	const merged = Address.hashParams(PageHash.getHash());
	for (const k of QUERY_PARAMS) merged.delete(k);
	for (const [k, v] of queryParams(next)) merged.append(k, v);
	return merged.toString() ? Address.hashOf(Address.panesLast(merged)) : "";
}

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

	/** Validates and applies a partial change, and writes the merged hash through the history `write` states, keeping the pane
	 *  and affordance params. */
	set(patch: Partial<TViewQuery>, write: THashWrite): void {
		const next = ViewQuerySchema.parse({ ...snapshot(), ...patch });
		assign(next);
		PageHash.writeHash(mergedHash(next), write);
	},

	/** Returns the hash a partial change states, with the pane and affordance params kept, without applying it. */
	hashWith(patch: Partial<TViewQuery>): string {
		return mergedHash(ViewQuerySchema.parse({ ...snapshot(), ...patch }));
	},
};

/** Returns the page's access level, as its address states it, which each read and write of a record carries. A view's change
 *  of the level writes the address, so the level and the view query read one value. A page without a window, a test under
 *  Node, reads at every level. */
export function appAccessLevel(): TAccessQueryLevel {
	return typeof window === "undefined" ? AccessQuery.all : parseViewQuery(window.location.hash).access;
}
