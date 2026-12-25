/**
 * The page's route, which every view follows as one state. An arrival at an address, by a link, an edited address, Back or Forward, reads the route from the
 * address, and a change a view makes writes the address once and then the state, so a view never reads the address, and a change of several parameters is
 * one entry of the history and one change of the state.
 *
 *   the browser's address ──arrival──► the route ──► every view
 *            ▲                             ▲
 *            └────────── navigate ─────────┴── a view
 */
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { lineOfFragment } from "@haibun/core/lib/domains/source-link.js";
import { pageConcern } from "../../domains/concern-targets.js";
import type { TNamedByAddress } from "../../domains/hydration.js";
import { arrivedAt, atLine, patched, routeHash, statedBy, statedByQuery } from "../derivations/address.js";
import { paneIdOfEntry } from "../derivations/pane-kinds.js";
import { OPEN_ADDRESS, type TPageRefusal } from "../domains/refusal.js";
import { COLUMN_PARAM, HISTORY, INITIAL_ROUTE, type THistory, type TRoutePatch, type TRouteState } from "../domains/route.js";
import type { TBrowserAddress } from "../ports.js";

/** The pane the address the page was served at names, that address's path, and the path of the application's root. */
type TServedAt = { pane: string; path: string; root: string };

/** What the page holds of its route beside the state: what the address it was served at names, and the call that stops following arrivals, undefined until the
 *  first use of the route. */
export type TRouteHeld = { served: TServedAt | undefined; stop: (() => void) | undefined };

/** What the route's pipeline reads and writes: the browser's address, the route's state, the page's refusal of the address it arrived at, and what the page
 *  holds of its route. */
export type TRouteScope = { address: TBrowserAddress; route: ICell<TRouteState>; refused: ICell<TPageRefusal | null>; held: TRouteHeld };

/** The cause a page states for an address that states `parameters` with text that isn't a value of theirs. */
export const malformedCause = (parameters: readonly string[]): string =>
	`The address states a value that ${parameters.join(", ")} ${parameters.length === 1 ? "doesn't" : "don't"} take, so the page doesn't show it.`;

// C-DECISION: an address with a malformed parameter is refused whole, and the page keeps the route it showed, since a page that showed the rest would show a
// reader something other than the link they were given, such as records of every access level in place of one. The refusal links the address without
// the parameters it refuses, and the address stays as the reader wrote it.
const malformedRefusal = (malformed: readonly string[], rest: TRouteState): TPageRefusal => ({
	error: malformedCause(malformed),
	remedy: { do: OPEN_ADDRESS, addresses: [{ label: "Open the rest of the address", href: routeHash(rest), concern: pageConcern("address-rest") }] },
});

/** Returns the address that states `route`: its hash, on the path the page is served at. A page served at the address a record names is at that address while it
 *  shows the record, and at the application's root otherwise. */
function addressOf({ held: { served } }: TRouteScope, route: TRouteState): string {
	const hash = routeHash(route);
	if (served === undefined) return hash;
	return `${route[COLUMN_PARAM].some((entry) => paneIdOfEntry(entry) === served.pane) ? served.path : served.root}${hash}`;
}

/** Sets the route's state where `route` states another, so a view isn't told of an address that states what it shows. */
function settle({ route: held, refused }: TRouteScope, route: TRouteState): void {
	refused.set(null);
	if (routeHash(route) !== routeHash(held.get())) held.set(route);
}

/** Reads the route of the address the page arrived at, and writes the address in its canonical form in place of the arrival's. An address without a hash states
 *  no parameter, and stays as it is. */
function arrive(scope: TRouteScope): void {
	const { address, route, refused } = scope;
	const at = address.at();
	const arrival = arrivedAt(route.get(), at.hash);
	if (arrival === undefined) return;
	if (arrival.malformed.length > 0) return refused.set(malformedRefusal(arrival.malformed, arrival.route));
	const canonical = addressOf(scope, arrival.route);
	if (at.hash !== "" && new URL(canonical, at).href !== at.href) address.replace(canonical);
	settle(scope, arrival.route);
}

/** Follows the page's arrivals from the first use of its route. The state's cell outlasts a page, so a new page starts from the route of an address that states
 *  no parameter. */
export function following(scope: TRouteScope): TRouteScope {
	const { address, route, held } = scope;
	if (held.stop !== undefined) return scope;
	held.stop = address.onArrival(() => arrive(scope));
	route.set(INITIAL_ROUTE);
	arrive(scope);
	return scope;
}

/** Changes the route by `patch`: writes the address once, in a new entry of the history or in place of the current entry, and then sets the state. A patch that
 *  leaves the route as it is writes nothing, except over an address the page refused. */
export function navigate(scope: TRouteScope, patch: TRoutePatch, { history }: { history: THistory }): void {
	const { address, route, refused } = following(scope);
	const next = patched(route.get(), patch);
	if (routeHash(next) === routeHash(route.get()) && refused.get() === null) return;
	if (history === HISTORY.push) address.push(addressOf(scope, next), null);
	else address.replace(addressOf(scope, next));
	settle(scope, next);
}

/** Opens the route of a page as it starts. An address without a route opens at what the address the page was served at names (`named`), at the line its
 *  fragment names, or at the parameters its query states. Returns whether the reader's address states what to show, by its hash or by what it names. */
export function openRoute(scope: TRouteScope, named: TNamedByAddress | undefined): boolean {
	const { address, refused, held } = scope;
	const at = address.at();
	const line = lineOfFragment(at.hash);
	const states = at.hash.length > 1 && line === undefined;
	const { patch, malformed } = named === undefined ? statedByQuery(at.search) : statedBy(named.hash);
	if (named !== undefined) {
		const [entry] = patch[COLUMN_PARAM] ?? [];
		if (entry === undefined) throw new Error(`the page was served at an address that names ${named.hash}, which names no pane`);
		held.served = { pane: paneIdOfEntry(entry), path: at.pathname, root: new URL(named.root, at).pathname };
		if (line !== undefined) patch[COLUMN_PARAM] = [atLine(entry, line)];
	}
	following(scope);
	if (states) return true;
	if (malformed.length === 0) navigate(scope, patch, { history: HISTORY.replace });
	else refused.set(malformedRefusal(malformed, patched(INITIAL_ROUTE, patch)));
	return named !== undefined;
}
