/**
 * The panes follow the page's route: they restore where it states other panes, or another active pane, than the machine holds. A route that changes only what
 * another view states beside the panes, such as the chat's place, leaves the panes and the active pane as they are, so the record a reader selected
 * stays selected.
 */
import { PAGE_AGAIN } from "../domains/refusal.js";
import { describe, expect, it, vi } from "vitest";
import { machine } from "@haibun/core/lib/machines/machine.js";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { INITIAL_PANES, panesTransition } from "../machines/panes.js";
import type { TPaneControl, TPaneStrip } from "../ports.js";
import { dismiss, openStrip, request, type TPanesScope } from "./panes.js";
import { SHU_TAG } from "../../domains/elements.js";
import { patched } from "../derivations/address.js";
import { HISTORY, INITIAL_ROUTE, type THistory, type TPanesRoute, type TRoutePatch, type TRouteState } from "../domains/route.js";

const ACTIONS = SHU_TAG.ACTIONS_BAR;
const MISSING = "shu-missing-view";
const RECORD = "e:File:door-note";
const NO_SCRIPT = "the view's script isn't served";

/** The panes of a page at the route `stated`, over a strip that lists the panes it holds, whose views load through `load` and whose records read through
 *  `entity`. */
function panesAt(stated: TRoutePatch, hooks: { load?: (tag: string) => Promise<void>; entity?: () => Promise<void> } = {}, layout?: TPanesRoute) {
	const opened: string[] = [];
	let press = (_id: string, _change: TPaneControl): void => undefined;
	const strip = {
		ids: () => [...opened],
		view: () => undefined,
		paneOf: () => undefined,
		update: () => false,
		remove: (id: string) => void opened.splice(opened.indexOf(id), 1),
		open: ({ id }: { id: string }) => Promise.resolve(opened.push(id) && ({} as HTMLElement)),
		settle: () => undefined,
		onControl: (fn: typeof press) => void (press = fn),
	} as unknown as TPaneStrip;
	const route = new Cell<TRouteState>(patched(INITIAL_ROUTE, stated));
	const writes: Array<[THistory, TRoutePatch]> = [];
	const active = new Cell<string | null>(null);
	let persisted = layout;
	const scope: TPanesScope = {
		machine: machine(INITIAL_PANES, panesTransition),
		held: { strip: undefined, hooks: undefined, unfollow: undefined, unwritten: undefined, reconciling: false, requested: false },
		route,
		navigate: (patch, { history }) => {
			const next = patched(route.get(), patch);
			if (JSON.stringify(next) === JSON.stringify(route.get())) return;
			writes.push([history, patch]);
			route.set(next);
		},
		reports: () => undefined,
		active,
		minimizedBefore: () => false,
		layout: { read: () => persisted, write: (panes) => void (persisted = panes) },
		kinds: { recordComponent: () => SHU_TAG.ENTITY_COLUMN, componentTitle: (tag) => tag, refused: (error) => ({ error, remedy: PAGE_AGAIN }) },
	};
	openStrip(scope, strip, { load: hooks.load ?? (() => Promise.resolve()), attach: hooks.entity === undefined ? {} : { entity: hooks.entity } }, [
		{ paneType: "component", tag: ACTIONS, label: "Actions", docked: true },
	]);
	return {
		opened,
		writes,
		active,
		route: () => route.get(),
		persisted: () => persisted,
		stop: () => scope.held.unfollow?.(),
		follow: (fn: () => void) => route.subscribe(fn),
		/** The page arrives at a route changed by `patch`, as at Back. */
		arrive: (patch: TRoutePatch) => route.set(patched(route.get(), patch)),
		show: (tag: string, beside?: TRoutePatch) => request(scope, { paneType: "component", tag, label: tag }, beside),
		close: (id: string) => dismiss(scope, id),
		press: (id: string, change: TPaneControl) => press(id, change),
		/** Waits for the pass under way to end. */
		settled: () => vi.waitFor(() => expect([scope.held.reconciling, scope.held.unwritten]).toEqual([false, undefined])),
	};
}

describe("the panes and the page's route", () => {
	const MONITOR = SHU_TAG.MONITOR_COLUMN;
	const GRAPH = SHU_TAG.POLYMORPHIC_GRAPH_VIEW;

	it("follow a route that states other panes, without adding an entry, and stay at one that changes another parameter", async () => {
		const page = panesAt({ col: [MONITOR], active: MONITOR });
		await page.settled();
		expect(page.writes, "the route states what the page shows").toEqual([]);
		page.arrive({ "ask-at": 1795959955463 });
		await page.settled();
		expect([page.opened, page.active.get()]).toEqual([[MONITOR, ACTIONS], MONITOR]);
		page.arrive({ col: [GRAPH], active: GRAPH });
		await page.settled();
		expect([page.opened, page.active.get(), page.writes]).toEqual([[ACTIONS, GRAPH], GRAPH, []]);
	});

	it("write a request, with what it states beside the panes, and a dismissal in one entry each, before the panes' views load", async () => {
		const loading = Promise.withResolvers<void>();
		const page = panesAt({}, { load: (tag) => (tag === GRAPH ? loading.promise : Promise.resolve()) });
		await page.settled();
		page.show(GRAPH, { scene: "proof" });
		await vi.waitFor(() => expect(page.writes).toEqual([[HISTORY.push, { scene: "proof", col: [GRAPH], active: GRAPH }]]));
		expect(page.opened, "the view is still loading").not.toContain(GRAPH);
		loading.resolve();
		await page.settled();
		page.close(GRAPH);
		await page.settled();
		expect(page.writes.map(([history]) => history)).toEqual([HISTORY.push, HISTORY.push]);
		expect(page.route()).toMatchObject({ scene: "proof", col: [] });
	});

	it("write an activation in place of the entry, and a pane's own control in a new one", async () => {
		const page = panesAt({ col: [MONITOR, GRAPH], active: MONITOR });
		await page.settled();
		page.active.set(GRAPH);
		expect(page.writes).toEqual([[HISTORY.replace, { col: [MONITOR, GRAPH], active: GRAPH }]]);
		page.press(MONITOR, { flag: "min" });
		await page.settled();
		expect(page.writes.at(-1)).toEqual([HISTORY.push, { col: [`${MONITOR}~min`, GRAPH], active: GRAPH }]);
	});

	it("take the layout the page last showed where the route states no column, and state it in place of the entry", async () => {
		const page = panesAt({ label: "Invalidation" }, {}, { col: [GRAPH], active: GRAPH });
		await page.settled();
		expect(page.writes).toEqual([[HISTORY.replace, { col: [GRAPH], active: GRAPH }]]);
		expect([page.route().label, page.opened, page.persisted()]).toEqual(["Invalidation", [GRAPH, ACTIONS], { col: [GRAPH], active: GRAPH }]);
	});

	it("stand until the route states that one closed, so the entry a reader leaves keeps where they were in it", async () => {
		const page = panesAt({ col: [MONITOR], active: MONITOR });
		await page.settled();
		const standing: string[][] = [];
		page.follow(() => standing.push([...page.opened]));
		page.close(MONITOR);
		await page.settled();
		expect([standing, page.opened]).toEqual([[[MONITOR, ACTIONS]], [ACTIONS]]);
	});

	it("stay as they are once the strip stops following the route", async () => {
		const page = panesAt({ col: [MONITOR], active: MONITOR });
		await page.settled();
		page.stop();
		page.arrive({ col: [GRAPH], active: GRAPH });
		await page.settled();
		expect(page.opened).toEqual([MONITOR, ACTIONS]);
	});
});

describe("the panes a pass opens", () => {
	it("stand while a record's view still reads, and a pane requested during the read stands too", async () => {
		const reading = Promise.withResolvers<void>();
		const { opened, show } = panesAt({ col: [RECORD] }, { entity: () => reading.promise });
		await vi.waitFor(() => expect(opened, "the record's pane and then the page's").toEqual([RECORD, ACTIONS]));
		show(SHU_TAG.UNIFICATION);
		await vi.waitFor(() => expect(opened).toEqual([RECORD, ACTIONS, SHU_TAG.UNIFICATION]));
		reading.resolve();
	});

	it("stand beside a pane whose view doesn't load, whose failure reaches the page, and a pane requested after it stands", async () => {
		const faults: string[] = [];
		const onFault = (err: unknown) => void faults.push(String(err));
		process.on("unhandledRejection", onFault);
		try {
			const { opened, show } = panesAt({}, { load: (tag) => (tag === MISSING ? Promise.reject(new Error(NO_SCRIPT)) : Promise.resolve()) });
			await vi.waitFor(() => expect(opened).toEqual([ACTIONS]));
			show(MISSING);
			await vi.waitFor(() => expect(faults.join()).toContain(NO_SCRIPT));
			show(SHU_TAG.UNIFICATION);
			await vi.waitFor(() => expect(opened).toEqual([ACTIONS, SHU_TAG.UNIFICATION]));
		} finally {
			process.off("unhandledRejection", onFault);
		}
	});
});
