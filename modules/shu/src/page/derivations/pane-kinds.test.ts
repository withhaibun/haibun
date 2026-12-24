// @vitest-environment jsdom
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { describe, expect, it } from "vitest";
import type { TPart } from "@haibun/core/lib/domains/resources.js";
import { columnEntryOf, paneTypeOf, parseColEntry, PANE_KINDS, paneIdOf, seedView, tagOf, updateView, type DesiredPane, type TPaneContext } from "./pane-kinds.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { TPageRefusal } from "../domains/refusal.js";

/** The refusal a test context states of a record's entry that names an id without its type. */
const refusedId = (id: string): TPageRefusal => ({ error: `no type for ${id}` });
/** A context whose catalog doesn't declare a record component, and titles a component by its tag. */
const CONTEXT: TPaneContext = { recordComponent: () => undefined, componentTitle: (tag) => tag, idWithoutType: refusedId };

/** A pane of each kind an address names. The views picker opens from a step's products, so an address doesn't name it. */
const ADDRESSED: DesiredPane[] = [
	{ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: SHU_TAG.MONITOR_COLUMN },
	{ paneType: "entity", persistedAs: "Email", id: "did:example:m-1" },
	{ paneType: "entity", persistedAs: "Email", id: "m-1", selector: { exact: "a quoted passage" } },
	{ paneType: "type", persistedAs: "Issuer" },
	{ paneType: "filter-eq", persistedAs: "Email", predicate: "from", value: "a@b" },
	{ paneType: "filter-prop", persistedAs: "Email", predicate: "folder" },
	{ paneType: "filter-incoming", persistedAs: "Email", subject: "m-1" },
	{ paneType: "filter-query", persistedAs: "Email", expression: "{Email:did:example:m-1, Email:m~2}" },
	{ paneType: "thread", persistedAs: "Email", subject: "m-1" },
	{ paneType: "entity", persistedAs: "SeqPath", id: "1790000000000-1.0.1.2" },
	{ paneType: "step", method: StepMethodSchema.parse("GraphStepper-graphQuery") },
	{ paneType: "action", action: ActionSchema.parse("Read:public") },
	{ paneType: "source", package: "@haibun/core", path: "modules/core/src/a file.ts" },
	{ paneType: "source", package: "@haibun/core", path: "modules/core/src/a file.ts", line: 12 },
	{ paneType: "refused", entry: "m-1", refusal: refusedId("m-1") },
];

describe("the kinds of pane", () => {
	it("round-trips each kind's address and column entry through its parse", () => {
		const kinds = new Set(ADDRESSED.map((d) => d.paneType));
		expect([...kinds].sort(), "every kind an address names has a case").toEqual(
			Object.keys(PANE_KINDS)
				.filter((k) => k !== "views-picker")
				.sort(),
		);
		for (const d of ADDRESSED) {
			const parsed = parseColEntry(columnEntryOf(d), CONTEXT);
			expect(parsed, columnEntryOf(d)).toEqual(d);
			expect(parsed === null ? undefined : paneIdOf(parsed)).toBe(paneIdOf(d));
		}
	});

	it("gives an open component pane's view the data a new request carries, and an open record's view the part it names", () => {
		const view = document.createElement("div") as HTMLElement & { products?: Record<string, unknown>; revealPart?: (part: TPart) => void };
		updateView({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A", data: { goals: [] } }, view);
		expect(view.products).toEqual({ goals: [] });
		const revealed: TPart[] = [];
		view.revealPart = (part) => revealed.push(part);
		updateView({ paneType: "entity", persistedAs: "Email", id: "m-1" }, view);
		updateView({ paneType: "entity", persistedAs: "Email", id: "m-1", selector: { exact: "here" } }, view);
		expect(revealed).toEqual([{ exact: "here" }]);
	});

	it("refuses a record's entry that names an id without its type as a pane that <shu-refusal> shows, and skips an entry without an id", () => {
		const refused = parseColEntry("e:m-1", CONTEXT);
		expect(refused).toEqual({ paneType: "refused", entry: "m-1", refusal: refusedId("m-1") });
		if (refused === null) throw new Error("the entry is refused as a pane");
		expect(tagOf(refused, CONTEXT)).toBe(SHU_TAG.REFUSAL);
		const view = document.createElement("div") as HTMLElement & { refusal?: TPageRefusal };
		seedView(refused, view);
		expect(view.refusal, "the view is given the refusal before it attaches").toEqual(refusedId("m-1"));
		expect(parseColEntry("e:", CONTEXT), "an entry without an id doesn't name a record").toBeNull();
	});

	it("gives a new component pane's view its data before the view attaches, and doesn't give another kind's view data", () => {
		const view = document.createElement("div") as HTMLElement & { products?: Record<string, unknown> };
		seedView({ paneType: "type", persistedAs: "Issuer" }, view);
		expect(view.products).toBeUndefined();
		seedView({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A", data: { goals: [] } }, view);
		expect(view.products).toEqual({ goals: [] });
	});
});

describe("paneTypeOf", () => {
	it("names the type of the records each addressed pane shows, and none for a view, a step or an action", () => {
		const typed = ADDRESSED.filter((pane) => "persistedAs" in pane);
		expect(typed.length).toBeGreaterThan(0);
		for (const pane of typed) expect(paneTypeOf(paneIdOf(pane))).toBe((pane as { persistedAs: string }).persistedAs);
		for (const pane of ADDRESSED.filter((p) => !("persistedAs" in p))) expect(paneTypeOf(paneIdOf(pane))).toBeUndefined();
	});
});
