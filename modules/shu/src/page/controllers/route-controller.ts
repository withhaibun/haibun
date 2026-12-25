/** The page's route (`page/pipelines/route.ts`), as a view reads, follows and changes it. A render that reads the route draws again as it changes. */
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { pageBrowserAddress, pageOffline, pagePinned, pageRoute, panesHeld, returnedPlaces } from "../root.js";
import { PageRoute, type TDeclaredNames } from "../pipelines/route.js";
import { EntryPlaces } from "../pipelines/entry-places.js";
import { NO_PLACES } from "../domains/entry-places.js";
import { patched, routeHash } from "../derivations/address.js";
import type { THistory, TRoutePatch, TRouteState } from "../domains/route.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TNamedByAddress } from "../../domains/hydration.js";

import { followCatalog, hasCatalog, undeclaredIn } from "./catalog-controller.js";

export { HISTORY } from "../domains/route.js";

const ROUTE_KEY = "__SHU_ROUTE__";
const ENTRY_PLACES_KEY = "__SHU_ENTRY_PLACES__";
declare global {
	interface TShuPageValues {
		[ROUTE_KEY]: PageRoute;
		[ENTRY_PLACES_KEY]: EntryPlaces;
	}
}

/** Returns where the reader was at each entry of the page's history, which the panes on the page's strip state. */
const pagePlaces = (): EntryPlaces =>
	pagePinned(
		ENTRY_PLACES_KEY,
		() => new EntryPlaces({ address: pageBrowserAddress(), returned: returnedPlaces, shown: () => panesHeld().strip?.places() ?? NO_PLACES }),
		(places) => places.stop(),
	);

/** The names the page's catalog declares. A page that holds none, such as one that carries a record without the site's registry, checks none. */
const DECLARED_NAMES: TDeclaredNames = { undeclaredIn: (route) => (hasCatalog() ? undeclaredIn(route) : []), follow: followCatalog };

/** Returns the page's route, which follows the address from its first use until the page ends. */
const followed = (): PageRoute =>
	pagePinned(
		ROUTE_KEY,
		() => new PageRoute({ address: pageBrowserAddress(), places: pagePlaces(), state: pageRoute, declared: DECLARED_NAMES }),
		(held) => held.stop(),
	).follow();

/** Returns the cell that holds the route, for a view that reads or acts at each change of what it shows of it (`SignalController`). */
export const routeCell = (): ICell<TRouteState> => followed().state;

/** Returns the route. */
export const route = (): TRouteState => routeCell().get();

/** Changes the route by `patch`, in a new entry of the browser's history or in place of the current one. A null value leaves its parameter out. */
export const navigate = (patch: TRoutePatch, how: { history: THistory }): void => followed().navigate(patch, how);

/** Opens the page's route as the page starts, where the address it was served at names `named`. Returns whether the reader's address states what to show. */
export const openRoute = (named: TNamedByAddress | undefined): boolean => followed().open(named);

/** Returns the hash that states the route changed by `patch`, which a link to the page's state with that change names. */
export const hrefWith = (patch: TRoutePatch): string => routeHash(patched(route(), patch));

/** Whether the route states a parameter, by which a page without one shows what it opens at. */
export const statesRoute = (): boolean => routeHash(route()) !== routeHash({});

/** The page's refusal of the address it arrived at, or null. */
export const addressRefusal = (): ICell<TPageRefusal | null> => followed().refused;

/** Returns the origin of the site that served the page. */
export const pageOrigin = (): string => pageBrowserAddress().origin();

/** Returns the page's address without the hash, which an embedded body's `<base>` resolves against, or undefined for a page that carries a record of actuality,
 *  which a site doesn't serve. A render that reads it draws again as the route changes, since the path follows the route. */
export function pageAddress(): string | undefined {
	route();
	if (pageOffline()) return undefined;
	const address = pageBrowserAddress();
	const { pathname, search } = address.at();
	return `${address.origin()}${pathname}${search}`;
}
