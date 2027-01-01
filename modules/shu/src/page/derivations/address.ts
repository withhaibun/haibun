/**
 * The text of the page's address: the hash that states a route, the route a hash states, an entry's pane and the endings that place it, and
 * the canonical form of an address that names panes to add.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import {
	ACTIVE_PARAM,
	COLUMN_PARAM,
	INITIAL_ROUTE,
	LISTED_PARAMS,
	ROUTE_PARAMS,
	RouteStateSchema,
	type TRouteParam,
	type TRoutePatch,
	type TRouteState,
} from "../domains/route.js";

/** The hash parameter a static document's link names a pane to open with, which an arrival adds to the panes the page shows. */
const OPEN_PARAM = "open";

/** What starts a hash of the page. An address whose hash states no parameter ends with it, and an address without a hash states no route. */
export const HASH_START = "#?";

/** The values a patch states of `name`, each as its text. */
const textsOf = (patch: TRoutePatch, name: TRouteParam): string[] => {
	const value = patch[name];
	return value === undefined || value === null ? [] : [value].flat().map(String);
};

/** Returns the hash that states `patch`, without each parameter whose value is the one an address needn't state. A link to a view opened with
 *  its state is given it, and so is the address of the whole route, so each has one form. */
export function routeHash(patch: TRoutePatch): string {
	const params = new URLSearchParams();
	for (const name of ROUTE_PARAMS) {
		const texts = textsOf(patch, name);
		if (texts.join() !== textsOf(INITIAL_ROUTE, name).join()) for (const text of texts) params.append(name, text);
	}
	return `${HASH_START}${params.toString()}`;
}

/** Returns the hash that names `columns` in their order, with the parameters `state` states. */
export const hashWithColumns = (columns: readonly string[], state?: TRoutePatch): string => routeHash({ ...state, [COLUMN_PARAM]: [...columns] });

/** Returns the text by which an address states the column `entry`. */
export const columnTextOf = (entry: string): string => new URLSearchParams([[COLUMN_PARAM, entry]]).toString();

/** Returns the parameters of `hash`. A leading `#?` or `#` is optional. */
const hashParams = (hash: string): URLSearchParams => new URLSearchParams(hash.replace(/^#?\??/, ""));

/** The cause a page states for an address that states `parameters` with text that isn't a value of theirs. */
export const malformedCause = (parameters: readonly string[]): string =>
	`The address states a value that ${parameters.join(", ")} ${parameters.length === 1 ? "doesn't" : "don't"} take, so the page doesn't show it.`;

/** What a hash states: the parameters of the route it states, and the names of those whose text isn't a value of theirs. */
export type TStatedRoute = { patch: TRoutePatch; malformed: string[] };

// C-DECISION: a parameter the route doesn't declare states nothing of the page, as a URL's unknown parameters do, so a reader's address that
// carries one opens, and the page's next write of the address leaves it out.
/** Reads the route's parameters that `params` states. A parameter without a value states nothing. */
function statedIn(params: URLSearchParams): TStatedRoute {
	const patch: Record<string, unknown> = {};
	const malformed: string[] = [];
	for (const name of ROUTE_PARAMS) {
		const texts = params.getAll(name).filter((text) => text !== "");
		if (texts.length === 0) continue;
		const read = RouteStateSchema.shape[name].safeParse(LISTED_PARAMS.has(name) ? texts : texts[0]);
		if (read.success) patch[name] = read.data;
		else malformed.push(name);
	}
	return { patch: patch as TRoutePatch, malformed };
}

/** Returns what `hash` states of the route. */
export const statedBy = (hash: string): TStatedRoute => statedIn(hashParams(hash));

/** Returns what the query `search` of an address states of the route. A page opened at `?label=Researcher` opens at `#?label=Researcher`. */
export const statedByQuery = (search: string): TStatedRoute => statedIn(new URLSearchParams(search));

/** Returns `state` changed by `patch`. */
export const patched = (state: TRouteState, patch: TRoutePatch): TRouteState =>
	RouteStateSchema.parse({ ...state, ...Object.fromEntries(Object.entries(patch).filter(([, value]: [string, unknown]) => value !== undefined)) });

/** Returns the route of a page that shows `state` and arrives at `hash`, and the names of the parameters whose text isn't a value of theirs, or
 *  undefined for a fragment that names a place in the page, such as a line of a source, and leaves the route as it is. A hash states the route
 *  whole, except one that names panes to add (`open=`), which a document that doesn't know the page's state links: that one changes the route
 *  the page shows, and the last pane it adds is the active one. */
export function arrivedAt(state: TRouteState, hash: string): { route: TRouteState; malformed: string[] } | undefined {
	const { patch, malformed } = statedBy(hash);
	const opened = hashParams(hash)
		.getAll(OPEN_PARAM)
		.filter((entry) => entry !== "");
	if (opened.length > 0) {
		const shown = patched(state, patch);
		return { route: patched(shown, { [COLUMN_PARAM]: [...shown[COLUMN_PARAM], ...opened], [ACTIVE_PARAM]: itemAt(opened, opened.length - 1) }), malformed };
	}
	const names = hash.length > 1 && !hash.startsWith(HASH_START) && Object.keys(patch).length === 0 && malformed.length === 0;
	return names ? undefined : { route: patched(INITIAL_ROUTE, patch), malformed };
}

type TListed = Pick<TRouteState, "label" | "q">;
/** Whether a route names a type or a search, whose records the index lists. */
const listsRecords = ({ label, q }: TListed): boolean => label !== null || q !== null;

/** Returns whether the index pane opens minimized for an opening: minimized where the page opens on actuality's views or on an address
 *  that names panes without a type or a search, since that address holds no query to list, and open where the address names a type
 *  or a search, whose list the index shows. Returns undefined where the address states neither, so the pane keeps the reader's state. */
export function indexMinimizedAtOpening({ shown, indexActive, ...listed }: { shown: number; indexActive: boolean } & TListed): boolean | undefined {
	const lists = listsRecords(listed);
	if (shown > 0 || (!indexActive && !lists)) return true;
	return lists ? false : undefined;
}

/** Returns whether the index pane opens as a page that showed `before` comes to show `next`: where that names another type or another search to list, and
 *  where the last column beside the index closes, which would leave a page of a minimized index blank.
 *  C-DECISION: a search for the text the index already lists leaves a minimized index as the reader put it, since its spine states that search. */
export const indexOpensAt = (next: TRouteState, before: TRouteState): boolean =>
	(listsRecords(next) && (next.label !== before.label || next.q !== before.q)) || (next[COLUMN_PARAM].length === 0 && before[COLUMN_PARAM].length > 0);

/** The fragment that names a line of a source in its pane's entry, as a source's address names it. */
export const LINE_ENDING = /#L([1-9]\d*)$/;
/** Returns the entry of the source `entry` names, at its line `line`. */
export const atLine = (entry: string, line: number): string => `${entry}#L${line}`;

/** The endings of a `col=` or `open=` entry that state where its pane stands, after the pane's id. */
export const PANE_ENDING = { dock: "~dock", min: "~min", max: "~max" } as const;
type TPaneEnding = keyof typeof PANE_ENDING;

/** The ending of an entry, which follows a pane, so an entry that is an ending alone has none and names itself. */
const endingOf = (entry: string): TPaneEnding | undefined =>
	(Object.keys(PANE_ENDING) as TPaneEnding[]).find((name) => entry !== PANE_ENDING[name] && entry.endsWith(PANE_ENDING[name]));

/** Returns an entry's pane id and the endings that follow it, in any order. */
export function splitPaneEntry(entry: string): { id: string; endings: Set<TPaneEnding> } {
	let id = entry;
	const endings = new Set<TPaneEnding>();
	for (let ending = endingOf(id); ending; ending = endingOf(id)) {
		endings.add(ending);
		id = id.slice(0, -PANE_ENDING[ending].length);
	}
	return { id, endings };
}
