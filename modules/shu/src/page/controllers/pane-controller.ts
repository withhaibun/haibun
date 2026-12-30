/** The page's panes, as a view opens, closes and activates them and the page opens its strip (`page/pipelines/panes.ts`). */
import { activePane, pageElements, pagePaneStrip, pagePanes, pagePreferences, pageRegistry, pageViewLoader, panesHeld } from "../root.js";
import * as Panes from "../pipelines/panes.js";
import { navigate, routeCell } from "./route-controller.js";
import { ACTIVE_PARAM, COLUMN_PARAM, PanesRouteSchema, type TRoutePatch } from "../domains/route.js";
import { heldCatalog, holdsCatalog } from "../pipelines/held-catalog.js";
import * as Kinds from "../derivations/pane-kinds.js";
import { hashWithColumns, routeHash, statedBy } from "../derivations/address.js";
import { DEEP_LINK_PREFIX, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { PAGE_ADDRESS_BLIP } from "../../domains/blips.js";
import { recordClientBlip } from "./blip-controller.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { OPEN_ADDRESS, type TPageRefusal, type TRemedyAddress } from "../domains/refusal.js";
import type { TPaneMarks, TStripElement } from "../ports.js";
import type { ShuEntityColumn } from "../components/shu-entity-column.js";
import type { ShuStepDefinition } from "../components/shu-step-definition.js";
import type { ShuPathColumn } from "../components/shu-path-column.js";
import type { ShuActionColumn } from "../components/shu-action-column.js";
import type { ShuSourceColumn } from "../components/shu-source-column.js";
import type { ShuFilterColumn } from "../components/shu-filter-column.js";
import type { ShuTypeColumn } from "../components/shu-type-column.js";
import type { ShuThreadColumn } from "../components/shu-thread-column.js";

/** The addresses that replace an entry that opens no pane: the index, and the view of each type the page
 *  reads, where it holds the catalog that lists them. */
function addressesInPlace(): TRemedyAddress[] {
	const index = { label: "Open the index", href: hashWithColumns([]), concern: pageConcern("address-index") };
	const types = holdsCatalog(pageRegistry()) ? heldCatalog(pageRegistry(), "the types a record's entry may name").labels : [];
	const ofType = (type: string): TRemedyAddress => ({
		label: `Type: ${type}`,
		href: hashWithColumns([Kinds.columnEntryOf({ paneType: "type", persistedAs: type })]),
		concern: pageConcern("address-type", type),
	});
	return [index, ...types.map(ofType)];
}

/** The refusal of an address that opens no pane, such as a record's without its type or its id, with the page's addresses in its place. */
export const unaddressedRecord = (error: string): TPageRefusal => ({ error, remedy: { do: OPEN_ADDRESS, addresses: addressesInPlace() } });

/** What a pane's kind reads from the catalog the page holds. A component pane restored in a carried page without the site's
 *  registry takes its tag as its title. */
export const PANE_CONTEXT: Kinds.TPaneContext = {
	refused: unaddressedRecord,
	recordComponent: (type) => heldCatalog(pageRegistry(), `the component of ${type}`).recordComponent(type),
	componentTitle: (tag) => {
		const declared = holdsCatalog(pageRegistry()) ? heldCatalog(pageRegistry(), `the title of ${tag}`).uiOfComponent(tag)?.ui : undefined;
		if (declared === undefined && pageViewLoader(tag) === undefined && !pageElements().isDefined(tag)) return undefined;
		return typeof declared?.summary === "string" ? declared.summary : tag;
	},
};

/** What each pane kind's view is given once it attaches: the data its pane carries, through the view's own method. */
export const PANE_ATTACH: Panes.TPaneAttach = {
	entity: (d, view) => (view as ShuEntityColumn).open(d.id, d.persistedAs, d.selector),
	type: (d, view) => (view as ShuTypeColumn).open(d.persistedAs),
	"filter-eq": (d, view) => (view as ShuFilterColumn).openFiltered(d.predicate, d.value, d.persistedAs),
	"filter-prop": (d, view) => (view as ShuFilterColumn).openProperty(d.predicate, d.persistedAs),
	"filter-incoming": (d, view) => (view as ShuFilterColumn).openIncoming(d.subject, d.persistedAs),
	"filter-query": (d, view) => (view as ShuFilterColumn).openQuery(d.persistedAs, d.expression),
	thread: (d, view) => (view as ShuThreadColumn).open(d.persistedAs, d.subject),
	step: (d, view) => (view as ShuStepDefinition).open(d.method),
	path: (d, view) => (view as ShuPathColumn).open(d.plan),
	action: (d, view) => (view as ShuActionColumn).open(d.action),
	source: (d, view) => (view as ShuSourceColumn).open({ package: d.package, path: d.path }, d.line),
};

/** The names the strip's panes carry. */
export const PANE_MARKS: TPaneMarks = {
	paneTag: SHU_TAG.COLUMN_PANE,
	columnType: SHU_ATTR.COLUMN_TYPE,
	pinned: SHU_ATTR.PINNED,
	closable: SHU_ATTR.CLOSABLE,
	followsActive: [SHU_TAG.GRAPH_SOURCE],
	events: { minimize: SHU_EVENT.COLUMN_MINIMIZE, maximize: SHU_EVENT.COLUMN_MAXIMIZE, dock: SHU_EVENT.COLUMN_DOCK, expand: SHU_EVENT.COLUMN_EXPAND },
};

/** The preference key holding the panes the page last showed. A pane id never starts with "~", so it can't collide with a pane's entry. */
export const LAYOUT_KEY = "~layout";

const scope = (): Panes.TPanesScope => ({
	machine: pagePanes(),
	held: panesHeld(),
	route: routeCell(),
	navigate,
	// A report of the actuality opens where the page ended.
	reports: (route) => recordClientBlip(PAGE_ADDRESS_BLIP, undefined, { hash: routeHash(route) }),
	active: activePane,
	minimizedBefore: (id) => pagePreferences().read(SHU_TAG.COLUMN_PANE, id)?.minimized === true,
	layout: {
		read: () => PanesRouteSchema.optional().parse(pagePreferences().read(SHU_TAG.COLUMN_PANE, LAYOUT_KEY)),
		write: (panes) => pagePreferences().write(SHU_TAG.COLUMN_PANE, LAYOUT_KEY, () => panes),
	},
	kinds: PANE_CONTEXT,
});

/** Opens the panes on `strip`, with the panes the page always holds, and restores the panes the route states, now and at each change of them. */
export function openStrip(strip: TStripElement, hooks: Panes.TPaneHooks, pagePanes: ReadonlyArray<Kinds.DesiredPane>): void {
	Panes.openStrip(scope(), pagePaneStrip(strip, PANE_MARKS), hooks, pagePanes);
}

/** Shows a pane, and makes it the active pane. */
export const requestPane = (pane: Kinds.DesiredPane): void => Panes.request(scope(), pane);

/** Shows a pane as a column after the pane that holds `source`, with what the route states beside the panes, `route`, such as a graph's scene. */
export const requestPaneFrom = (source: Element | Event, pane: Kinds.DesiredPane, addToSelection: boolean, route?: TRoutePatch): void =>
	Panes.requestFrom(scope(), source, pane, addToSelection, route);

/** What a link in the page addresses: the pane its one column names, and what the route states beside the panes. */
type TDeepLink = { pane: Kinds.DesiredPane; route: TRoutePatch };

/** What a link addresses, or null for an href that doesn't name one pane, which the browser follows. A hash that names the
 *  active pane is a layout of the page rather than a link to a view, and one with a malformed parameter is an arrival the page refuses. */
export function deepLinkOf(href: string): TDeepLink | null {
	if (!href.startsWith(DEEP_LINK_PREFIX)) return null;
	const { patch, malformed } = statedBy(href);
	const { [COLUMN_PARAM]: columns = [], [ACTIVE_PARAM]: active, ...route } = patch;
	if (malformed.length > 0 || active !== undefined) return null;
	return columns.length === 1 ? { pane: paneOfEntry(itemAt(columns, 0)), route } : null;
}

/** The refusal of an address a step returned for a view that doesn't name one pane. */
export const unfollowedLinkRefusal = (href: string): string => `a step returned the address ${href} for a view, which doesn't name one pane, so the page doesn't follow it`;

/** Follow a link: open its pane beside the one from which it was followed, with what the route states beside it, in one history entry. */
export function followDeepLink(from: Element | Event, link: TDeepLink, addToSelection = false): void {
	requestPaneFrom(from, link.pane, addToSelection, link.route);
}

/** Follows the address `href` a step returned for a view, as a press on a link to it does, beside the panes the page shows. Throws on an address that
 *  doesn't name one pane, since the step states one view. */
export function followShownLink(from: Element | Event, href: string): void {
	const link = deepLinkOf(href);
	if (link === null) throw new Error(unfollowedLinkRefusal(href));
	followDeepLink(from, link, true);
}

/** Closes a pane. */
export const dismissPane = (id: string): void => Panes.dismiss(scope(), id);

/** Closes the newest column, and returns the pane to focus after it: the pane it was opened from, else the newest column left. */
export const dismissNewestPane = (): string | undefined => Panes.dismissNewest(scope());

/** Titles the pane `source` is in by `label`, as its view read it. */
export const relabelPane = (source: Element | Event, label: string): void => Panes.relabel(scope(), source, label);

/** Returns the panes the page shows. */
export const shownPanes = (): Kinds.DesiredPane[] => [...pagePanes().state.get().desired.values()];

/** Whether the page shows the pane `id`. */
export const showsPane = (id: string): boolean => pagePanes().state.get().desired.has(id);

/** Returns the pane a column entry names, which is its refusal where the page can't open what it names. */
export const paneOfEntry = (raw: string): Kinds.DesiredPane => Kinds.parseColEntry(raw, PANE_CONTEXT);
