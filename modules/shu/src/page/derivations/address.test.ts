import { describe, expect, it } from "vitest";
import { indexMinimizedAtOpening, withPanesOf } from "./address.js";
import { SHU_TAG } from "../../domains/elements.js";

describe("the panes a saved layout restores onto an arrival", () => {
	it("takes the layout's columns and active pane, and keeps the arrival's type and search", () => {
		const restored = new URLSearchParams(withPanesOf("#?label=Invalidation&q=Person", "#?label=StandingQuery&col=shu-unification&active=shu-unification").slice(2));
		expect([restored.get("label"), restored.get("q"), restored.getAll("col"), restored.get("active")]).toEqual([
			"Invalidation",
			"Person",
			[SHU_TAG.UNIFICATION],
			SHU_TAG.UNIFICATION,
		]);
	});
});

describe("the index pane's state at an opening", () => {
	const opening = { shown: 0, indexActive: false, label: null, q: null };

	it("minimizes where the page opens on actuality's views", () => {
		expect(indexMinimizedAtOpening({ ...opening, shown: 1, label: "Invalidation" })).toBe(true);
	});

	it("minimizes for an address that names panes without a type or a search", () => {
		expect(indexMinimizedAtOpening(opening)).toBe(true);
	});

	it("opens for an address that names a type or a search beside other panes", () => {
		expect(indexMinimizedAtOpening({ ...opening, label: "Invalidation" })).toBe(false);
		expect(indexMinimizedAtOpening({ ...opening, q: "Person" })).toBe(false);
	});

	it("keeps the reader's state for an address that names neither a pane nor a query", () => {
		expect(indexMinimizedAtOpening({ ...opening, indexActive: true })).toBeUndefined();
	});
});
