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
import { openStrip, restoreFromAddress, type TPanesScope } from "./panes.js";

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

describe("a restore of a record's pane beside a pane the page always holds", () => {
	it("stands the page's pane while the record's view still reads", async () => {
		const ACTIONS = "shu-actions-bar";
		let hash = "#?col=e%3AFile%3Adoor-note";
		const opened: string[] = [];
		const strip = {
			ids: () => opened,
			open: ({ id }: { id: string }) => Promise.resolve(opened.push(id) && ({} as HTMLElement)),
			settle: () => undefined,
			onControl: () => undefined,
		} as unknown as TPaneStrip;
		const reading = Promise.withResolvers<void>();
		const scope: TPanesScope = {
			machine: machine(INITIAL_PANES, panesTransition),
			held: { strip: undefined, hooks: undefined, lastWritten: undefined, reconciling: false, navigated: false, requested: false },
			address: { get: () => hash, write: (next) => void (hash = next) },
			active: new Cell<string | null>(null),
			minimizedBefore: () => false,
			kinds: { recordComponent: () => "shu-entity-column", componentTitle: (tag) => tag, idWithoutType: (id) => ({ error: id }) },
		};
		openStrip(scope, strip, { load: () => Promise.resolve(), attach: { entity: () => reading.promise } }, [
			{ pane: { paneType: "component", tag: ACTIONS, label: "Actions", docked: true }, attributes: {} },
		]);
		restoreFromAddress(scope);
		await vi.waitFor(() => expect(opened, "the record's pane and then the page's").toEqual(["e:File:door-note", ACTIONS]));
		reading.resolve();
	});
});
