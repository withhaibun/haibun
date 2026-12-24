/**
 * The panes restore from an address that names other panes, or another active pane, than the address they last wrote. An address
 * that changes only what another view writes beside the panes, such as the chat's place, leaves the panes and the active pane as
 * they are, so the record a reader selected stays selected.
 */
import { describe, expect, it, vi } from "vitest";
import { machine } from "@haibun/core/lib/machines/machine.js";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { INITIAL_PANES, panesTransition } from "../machines/panes.js";
import type { TPaneStrip } from "../ports.js";
import { openStrip, request, restoreFromAddress, type TPanesScope } from "./panes.js";
import { SHU_TAG } from "../../domains/elements.js";

const WRITTEN = "#?col=shu-monitor-column&active=shu-monitor-column";

/** A scope at the address `hash`, after the panes wrote `WRITTEN`, whose machine refuses each read, as a restore reads it. */
function scopeAt(hash: string): TPanesScope {
	const moved = (): never => {
		throw new Error("the panes moved");
	};
	return {
		machine: { state: { get: moved }, dispatch: moved },
		held: { strip: undefined, hooks: undefined, lastWritten: WRITTEN, reconciling: false, navigated: false, requested: false },
		address: { get: () => hash, write: moved },
		active: { get: moved, set: moved },
		minimizedBefore: () => false,
		kinds: {},
	} as unknown as TPanesScope;
}

describe("a restore of the panes from the address", () => {
	it.each(["#?col=shu-monitor-column&active=shu-monitor-column&chat=1795959955463", "#?chat=1795959955463&col=shu-monitor-column&active=shu-monitor-column"])(
		"leaves the panes as they are at %s, which names the panes and the active pane they wrote",
		(hash) => {
			expect(() => restoreFromAddress(scopeAt(hash))).not.toThrow();
		},
	);

	it("restores the panes at an address that names other panes", () => {
		expect(() => restoreFromAddress(scopeAt("#?active=shu-actions-bar")), "the restore reads the machine").toThrow("the panes moved");
	});
});

describe("the panes a pass opens", () => {
	const ACTIONS = SHU_TAG.ACTIONS_BAR;
	const MISSING = "shu-missing-view";
	const RECORD = "e:File:door-note";
	const NO_SCRIPT = "the view's script isn't served";
	/** The panes at `hash` over a strip that lists what it opened, whose views load through `load` and whose records read through `entity`. */
	function panesAt(at: string, hooks: { load?: (tag: string) => Promise<void>; entity?: () => Promise<void> }) {
		let hash = at;
		const opened: string[] = [];
		const strip = {
			ids: () => opened,
			view: () => undefined,
			paneOf: () => undefined,
			update: () => false,
			open: ({ id }: { id: string }) => Promise.resolve(opened.push(id) && ({} as HTMLElement)),
			settle: () => undefined,
			onControl: () => undefined,
		} as unknown as TPaneStrip;
		const scope: TPanesScope = {
			machine: machine(INITIAL_PANES, panesTransition),
			held: { strip: undefined, hooks: undefined, lastWritten: undefined, reconciling: false, navigated: false, requested: false },
			address: { get: () => hash, write: (next) => void (hash = next) },
			active: new Cell<string | null>(null),
			minimizedBefore: () => false,
			kinds: { recordComponent: () => SHU_TAG.ENTITY_COLUMN, componentTitle: (tag) => tag, idWithoutType: (id) => ({ error: id }) },
		};
		openStrip(scope, strip, { load: hooks.load ?? (() => Promise.resolve()), attach: hooks.entity === undefined ? {} : { entity: hooks.entity } }, [
			{ paneType: "component", tag: ACTIONS, label: "Actions", docked: true },
		]);
		restoreFromAddress(scope);
		return { opened, show: (tag: string) => request(scope, { paneType: "component", tag, label: tag }) };
	}

	it("stand while a record's view still reads, and a pane requested during the read stands too", async () => {
		const reading = Promise.withResolvers<void>();
		const { opened, show } = panesAt("#?col=e%3AFile%3Adoor-note", { entity: () => reading.promise });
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
			const { opened, show } = panesAt("#", { load: (tag) => (tag === MISSING ? Promise.reject(new Error(NO_SCRIPT)) : Promise.resolve()) });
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
