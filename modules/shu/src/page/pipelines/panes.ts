/**
 * The page's panes: a request, a dismissal, an activation and a pane's own control move the pane machine, and the pipeline
 * brings the strip and the route to the machine's state. The route states the panes, so the page writes them from the machine
 * before the strip's views load, and restores them at each change of the route that states other panes than the machine holds.
 *
 *   the route    ──┐
 *   a step       ──┼──► the pane machine ──► the strip and the route
 *   a view       ──┘
 */
import type { Machine } from "@haibun/core/lib/machines/machine.js";
import { INDEX_PANE_KEY } from "../../domains/elements.js";
import { PANE_ENDING } from "../derivations/address.js";
import * as Kinds from "../derivations/pane-kinds.js";
import { newestColumn, PANES_EVENT, type TPanesEvent, type TPanesState } from "../machines/panes.js";
import type { TPaneControl, TPaneStrip } from "../ports.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { ACTIVE_PARAM, COLUMN_PARAM, HISTORY, type THistory, type TPanesRoute, type TRoutePatch, type TRouteState } from "../domains/route.js";

type DesiredPane = Kinds.DesiredPane;

/** What a pane kind's view is given once it attaches: the data its pane carries, as each kind's view takes it. */
export type TPaneAttach = { [K in Kinds.DesiredPaneType]?: (d: Extract<DesiredPane, { paneType: K }>, view: HTMLElement) => Promise<void> | void };

/** What opening a pane calls: the load of its view's module, and what its view is given once it attaches. */
export type TPaneHooks = { load(tag: string): Promise<void>; attach: TPaneAttach };

/** What the page holds of its panes beside the machine: the strip and the hooks it opens panes with, the call that ends what the strip follows, the write of
 *  the route the next pass makes, with what the route states beside the panes, where the machine is ahead of the route, and whether a pass is under way
 *  or requested. */
export type TPanesHeld = {
	strip: TPaneStrip | undefined;
	hooks: TPaneHooks | undefined;
	unfollow: (() => void) | undefined;
	unwritten: { history: THistory; route: TRoutePatch } | undefined;
	reconciling: boolean;
	requested: boolean;
};

/** What the pane pipeline reads and writes. */
export type TPanesScope = {
	machine: Machine<TPanesState, TPanesEvent>;
	held: TPanesHeld;
	/** The page's route, and its change by one write. */
	route: Pick<ICell<TRouteState>, "get" | "subscribe">;
	navigate(patch: TRoutePatch, how: { history: THistory }): void;
	/** Reports the route the page shows. */
	reports(route: TRouteState): void;
	/** The pane the reader acts from, which every view reads. */
	active: ICell<string | null>;
	/** Whether the reader minimized the pane `id` when it was last shown. */
	minimizedBefore(id: string): boolean;
	/** The panes the page last showed, persisted, so an arrival without panes, such as the app's frame recreated by the site embedding it, restores the
	 *  reader's columns. */
	layout: { read(): TPanesRoute | undefined; write(panes: TPanesRoute): void };
	kinds: Kinds.TPaneContext;
};

/** Returns the machine's state with the active pane every view reads. The strip and a breadcrumb set that pane, and the
 *  machine takes it before each move. */
function synced(scope: TPanesScope): TPanesState {
	const active = scope.active.get();
	return active === scope.machine.state.get().active ? scope.machine.state.get() : scope.machine.dispatch({ type: PANES_EVENT.ACTIVATE, id: active });
}

/** Moves the machine with `event`, and sets the active pane every view reads where the move changes it. */
function move(scope: TPanesScope, event: TPanesEvent): TPanesState {
	const before = synced(scope);
	const after = scope.machine.dispatch(event);
	if (after.active !== before.active) scope.active.set(after.active);
	return after;
}

/** Returns `d` minimized where it doesn't state a flag and the reader minimized it when it was last shown. Only a minimize
 *  returns: a maximize that returned would hide the panes a reader opens beside it. */
const withMinimized = (scope: TPanesScope, d: DesiredPane): DesiredPane =>
	d.flag === undefined && scope.minimizedBefore(Kinds.paneIdOf(d)) ? ({ ...d, flag: "min" } as DesiredPane) : d;

/** Opens the panes on `strip`, with the panes the page always holds, and restores the panes the route states, now and at each change of them. A route without a
 *  column takes the layout the page last showed. */
export function openStrip(scope: TPanesScope, strip: TPaneStrip, hooks: TPaneHooks, pagePanes: ReadonlyArray<DesiredPane>): void {
	scope.held.unfollow?.();
	scope.held.strip = strip;
	scope.held.hooks = hooks;
	move(scope, { type: PANES_EVENT.DECLARE, pagePanes: new Map(pagePanes.map((page) => [Kinds.paneIdOf(page), Kinds.DesiredPaneSchema.parse(page)])) });
	strip.onControl((id, change) => control(scope, id, change));
	const layout = scope.layout.read();
	if (layout !== undefined && layout[COLUMN_PARAM].length > 0 && scope.route.get()[COLUMN_PARAM].length === 0) scope.navigate(layout, { history: HISTORY.replace });
	restore(scope);
	const follows = [scope.route.subscribe((route, before) => followRoute(scope, route, before)), scope.active.subscribe(() => followActive(scope))];
	scope.held.unfollow = () => follows.forEach((stop) => stop());
}

/** Takes the change a pane's own control made: a dock moves the pane, and a flag states whether it is minimized or maximized. The route carries both to a
 *  reload. */
function control(scope: TPanesScope, id: string, change: TPaneControl): void {
	const before = synced(scope);
	const event = "docked" in change ? { type: PANES_EVENT.DOCK, id, docked: change.docked } : { type: PANES_EVENT.FLAG, id, flag: change.flag };
	if (move(scope, event) !== before) writeNext(scope, HISTORY.push);
}

/** The panes a route states, as one value by which two routes compare. */
const panesStated = ({ [COLUMN_PARAM]: columns, [ACTIVE_PARAM]: active }: TPanesRoute): string => JSON.stringify([columns, active]);

/** Restores the panes of a route that states other panes than the route before it and than the machine holds. The machine holds the panes of a route the page
 *  wrote, and is ahead of the route while a request awaits its write, so a change of another parameter leaves the panes as they are. */
function followRoute(scope: TPanesScope, route: TRouteState, before: TRouteState): void {
	scope.reports(route);
	const stated = panesStated(route);
	if (stated !== panesStated(before) && stated !== panesStated(panesOf(synced(scope)))) restore(scope);
}

// U-DECISION: a reader's request, dismissal, dock and minimize add a history entry, and an activation replaces the entry, so Back returns to the panes a
// reader had, with the pane they last acted from active, and a move between the panes doesn't add a step to it.
/** Writes the active pane a reader or the strip chose into the route, where a pass doesn't write it with its panes. */
function followActive(scope: TPanesScope): void {
	if (scope.held.unwritten === undefined) write(scope, HISTORY.replace);
}

/** Moves the machine to the panes the route states. */
function restore(scope: TPanesScope): void {
	const { [COLUMN_PARAM]: entries, [ACTIVE_PARAM]: active } = scope.route.get();
	// The pass writes the panes the page shows of those the route states in place of the entry, and drops the write of a request the arrival overtook.
	scope.held.unwritten = { history: HISTORY.replace, route: {} };
	const { desired, pagePanes } = scope.machine.state.get();
	const named = new Map<string, DesiredPane>();
	for (const raw of entries) {
		const d = Kinds.parseColEntry(raw, scope.kinds);
		named.set(Kinds.paneIdOf(d), withMinimized(scope, d));
	}
	// An open record or source that the route states at another part or line shows it, as a request for it does.
	for (const [id, d] of named) {
		const shown = desired.get(id);
		const view = shown === undefined || Kinds.columnEntryOf(shown) === Kinds.columnEntryOf(d) ? undefined : scope.held.strip?.view(id);
		if (view !== undefined) Kinds.updateView(d, view);
	}
	// A page pane the route names stands where the route places it, and one it doesn't name stands as the page declares it.
	const pageStanding = new Map<string, DesiredPane>();
	for (const [id, page] of pagePanes) {
		const at = named.get(id);
		pageStanding.set(id, at ? ({ ...page, flag: at.flag, docked: at.docked } as DesiredPane) : withMinimized(scope, page));
	}
	move(scope, { type: PANES_EVENT.RESTORE, named, active: active === null ? undefined : Kinds.paneIdOfEntry(active), pageStanding });
	scheduleReconcile(scope);
}

/** Shows a pane, and makes it the active pane, with what the route states beside the panes, `route`, such as the scene a graph opens with. A request for an
 *  open pane gives its view what the request carries, since a view is given its pane's data once, when it attaches. */
export function request(scope: TPanesScope, input: DesiredPane, route: TRoutePatch = {}, from?: string): void {
	const pane = Kinds.DesiredPaneSchema.parse(input);
	const id = Kinds.paneIdOf(pane);
	// A view the strip holds takes what the request carries, a view a prune of the same request is about to close included: the
	// request keeps it, so the next pass doesn't open it again and doesn't seed it.
	const view = scope.held.strip?.view(id);
	if (view !== undefined) Kinds.updateView(pane, view);
	writeNext(scope, HISTORY.push, route);
	move(scope, { type: PANES_EVENT.REQUEST, id, pane, minimizedBefore: scope.minimizedBefore(id), from });
}

/** Shows a pane from the pane `source` is in, as a column after it: the panes after the source close, apart from a pinned
 *  and a docked pane, unless `addToSelection`. Each view that opens a pane opens it here. */
export function requestFrom(scope: TPanesScope, source: Element | Event, input: DesiredPane, addToSelection: boolean, route: TRoutePatch = {}): void {
	const after = addToSelection ? undefined : scope.held.strip?.after(source);
	// The panes close from the last, as a reader closes them.
	for (const id of [...(after === undefined ? [] : after)].reverse()) dismiss(scope, id);
	request(scope, input, route, scope.held.strip?.paneOf(source));
}

/** Closes the newest column, as Escape in the strip does, and returns the pane to focus after it: the pane that opened it,
 *  else the newest column left. Returns undefined where the strip holds only page panes. */
export function dismissNewest(scope: TPanesScope): string | undefined {
	const newest = newestColumn(synced(scope));
	if (newest === undefined) return undefined;
	dismiss(scope, newest.id);
	const held = scope.held.strip?.ids();
	return newest.from !== undefined && held?.includes(newest.from) ? newest.from : newestColumn(synced(scope))?.id;
}

/** Titles the pane `source` is in by `label`, as its view read it, such as a record's title or the type a query shows. Only
 *  the pane's label changes: the pane stays where it stands, the active pane stays, and the address stays, since it names a
 *  pane by what it shows. A pane the page renders itself, such as its index pane, isn't the machine's, and takes the label as it is. */
export function relabel(scope: TPanesScope, source: Element | Event, label: string): void {
	const strip = scope.held.strip;
	const id = strip?.paneOf(source);
	if (strip === undefined || id === undefined) return;
	const d = move(scope, { type: PANES_EVENT.RELABEL, id, label }).desired.get(id);
	if (d === undefined) strip.label(id, label);
	else updatePane(strip, id, d);
}

/** Brings the pane `id` on `strip` to `d`: its label, its minimize and where it stands. Returns whether where it stands changed. */
const updatePane = (strip: TPaneStrip, id: string, d: DesiredPane): boolean => strip.update(id, Kinds.labelOf(d), d.flag === "min", Boolean(d.docked));

/** Closes a pane. A page pane returns to where the page declares it, since the page holds it either way. */
export function dismiss(scope: TPanesScope, id: string): void {
	const state = synced(scope);
	if (!state.desired.has(id)) return;
	writeNext(scope, HISTORY.push);
	if (state.pagePanes.has(id)) scope.held.strip?.close(id);
	move(scope, { type: PANES_EVENT.DISMISS, id });
}

/** Has the next pass write the machine's panes, with `route` beside them, through `history`. The changes of one pass are one write, which adds an entry where one
 *  of them does. */
function writeNext(scope: TPanesScope, history: THistory, route: TRoutePatch = {}): void {
	const { unwritten } = scope.held;
	const adds = history === HISTORY.push || unwritten?.history === HISTORY.push;
	scope.held.unwritten = { history: adds ? HISTORY.push : HISTORY.replace, route: { ...unwritten?.route, ...route } };
	scheduleReconcile(scope);
}

/** Brings the strip to the machine's state once the current pass ends, as many requests in a row ask for one pass. A pass that fails ends
 *  as one that completes does, so a request made during it, or after it, gets its own pass, and its failure is the page's fault to show. */
function scheduleReconcile(scope: TPanesScope): void {
	scope.held.requested = true;
	if (scope.held.reconciling) return;
	scope.held.reconciling = true;
	queueMicrotask(() => {
		scope.held.requested = false;
		try {
			reconcile(scope);
		} finally {
			passEnded(scope);
		}
	});
}

/** Ends the pass under way, and schedules the pass a request made during it asked for. */
function passEnded(scope: TPanesScope): void {
	scope.held.reconciling = false;
	if (scope.held.requested) scheduleReconcile(scope);
}

/** Brings the strip to the machine's state: writes the route, removes the panes the state doesn't name, updates each open
 *  pane, opens each new one, and maximizes the pane the state flags once every pane the state names has attached. */
function reconcile(scope: TPanesScope): void {
	const strip = scope.held.strip;
	if (strip === undefined) return;
	const live = new Set(strip.ids().filter((id) => id !== INDEX_PANE_KEY));
	// The route states the panes, so it is written before the panes' views load: a reader who copies the address during an open has the pane it names. It is
	// written before a pane closes, so the entry the reader leaves keeps where they were in that pane.
	const { unwritten } = scope.held;
	scope.held.unwritten = undefined;
	if (unwritten !== undefined) write(scope, unwritten.history, unwritten.route);
	for (const id of live) if (!scope.machine.state.get().desired.has(id)) strip.remove(id);
	let placementChanged = false;
	// U-DECISION: every pane the state names stands as the pass begins and states what it waits for, and its view follows, so a reader sees at once what a press opened. The pass waits
	// for no view's code and for no read of its pane's data, so one that takes long, or doesn't end, holds back neither the panes after it nor a later request.
	for (const d of [...scope.machine.state.get().desired.values()]) {
		const id = Kinds.paneIdOf(d);
		if (live.has(id)) {
			if (updatePane(strip, id, d)) placementChanged = true;
			continue;
		}
		void openPane(scope, strip, d, id);
	}
	settle(scope, strip, placementChanged);
}

/** Lays the strip out as the machine's state names its panes. A maximize describes the panes once each stands: applied as one is placed, the next pane of a restore ends it. */
function settle(scope: TPanesScope, strip: TPaneStrip, placementChanged = false): void {
	const max = [...scope.machine.state.get().desired.values()].find((d) => d.flag === "max");
	strip.settle(max === undefined ? null : Kinds.paneIdOf(max), placementChanged);
}

/** Opens the pane `d` under `id`, which stands at once, and gives its view the pane's data once the view's module has loaded: the data of the latest request for the pane, since a request
 *  during the load reaches no view. The pane states a load that fails, and a read that fails is the page's fault to show. */
async function openPane(scope: TPanesScope, strip: TPaneStrip, d: DesiredPane, id: string): Promise<void> {
	const hooks = scope.held.hooks;
	if (hooks === undefined) throw new Error(`the pane ${id} opens before the page opens its strip`);
	const viewTag = Kinds.tagOf(d, scope.kinds);
	const latest = (): DesiredPane => scope.machine.state.get().desired.get(id) ?? d;
	const page = scope.machine.state.get().pagePanes.get(id);
	const view = await strip.open({
		id,
		label: Kinds.labelOf(d),
		columnType: Kinds.columnTypeOf(d),
		// A pane the page always holds doesn't have a place to close to, so its dock control moves it.
		closable: page === undefined,
		docked: Boolean(d.docked),
		minimized: d.flag === "min",
		viewTag,
		load: () => hooks.load(viewTag),
		seed: (v) => Kinds.seedView(latest(), v),
	});
	if (view === undefined) return;
	settle(scope, strip);
	const attach = hooks.attach[d.paneType] as ((pane: DesiredPane, v: HTMLElement) => Promise<void> | void) | undefined;
	void attach?.(latest(), view);
}

/** Writes the machine's panes into the route, with `route` beside them, once the page has read its panes from the route. */
function write(scope: TPanesScope, history: THistory, route: TRoutePatch = {}): void {
	const state = synced(scope);
	if (!state.read) return;
	const panes = panesOf(state);
	scope.layout.write(panes);
	scope.navigate({ ...route, ...panes }, { history });
}

// C-DECISION: the index is the active pane of an address that names no pane, so such an address doesn't state it, and the address a reader opened a type or a search
// at stays as they opened it.
/** Returns the panes of `state` as the route states them. The route states a page pane only where it stands other than as the page declares it. */
function panesOf(state: TPanesState): TPanesRoute {
	const columns = [...state.desired].flatMap(([id, d]) => {
		const page = state.pagePanes.get(id);
		if (page && Boolean(page.docked) === Boolean(d.docked) && page.flag === d.flag) return [];
		return [`${Kinds.columnEntryOf(d)}${d.docked ? PANE_ENDING.dock : ""}${d.flag ? PANE_ENDING[d.flag] : ""}`];
	});
	const implied = columns.length === 0 && state.active === INDEX_PANE_KEY;
	return { [COLUMN_PARAM]: columns, [ACTIVE_PARAM]: implied ? null : state.active };
}
