/**
 * The page's panes: a request, a dismissal, an activation and a pane's own control move the pane machine, and the pipeline
 * brings the strip and the address to the machine's state. The address is the panes' state, so the page writes it from the
 * machine before the strip's views load, and reads it at each arrival at an address the page didn't write.
 *
 *   the address  ──┐
 *   a step       ──┼──► the pane machine ──► the strip and the address
 *   a view       ──┘
 */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { Machine } from "@haibun/core/lib/machines/machine.js";
import { INDEX_PANE_KEY } from "../../domains/elements.js";
import * as Address from "../derivations/address.js";
import * as Kinds from "../derivations/pane-kinds.js";
import { newestColumn, PANES_EVENT, type TPagePane, type TPanesEvent, type TPanesState } from "../machines/panes.js";
import type { TPaneControl, TPaneStrip } from "../ports.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { HASH_WRITE, type THashWrite } from "./page-hash.js";

type DesiredPane = Kinds.DesiredPane;

/** What a pane kind's view is given once it attaches: the data its pane carries, as each kind's view takes it. */
export type TPaneAttach = { [K in Kinds.DesiredPaneType]?: (d: Extract<DesiredPane, { paneType: K }>, view: HTMLElement) => Promise<void> | void };

/** What opening a pane calls: the load of its view's module, and what its view is given once it attaches. */
export type TPaneHooks = { load(tag: string): Promise<void>; attach: TPaneAttach };

/** What the page holds of its panes beside the machine: the strip and the hooks it opens panes with, the last address it
 *  wrote, whether a reconcile is under way or requested, and whether a request or a dismissal awaits the address it writes. */
export type TPanesHeld = {
	strip: TPaneStrip | undefined;
	hooks: TPaneHooks | undefined;
	lastWritten: string | undefined;
	reconciling: boolean;
	navigated: boolean;
	requested: boolean /** The layout the first restore applies: the persisted one, set at boot only when the arrival didn't name a pane. */;
	restoreFrom?: string;
};

/** What the pane pipeline reads and writes. */
export type TPanesScope = {
	machine: Machine<TPanesState, TPanesEvent>;
	held: TPanesHeld;
	/** The page's address, which a write changes through a navigation or a replacement of the history's entry. */
	address: { get(): string; write(hash: string, write: THashWrite): void };
	/** The pane the reader acts from, which every view reads. */
	active: ICell<string | null>;
	/** Whether the reader minimized the pane `id` when it was last shown. */
	minimizedBefore(id: string): boolean;
	/** Persists the address the page writes, so an arrival without panes (such as the app's frame recreated by the site
	 *  embedding it) can still restore the reader's columns from the boot snapshot. */
	layout?: { write(hash: string): void };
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

/** Opens the panes on `strip`, with the panes the page always holds. */
export function openStrip(scope: TPanesScope, strip: TPaneStrip, hooks: TPaneHooks, pagePanes: ReadonlyArray<TPagePane>): void {
	scope.held.strip = strip;
	scope.held.hooks = hooks;
	move(scope, { type: PANES_EVENT.DECLARE, pagePanes: new Map(pagePanes.map((page) => [Kinds.paneIdOf(page.pane), { ...page, pane: Kinds.DesiredPaneSchema.parse(page.pane) }])) });
}

/** Takes the change a pane's own control made: a dock moves the pane, and a flag is written into the address, which carries
 *  it to a reload. */
export function control(scope: TPanesScope, id: string, change: TPaneControl): void {
	if ("docked" in change) {
		move(scope, { type: PANES_EVENT.DOCK, id, docked: change.docked });
		navigated(scope);
	} else if (synced(scope).desired.has(id)) {
		move(scope, { type: PANES_EVENT.FLAG, id, flag: change.flag });
		writeAddress(scope, HASH_WRITE.navigation);
	}
}

/** Reads the address into the panes it names, at an arrival at an address the page didn't write. The page's own write already
 *  matches the machine, and a read of it during an open removes the pane being opened. */
/** The panes an address names and the one it makes active, as one value by which two addresses compare. */
const panesNamedBy = (hash: string): string => {
	const params = Address.hashParams(hash);
	return JSON.stringify([params.getAll(Address.COLUMN_PARAM), params.get(Address.ACTIVE_PARAM)]);
};

export function restoreFromAddress(scope: TPanesScope): void {
	// A frame the site recreates arrives without the address the app wrote, so at boot, before any write, this checks
	// whether the arrival didn't name a pane and records the persisted layout to restore. The first restore applies it, puts it
	// back in the address, and consumes it, so a later pane-less arrival the reader made isn't refilled.
	const live = scope.address.get();
	let hash = live;
	let seeded = false;
	if (scope.held.restoreFrom !== undefined) {
		// The persisted layout supplies the panes alone, so a type or a search the arrival names stays in the address.
		const saved = Address.withPanesOf(live, scope.held.restoreFrom);
		scope.held.restoreFrom = undefined;
		if (saved !== live) {
			hash = saved;
			seeded = true;
			scope.held.lastWritten = saved;
			scope.address.write(saved, HASH_WRITE.replacement);
		}
	}
	// A read of the address the page just wrote matches the machine, and a read of it during an open would remove the open pane. An
	// address that changes only what another view writes beside the panes, such as the chat's place, names the panes the machine holds.
	if (!seeded && scope.held.lastWritten !== undefined && panesNamedBy(hash) === panesNamedBy(scope.held.lastWritten)) return;
	const params = Address.hashParams(hash);
	const named = new Map<string, DesiredPane>();
	for (const raw of params.getAll(Address.COLUMN_PARAM)) {
		const d = Kinds.parseColEntry(raw, scope.kinds);
		if (d) named.set(Kinds.paneIdOf(d), withMinimized(scope, d));
	}
	// A page pane the address names stands where the address places it, and one it doesn't name stands as the page declares it.
	const pageStanding = new Map<string, DesiredPane>();
	for (const [id, page] of scope.machine.state.get().pagePanes) {
		const at = named.get(id);
		pageStanding.set(id, at ? ({ ...page.pane, flag: at.flag, docked: at.docked } as DesiredPane) : withMinimized(scope, page.pane));
	}
	const active = params.get(Address.ACTIVE_PARAM);
	move(scope, { type: PANES_EVENT.RESTORE, named, active: active === null ? undefined : active, pageStanding });
	scheduleReconcile(scope);
}

/** Shows a pane, and makes it the active pane. A request for an open pane gives its view what the request carries, since a
 *  view is given its pane's data once, when it attaches. */
export function request(scope: TPanesScope, input: DesiredPane, from?: string): void {
	const pane = Kinds.DesiredPaneSchema.parse(input);
	const id = Kinds.paneIdOf(pane);
	// A view the strip holds takes what the request carries, a view a prune of the same request is about to close included: the
	// request keeps it, so the next pass doesn't open it again and doesn't seed it.
	const view = scope.held.strip?.view(id);
	if (view !== undefined) Kinds.updateView(pane, view);
	move(scope, { type: PANES_EVENT.REQUEST, id, pane, minimizedBefore: scope.minimizedBefore(id), from });
	navigated(scope);
}

/** Shows a pane from the pane `source` is in, as a column after it: the panes after the source close, apart from a pinned
 *  and a docked pane, unless `addToSelection`. Each view that opens a pane opens it here. */
export function requestFrom(scope: TPanesScope, source: Element | Event, input: DesiredPane, addToSelection: boolean): void {
	const after = addToSelection ? undefined : scope.held.strip?.after(source);
	// The panes close from the last, as a reader closes them.
	for (const id of [...(after === undefined ? [] : after)].reverse()) dismiss(scope, id);
	request(scope, input, scope.held.strip?.paneOf(source));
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

/** Makes `id` the active pane, as the strip or a reader chose it. */
export function activate(scope: TPanesScope, id: string): void {
	const before = synced(scope);
	if (move(scope, { type: PANES_EVENT.ACTIVATE, id }) !== before) writeAddress(scope, HASH_WRITE.navigation);
}

/** Closes a pane. A page pane returns to where the page declares it, since the page holds it either way. */
export function dismiss(scope: TPanesScope, id: string): void {
	const state = synced(scope);
	if (!state.desired.has(id)) return;
	if (state.pagePanes.has(id)) scope.held.strip?.close(id);
	move(scope, { type: PANES_EVENT.DISMISS, id });
	navigated(scope);
}

/** Brings the strip to a reader's change of the panes, whose address adds a history entry. */
function navigated(scope: TPanesScope): void {
	scope.held.navigated = true;
	scheduleReconcile(scope);
}

/** Brings the strip to the machine's state once the current pass ends, as many requests in a row ask for one pass. A pass that fails ends
 *  as one that completes does, so a request made during it, or after it, gets its own pass, and its failure is the page's fault to show. */
function scheduleReconcile(scope: TPanesScope): void {
	scope.held.requested = true;
	if (scope.held.reconciling) return;
	scope.held.reconciling = true;
	queueMicrotask(async () => {
		scope.held.requested = false;
		try {
			await reconcile(scope);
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

/** Brings the strip to the machine's state: removes the panes the state doesn't name, writes the address, updates each open
 *  pane, opens each new one, and maximizes the pane the state flags once every pane the state names has attached. */
async function reconcile(scope: TPanesScope): Promise<void> {
	const strip = scope.held.strip;
	if (strip === undefined) return;
	const live = new Set(strip.ids().filter((id) => id !== INDEX_PANE_KEY));
	for (const id of live) if (!scope.machine.state.get().desired.has(id)) strip.remove(id);
	// The address is the view's state, so it is written before the panes' views load: a reader who copies the address during
	// an open has the pane it names.
	// U-DECISION: a reader's request, dismissal or dock adds a history entry, and a restore of the address the history arrived at
	// replaces its entry, so Back and Forward don't add entries.
	const write = scope.held.navigated ? HASH_WRITE.navigation : HASH_WRITE.replacement;
	scope.held.navigated = false;
	writeAddress(scope, write);
	let placementChanged = false;
	// The pass opens the panes the state names as it begins. A request during an open schedules its own pass. The pass doesn't wait for a
	// view's read of its pane's data, so a read that takes long, or doesn't end, holds back neither the panes after it nor a later request.
	// A pane that doesn't open leaves the panes after it to open, and the pass fails with why once they stand.
	const unopened: unknown[] = [];
	for (const d of [...scope.machine.state.get().desired.values()]) {
		const id = Kinds.paneIdOf(d);
		if (live.has(id)) {
			if (updatePane(strip, id, d)) placementChanged = true;
			continue;
		}
		try {
			await openPane(scope, strip, d, id);
		} catch (err) {
			unopened.push(err);
		}
	}
	// A maximize describes the panes once each has attached: applied as one attaches, the next pane of a restore ends it.
	const max = [...scope.machine.state.get().desired.values()].find((d) => d.flag === "max");
	strip.settle(max === undefined ? null : Kinds.paneIdOf(max), placementChanged);
	if (unopened.length > 0) throw new AggregateError(unopened, unopened.map(errorDetail).join("; "));
}

/** Opens the pane `d` under `id`: loads its view's module, makes the pane and its view, and gives the view its pane's data.
 *  Resolves once the pane stands. The view's read of that data ends later, and one that fails is the page's fault to show. */
async function openPane(scope: TPanesScope, strip: TPaneStrip, d: DesiredPane, id: string): Promise<void> {
	const hooks = scope.held.hooks;
	if (hooks === undefined) throw new Error(`the pane ${id} opens before the page opens its strip`);
	const viewTag = Kinds.tagOf(d, scope.kinds);
	await hooks.load(viewTag);
	const page = scope.machine.state.get().pagePanes.get(id);
	const viewAttributes = page === undefined ? {} : page.attributes;
	const view = await strip.open({
		id,
		label: Kinds.labelOf(d),
		columnType: Kinds.columnTypeOf(d),
		// A pane the page always holds doesn't have a place to close to, so its dock control moves it.
		closable: page === undefined,
		docked: Boolean(d.docked),
		minimized: d.flag === "min",
		viewTag,
		viewAttributes,
		seed: (v) => Kinds.seedView(d, v),
	});
	if (view === undefined) return;
	const attach = hooks.attach[d.paneType] as ((pane: DesiredPane, v: HTMLElement) => Promise<void> | void) | undefined;
	void attach?.(d, view);
}

/** Writes the machine's panes and active pane into the address through the history `write` states, once the page has read
 *  its address. A page pane the address names only where it stands other than as the page declares it. */
function writeAddress(scope: TPanesScope, write: THashWrite): void {
	const state = synced(scope);
	if (!state.read) return;
	const base = scope.address.get();
	const params = Address.hashParams(base);
	// The columns and then the active pane end the address, in the order `Address.panesLast` states.
	params.delete(Address.COLUMN_PARAM);
	params.delete(Address.ACTIVE_PARAM);
	for (const [id, d] of state.desired) {
		const page = state.pagePanes.get(id)?.pane;
		if (page && Boolean(page.docked) === Boolean(d.docked) && page.flag === d.flag) continue;
		params.append(Address.COLUMN_PARAM, `${id}${d.docked ? Address.PANE_ENDING.dock : ""}${d.flag ? Address.PANE_ENDING[d.flag] : ""}`);
	}
	if (state.active) params.set(Address.ACTIVE_PARAM, state.active);
	const next = Address.hashOf(params);
	// The address this writes is the page's own, so its arrival doesn't restore the panes again.
	scope.held.lastWritten = next;
	scope.layout?.write(next);
	if (next !== base) scope.address.write(next, write);
}
