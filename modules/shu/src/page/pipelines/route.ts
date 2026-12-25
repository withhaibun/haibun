/**
 * The page's route, which every view follows as one state. An arrival at an address, by a link, an edited address, Back or Forward, reads the route from the
 * address, and a change a view makes writes the address once and then the state, so a view never reads the address, and a change of several parameters is
 * one entry of the history and one change of the state.
 *
 *   the browser's address ──arrival──► the route ──► every view
 *            ▲                             ▲
 *            └────────── navigate ─────────┴── a view
 */
import { Cell, type ICell } from "@haibun/core/lib/machines/cell.js";
import { lineOfFragment } from "@haibun/core/lib/domains/source-link.js";
import { pageConcern } from "../../domains/concern-targets.js";
import type { TNamedByAddress } from "../../domains/hydration.js";
import { arrivedAt, atLine, patched, routeHash, statedBy, statedByQuery } from "../derivations/address.js";
import { paneIdOfEntry } from "../derivations/pane-kinds.js";
import { OPEN_ADDRESS, type TPageRefusal } from "../domains/refusal.js";
import { COLUMN_PARAM, HISTORY, INITIAL_ROUTE, ROUTE_PARAMS, type THistory, type TRouteParam, type TRoutePatch, type TRouteState } from "../domains/route.js";
import type { TBrowserAddress } from "../ports.js";
import type { EntryPlaces } from "./entry-places.js";

/** What the route reads of the types the site declares: the parameters of a route that state a type or a field it doesn't declare, none while the page holds
 *  no declaration, and each change of what the page holds. */
export type TDeclaredNames = { undeclaredIn: (route: TRouteState) => TRouteParam[]; follow: (listener: () => void) => () => void };

/** What the route reads and writes: the browser's address, where the reader was at each entry of its history, the cell that holds the route's state, which
 *  outlasts a page, and the types the site declares. */
type TRoutePorts = { address: TBrowserAddress; places: Pick<EntryPlaces, "next" | "arrived">; state: ICell<TRouteState>; declared: TDeclaredNames };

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

/** The route of one page, which follows the address from `follow` until `stop`. */
export class PageRoute {
	/** What the page shows. */
	readonly state: ICell<TRouteState>;
	/** The page's refusal of the address it arrived at, or null. */
	readonly refused: ICell<TPageRefusal | null> = new Cell<TPageRefusal | null>(null);
	readonly #address: TBrowserAddress;
	readonly #places: TRoutePorts["places"];
	readonly #declared: TDeclaredNames;
	/** The pane the address the page was served at names, that address's path, and the path of the application's root. */
	#served: { pane: string; path: string; root: string } | undefined;
	#unfollow: (() => void) | undefined;

	constructor({ address, places, state, declared }: TRoutePorts) {
		this.#address = address;
		this.#declared = declared;
		this.#places = places;
		this.state = state;
	}

	/** Follows the page's arrivals from the first call, and returns the route. The state's cell outlasts a page, so a new page starts from the route of an
	 *  address that states no parameter. A view that the first call tells of the route reads the route here in turn. */
	follow(): this {
		if (this.#unfollow !== undefined) return this;
		const unfollows = [
			this.#address.onArrival(() => {
				this.#places.arrived();
				this.#arrive();
			}),
			this.#declared.follow(() => this.#checkNames()),
		];
		this.#unfollow = () => {
			for (const unfollow of unfollows) unfollow();
		};
		this.state.set(INITIAL_ROUTE);
		this.#arrive();
		return this;
	}

	/** Ends what the route follows, as the page ends. */
	stop(): void {
		this.#unfollow?.();
	}

	// C-DECISION: an address the page refused stays as the reader wrote it, with its refusal, until they arrive at another or a request of theirs adds an entry.
	// A change that replaces an entry sets the route alone meanwhile, since the page makes such changes of its own, as it puts back the panes of an earlier
	// visit while it opens, and a write of one would take the refusal from a reader before they read it.
	/** Changes the route by `patch`: writes the address once, in a new entry of the history or in place of the current entry, and then sets the state. A patch
	 *  that leaves the route as it is writes nothing, except the entry a request adds over an address the page refused. */
	navigate(patch: TRoutePatch, { history }: { history: THistory }): void {
		const next = patched(this.state.get(), patch);
		const refused = this.refused.get() !== null;
		const adds = history === HISTORY.push;
		if (routeHash(next) === routeHash(this.state.get()) && !(refused && adds)) return;
		if (adds) {
			this.#address.push(this.#addressOf(next), this.#places.next());
			this.refused.set(null);
		} else if (!refused) this.#address.replace(this.#addressOf(next));
		this.#show(next);
	}

	/** Opens the route as the page starts. An address without a route opens at what the address the page was served at names (`named`), at the line its fragment
	 *  names, or at the parameters its query states. Returns whether the reader's address states what to show, by its hash or by what it names. */
	open(named: TNamedByAddress | undefined): boolean {
		const at = this.#address.at();
		const line = lineOfFragment(at.hash);
		const { patch, malformed } = named === undefined ? statedByQuery(at.search) : statedBy(named.hash);
		const states = at.hash.length > 1 && line === undefined;
		if (named !== undefined) {
			const [entry] = patch[COLUMN_PARAM] ?? [];
			if (entry === undefined) throw new Error(`the page was served at an address that names ${named.hash}, which names no pane`);
			this.#served = { pane: paneIdOfEntry(entry), path: at.pathname, root: new URL(named.root, at).pathname };
			if (line !== undefined) patch[COLUMN_PARAM] = [atLine(entry, line)];
		}
		if (states) {
			// The path names the record the page was served at while the route shows it, which is known from here.
			this.#arrive();
			return true;
		}
		if (!this.#refuses(patched(INITIAL_ROUTE, patch), malformed)) this.navigate(patch, { history: HISTORY.replace });
		return named !== undefined;
	}

	/** Returns the address that states `route`: its hash, on the path the page is served at. A page served at the address a record names is at that address
	 *  while it shows the record, and at the application's root otherwise. */
	#addressOf(route: TRouteState): string {
		const hash = routeHash(route);
		const served = this.#served;
		if (served === undefined) return hash;
		return `${route[COLUMN_PARAM].some((entry) => paneIdOfEntry(entry) === served.pane) ? served.path : served.root}${hash}`;
	}

	/** Reads the route of the address the page arrived at, and writes the address in its canonical form in place of the arrival's. An address without a hash
	 *  states no parameter, and stays as it is. */
	#arrive(): void {
		const at = this.#address.at();
		const arrival = arrivedAt(this.state.get(), at.hash);
		if (arrival === undefined) return;
		if (this.#refuses(arrival.route, arrival.malformed)) return;
		const canonical = this.#addressOf(arrival.route);
		if (at.hash !== "" && new URL(canonical, at).href !== at.href) this.#address.replace(canonical);
		this.refused.set(null);
		this.#show(arrival.route);
	}

	/** Refuses an address that states `route` and the `malformed` parameters, or a name the site doesn't declare. Returns whether it is refused. */
	#refuses(route: TRouteState, malformed: readonly string[]): boolean {
		const undeclared = this.#declared.undeclaredIn(route);
		const refused = ROUTE_PARAMS.filter((name) => malformed.includes(name) || undeclared.includes(name));
		if (refused.length === 0) return false;
		this.refused.set(malformedRefusal(refused, patched(route, Object.fromEntries(undeclared.map((name) => [name, INITIAL_ROUTE[name]])))));
		return true;
	}

	/** Checks the route the page shows as the page comes to hold the site's types, since it read the address before. A route it refuses is one the page
	 *  opened at, so the page shows what an address without a route does. */
	#checkNames(): void {
		if (this.refused.get() === null && this.#refuses(this.state.get(), [])) this.#show(INITIAL_ROUTE);
	}

	/** Sets the state where `route` states another, so a view isn't told of an address that states what it shows. */
	#show(route: TRouteState): void {
		if (routeHash(route) !== routeHash(this.state.get())) this.state.set(route);
	}
}
