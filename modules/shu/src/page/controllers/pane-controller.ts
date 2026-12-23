/** The page's panes, as a view opens, closes and activates them and the page opens its strip (`page/pipelines/panes.ts`). */
import { activePane, pageHashScope, pagePaneStrip, pagePanes, pagePreferences, pageRegistry, panesHeld } from "../root.js";
import * as Panes from "../pipelines/panes.js";
import * as PageHash from "../pipelines/page-hash.js";
import { heldCatalog, holdsCatalog } from "../pipelines/held-catalog.js";
import { recordComponent, uiOfComponent } from "../derivations/catalog.js";
import * as Kinds from "../derivations/pane-kinds.js";
import * as Address from "../derivations/address.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { PAGE_ADDRESS_BLIP } from "../../domains/blips.js";
import { recordClientBlip } from "./blip-controller.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { OPEN_ADDRESS, type TPageRefusal, type TRemedyAddress } from "../domains/refusal.js";
import type { TPaneMarks, TStripElement } from "../ports.js";
import type { ShuEntityColumn } from "../components/shu-entity-column.js";
import type { ShuStepDefinition } from "../components/shu-step-definition.js";
import type { ShuActionColumn } from "../components/shu-action-column.js";
import type { ShuSourceColumn } from "../components/shu-source-column.js";
import type { ShuFilterColumn } from "../components/shu-filter-column.js";
import type { ShuTypeColumn } from "../components/shu-type-column.js";
import type { ShuThreadColumn } from "../components/shu-thread-column.js";

/** The addresses that replace a record's entry naming an id without its type: the index, and the view of each type the page
 *  reads, where it holds the catalog that lists them. */
function addressesInPlaceOfId(): TRemedyAddress[] {
	const index = { label: "Open the index", href: Address.hashWithColumns([]), concern: pageConcern("address-index") };
	const types = holdsCatalog(pageRegistry()) ? heldCatalog(pageRegistry(), "the types a record's entry may name").types : [];
	const ofType = (type: string): TRemedyAddress => ({
		label: `Type: ${type}`,
		href: Address.hashWithColumns([Kinds.columnEntryOf({ paneType: "type", persistedAs: type })]),
		concern: pageConcern("address-type", type),
	});
	return [index, ...types.map(ofType)];
}

/** The refusal of an address that lacks what a record is opened by, its type or its id, with the page's addresses in its place. */
export const unaddressedRecord = (error: string): TPageRefusal => ({ error, remedy: { do: OPEN_ADDRESS, addresses: addressesInPlaceOfId() } });

/** The refusal of a record's entry that names `id` without its type: a record is read by its type and its id. */
const idWithoutType = (id: string): TPageRefusal => unaddressedRecord(Kinds.addressWithoutTypeRefusal(id));

/** What a pane's kind reads from the catalog the page holds. A component pane restored in a carried page without the site's
 *  registry takes its tag as its title. */
export const PANE_CONTEXT: Kinds.TPaneContext = {
	idWithoutType,
	recordComponent: (type) => recordComponent(heldCatalog(pageRegistry(), `the component of ${type}`), type),
	componentTitle: (tag) => {
		if (!holdsCatalog(pageRegistry())) return tag;
		const summary = uiOfComponent(heldCatalog(pageRegistry(), `the title of ${tag}`), tag)?.summary;
		return typeof summary === "string" ? summary : tag;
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

/** The preference key holding the page's last address. A pane id never starts with "~", so it can't collide with a pane's entry. */
export const LAYOUT_KEY = "~layout";

const scope = (): Panes.TPanesScope => ({
	machine: pagePanes(),
	held: panesHeld(),
	address: { get: () => PageHash.getHash(pageHashScope()), write: (hash, write) => PageHash.writeHash(pageHashScope(), hash, write) },
	active: activePane,
	minimizedBefore: (id) => pagePreferences().read(SHU_TAG.COLUMN_PANE, id)?.minimized === true,
	// Persists the address the page wrote, under "~layout" (a pane id never starts with "~", so it can't collide), so a frame the
	// site recreates empty can restore the columns from the snapshot read at boot.
	layout: { write: (hash) => pagePreferences().write(SHU_TAG.COLUMN_PANE, LAYOUT_KEY, () => ({ hash })) },
	kinds: PANE_CONTEXT,
});

/** Opens the panes on `strip`, with the panes the page always holds, and restores them at each arrival at an address. */
export function openStrip(strip: TStripElement, hooks: Panes.TPaneHooks, pagePanes: ReadonlyArray<Kinds.DesiredPane>): void {
	const paneStrip = pagePaneStrip(strip, PANE_MARKS);
	// Set before the page writes its defaults: an arrival without panes (such as the app's frame recreated by the
	// site embedding it, which doesn't carry the address the app wrote) gets the persisted layout restored, the
	// columns the reader last had. A named arrival (a shared link, or the browser keeping the frame's own address) is
	// left as it is: it states the panes the reader asked for, and restoring would replace them with the last page's.
	const arrived = new Set((Address.hashParams(PageHash.getHash(pageHashScope())).getAll(Address.COLUMN_PARAM) as unknown[]).map(String));
	const persisted = pagePreferences().read(SHU_TAG.COLUMN_PANE, LAYOUT_KEY)?.hash;
	const savedCols = typeof persisted === "string" ? (Address.hashParams(persisted).getAll(Address.COLUMN_PARAM) as unknown[]).map(String) : [];
	if (typeof persisted === "string" && savedCols.length > 0 && arrived.size === 0) panesHeld().restoreFrom = persisted;
	Panes.openStrip(scope(), paneStrip, hooks, pagePanes);
	// Each control and each arrival reads the page's panes as they are then.
	paneStrip.onControl((id, change) => Panes.control(scope(), id, change));
	PageHash.onHashChanged(pageHashScope(), restorePanes);
	// Each address the page holds is reported, so a report of the actuality opens where the page ended.
	PageHash.onHashChanged(pageHashScope(), () => recordClientBlip(PAGE_ADDRESS_BLIP, undefined, { hash: PageHash.getHash(pageHashScope()) }));
}

/** Reads the address into the panes it names. */
export const restorePanes = (): void => Panes.restoreFromAddress(scope());

/** Shows a pane, and makes it the active pane. */
export const requestPane = (pane: Kinds.DesiredPane): void => Panes.request(scope(), pane);

/** Shows a pane as a column after the pane that holds `source`. */
export const requestPaneFrom = (source: Element | Event, pane: Kinds.DesiredPane, addToSelection: boolean): void => Panes.requestFrom(scope(), source, pane, addToSelection);

/** Makes `id` the active pane. */
export const activatePane = (id: string): void => Panes.activate(scope(), id);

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

/** Returns the pane a column entry names, or null for an entry that doesn't name one. */
export const paneOfEntry = (raw: string): Kinds.DesiredPane | null => Kinds.parseColEntry(raw, PANE_CONTEXT);
