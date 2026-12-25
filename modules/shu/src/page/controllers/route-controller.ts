/** The page's route (`page/pipelines/route.ts`), as a view reads, follows and changes it. A render that reads the route draws again as it changes. */
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { pageOffline, routeScope } from "../root.js";
import * as Route from "../pipelines/route.js";
import { patched, routeHash } from "../derivations/address.js";
import type { THistory, TRoutePatch, TRouteState } from "../domains/route.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TNamedByAddress } from "../../domains/hydration.js";

export { HISTORY } from "../domains/route.js";

/** Returns the cell that holds the route, for a view that reads or acts at each change of what it shows of it (`SignalController`). */
export const routeCell = (): ICell<TRouteState> => Route.following(routeScope()).route;

/** Returns the route. */
export const route = (): TRouteState => routeCell().get();

/** Changes the route by `patch`, in a new entry of the browser's history or in place of the current one. A null value leaves its parameter out. */
export const navigate = (patch: TRoutePatch, how: { history: THistory }): void => Route.navigate(routeScope(), patch, how);

/** Opens the page's route as the page starts, where the address it was served at names `named`. Returns whether the reader's address states what to show. */
export const openRoute = (named: TNamedByAddress | undefined): boolean => Route.openRoute(routeScope(), named);

/** Returns the hash that states the route changed by `patch`, which a link to the page's state with that change names. */
export const hrefWith = (patch: TRoutePatch): string => routeHash(patched(route(), patch));

/** Whether the route states a parameter, by which a page without one shows what it opens at. */
export const statesRoute = (): boolean => routeHash(route()) !== routeHash({});

/** The page's refusal of the address it arrived at, or null. */
export const addressRefusal = (): ICell<TPageRefusal | null> => Route.following(routeScope()).refused;

/** Returns the origin of the site that served the page. */
export const pageOrigin = (): string => routeScope().address.origin();

/** Returns the page's address without the hash, which an embedded body's `<base>` resolves against, or undefined for a page that carries a record of actuality,
 *  which a site doesn't serve. A render that reads it draws again as the route changes, since the path follows the route. */
export function pageAddress(): string | undefined {
	route();
	if (pageOffline()) return undefined;
	const { address } = routeScope();
	const { pathname, search } = address.at();
	return `${address.origin()}${pathname}${search}`;
}
