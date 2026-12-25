/** The page's query, as the route states it: what the index and the actions bar read, the refusal of a type actuality doesn't hold, and the access level the
 *  page's reads select records at. */
import { pageConcern } from "../../domains/concern-targets.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import type { TAccessQueryLevel, TViewQuery } from "../domains/view-query.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { queryOf, typeNotHeldRefusal } from "../derivations/view-query.js";
import { readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { pageHolds, pageProvesDelegation } from "./authority-controller.js";
import { HISTORY, hrefWith, navigate, route } from "./route-controller.js";

/** Returns the query the route states. A render that reads it draws again as the route changes. */
export const viewQuery = (): TViewQuery => queryOf(route());

/** Returns the page's refusal of an address that names `label`, where actuality holds the types `held`: the index of each to a page
 *  whose key proves a delegation or that holds a read, and the refusal of a caller without proof to any other page. */
export function typeNotHeld(label: string, held: readonly string[]): TPageRefusal {
	const addresses = held.map((type) => ({
		label: type,
		href: hrefWith({ label: type, sort: null, group: null, offset: 0, layout: null }),
		concern: pageConcern("query-held-type", type),
	}));
	return typeNotHeldRefusal(label, addresses, pageProvesDelegation() || readCeilingOf(pageHolds()) !== undefined);
}

/** Returns the page's access level, as its route states it, which each read and write of a record carries. The route is the level's one
 *  statement: a reader's choice writes it (`selectAccessLevel`), and each read a view shows follows it (`AccessLevelController`). A page without
 *  a window, a test under Node, reads at every level. */
export function appAccessLevel(): TAccessQueryLevel {
	return typeof window === "undefined" ? AccessQuery.all : route().access;
}

// C-DECISION: a choice of a level adds a history entry, so Back returns to the page at the level it was read at before.
/** Chooses the level the page's reads select records at, reading the query from its first page. */
export const selectAccessLevel = (access: TAccessQueryLevel): void => navigate({ access, offset: 0 }, { history: HISTORY.push });
