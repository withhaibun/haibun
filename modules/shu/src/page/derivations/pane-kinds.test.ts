// @vitest-environment jsdom
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { describe, expect, it } from "vitest";
import { PANE_ENDING } from "./address.js";
import type { TPart } from "@haibun/core/lib/domains/resources.js";
import { malformedHrefRefusal, partNotValidRefusal } from "@haibun/core/lib/mdld/domains/typed-links.js";
import {
	addressWithoutTypeRefusal,
	columnEntryOf,
	entryWithoutPaneRefusal,
	paneIdOfEntry,
	paneTypeOf,
	parseColEntry,
	PANE_KINDS,
	paneIdOf,
	seedView,
	tagOf,
	updateView,
	type DesiredPane,
	type TPaneContext,
} from "./pane-kinds.js";
import { SHU_TAG } from "../../domains/elements.js";
import { PAGE_AGAIN, type TPageRefusal } from "../domains/refusal.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

/** The refusal a test context states of an entry, by why it opens no pane. */
const refusedFor = (error: string): TPageRefusal => ({ error, remedy: PAGE_AGAIN });
/** A context whose catalog doesn't declare a record component, and whose page has the module's own components, each titled by its tag. */
const CONTEXT: TPaneContext = { recordComponent: () => undefined, componentTitle: (tag) => (Object.values<string>(SHU_TAG).includes(tag) ? tag : undefined), refused: refusedFor };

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
	{ paneType: "step", method: stepMethodName("GraphStepper", "graphQuery") },
	{ paneType: "path", plan: "TestCase:urn:feature:a config.json#features/a~2.ts" },
	{ paneType: "action", action: ActionSchema.parse(`Read:${Access.unrestricted}`) },
	{ paneType: "source", package: "@haibun/core", path: "modules/core/src/a file.ts" },
	{ paneType: "source", package: "@haibun/core", path: "modules/core/src/a file.ts", line: 12 },
	{ paneType: "refused", entry: "e:m-1", refusal: refusedFor(addressWithoutTypeRefusal("m-1")) },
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
			expect(paneIdOf(parsed)).toBe(paneIdOf(d));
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

	it("refuses a record's entry that names an id without its type as a pane that <shu-refusal> shows", () => {
		const refused = parseColEntry("e:m-1", CONTEXT);
		expect(refused).toEqual({ paneType: "refused", entry: "e:m-1", refusal: refusedFor(addressWithoutTypeRefusal("m-1")) });
		expect(tagOf(refused, CONTEXT)).toBe(SHU_TAG.REFUSAL);
		const view = document.createElement("div") as HTMLElement & { refusal?: TPageRefusal };
		seedView(refused, view);
		expect(view.refusal, "the view is given the refusal before it attaches").toEqual(refusedFor(addressWithoutTypeRefusal("m-1")));
	});

	it.each([
		{ names: "the index, which the page always shows", entry: "query" },
		{ names: "a component the page doesn't have", entry: "acme-absent" },
		{ names: "a word with a space", entry: "Bad Tag" },
		{ names: "a component by its class", entry: "ShuGraphView" },
		{ names: "a filter without its value", entry: "f:Email:from" },
		{ names: "a step by no method", entry: "def:not a method" },
		{ names: "a source without its path", entry: "src:@haibun/core" },
		{ names: "a type by an empty name", entry: "type:" },
		{ names: "a record of a type without a name", entry: "e::m-1" },
		{ names: "a record without its id", entry: "e:Email:" },
		{ names: "the records of a type without a name", entry: "p::count" },
		{ names: "a thread of no record", entry: "t:Email:" },
	])("refuses an entry that names $names as a pane, where the entry places it", ({ entry }) => {
		expect(parseColEntry(`${entry}~min`, CONTEXT)).toEqual({ paneType: "refused", entry, refusal: refusedFor(entryWithoutPaneRefusal(entry)), flag: "min" });
		expect(paneIdOfEntry(`${entry}~min`), "the entry names the pane the page holds").toBe(paneIdOf(parseColEntry(entry, CONTEXT)));
		expect(paneTypeOf(entry), "a refused pane's head links to no type").toBeUndefined();
	});

	it.each(Object.values(PANE_ENDING))("refuses the entry %s, an ending that follows no pane, as the entry states it", (ending) => {
		expect(parseColEntry(ending, CONTEXT)).toEqual({ paneType: "refused", entry: ending, refusal: refusedFor(entryWithoutPaneRefusal(ending)) });
		expect(paneIdOfEntry(ending)).toBe(paneIdOf(parseColEntry(ending, CONTEXT)));
	});

	it.each([
		{ names: "a passage whose percent-encoding is malformed", part: "text=50%", reason: malformedHrefRefusal("50%") },
		{ names: "a part a record doesn't have", part: "shelf=2", reason: partNotValidRefusal("shelf=2") },
	])("refuses a record's entry that names $names as a pane, at the entry the address states", ({ part, reason }) => {
		const entry = `e:Email:m-1:~:${part}`;
		const refused = parseColEntry(entry, CONTEXT);
		expect(refused).toEqual({ paneType: "refused", entry, refusal: refusedFor(reason) });
		expect(paneIdOfEntry(entry), "the entry names the pane the page holds").toBe(paneIdOf(refused));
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
