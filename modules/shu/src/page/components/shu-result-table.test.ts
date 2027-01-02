// @vitest-environment jsdom
/**
 * shu-result-table rendering and interaction that does not need layout. jsdom doesn't have a ResizeObserver, so the
 * inner <shu-virtual-column> renders its plain-list fallback (every row), which lets these tests assert the derived
 * columns, row page targets, selection, group headers, future-dimming, and the sort/row/deselect events. Scroll geometry
 * (thumb, marker jump, O(viewport) window) needs real layout and is covered by shu-scrollbar's tests and the browser e2e.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { beforeEach, describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import "./shu-result-table.js"; // side-effect import runs the module so customElements.define registers the element
import { newPage, rowsDrawn, mounted } from "../../test/setup.js";
import type { ShuResultTable } from "./shu-result-table.js";
import { arrayWindowedSource } from "../derivations/windowed-source.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { WINDOW_CHANGED } from "./shu-virtual-column.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { RDF_STATEMENT } from "@haibun/core/lib/domains/vocabularies.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pageConcern, SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { CORRECTED_FIELD, DERIVATION_UNREAD, MODEL_DERIVED_FIELD, STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { EARL_MODE, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { Access, contextDocumentAddress, haibunNsForHost } from "@haibun/core/lib/domains/resources.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { TASK_UNRESOLVED_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

type Row = Record<string, unknown>;

/** The address of what the table's rows count, which its total links. */
const COLLECTION = "#?label=Person";

function mount(): Promise<ShuResultTable> {
	return mounted(document.createElement(SHU_TAG.RESULT_TABLE) as ShuResultTable, { collection: COLLECTION });
}

const rows = (n: number, type = "Person"): Row[] => Array.from({ length: n }, (_, i) => ({ "@id": recordIri(type, String(i)), "@type": type, name: `n${i}`, age: i }));
const q = (el: ShuResultTable, sel: string): Element[] => Array.from(el.shadowRoot?.querySelectorAll(sel) ?? []);
/** The one element on which a case acts. Absent means the render did not produce it, which is what the case should report. */
const one = (el: ShuResultTable, sel: string): HTMLElement => {
	const found = el.shadowRoot?.querySelector(sel);
	if (!found) throw new Error(`shu-result-table didn't render ${sel}`);
	return found as HTMLElement;
};
const clickEvents = (el: ShuResultTable, name: string): CustomEvent[] => {
	const seen: CustomEvent[] = [];
	el.addEventListener(name, (e) => seen.push(e as CustomEvent));
	return seen;
};

describe("shu-result-table", () => {
	beforeEach(() => {
		newPage();
		declareSpec({ types: ["Person"] });
	});

	it("derives visible columns from the rows and renders a header cell per column", async () => {
		const el = await mount();
		el.setResults(rows(3));
		await rowsDrawn(el);
		const headers = q(el, ".grid-header .th").map((h) => h.textContent.trim());
		expect(headers).toEqual(["age", "name"]); // @id/@type hidden, remaining keys sorted
	});

	it("copies its records as one JSON-LD document an import reads: each by its IRI, under the address of the context, without the calls a read offers, and how many of those there are it holds", async () => {
		const el = await mount();
		const [first, second] = [itemAt(rows(2), 0), itemAt(rows(2), 1)];
		el.setSource({ ...arrayWindowedSource([{ ...first, knows: referenceTo("Person", "1"), _links: {} }, second], []), stated: () => ({ total: 40, saturated: false }) });
		await rowsDrawn(el);
		const copied = await el.copiedRecords();
		const context = contextDocumentAddress(haibunNsForHost(window.location.origin));
		expect(JSON.parse(copied?.text ?? "")).toEqual({
			"@context": context,
			"@graph": [
				{ ...first, id: "0", knows: { "@id": recordIri("Person", "1") } },
				{ ...second, id: "1" },
			],
		});
		expect(copied?.of).toBe("2 of 40 records");
		expect(await el.copied(), "a copy of several records takes the same document").toEqual(copied);
	});

	it("renders one row per result with query-row-first on the first and query-row on the rest", async () => {
		const el = await mount();
		el.setResults(rows(4));
		await rowsDrawn(el);
		expect(q(el, targetSelector(SHU_TARGETS["query-row-first"]))).toHaveLength(1);
		expect(q(el, targetSelector(SHU_TARGETS["query-row"]))).toHaveLength(3);
		expect(q(el, ".clickable-row")).toHaveLength(4);
	});

	it("shows the total from the source count", async () => {
		const el = await mount();
		el.setResults(rows(7));
		await rowsDrawn(el);
		const total = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["query-total"]));
		expect((total?.textContent ?? "").trim()).toBe("7 records");
		expect(total?.getAttribute("href"), "the total links what it counts").toBe(COLLECTION);
	});

	it("selects a row on click, dispatches row-click, and marks it selected", async () => {
		const el = await mount();
		el.setResults(rows(3));
		await rowsDrawn(el);
		const events = clickEvents(el, SHU_EVENT.ROW_CLICK);
		const firstRow = one(el, ".clickable-row");
		firstRow.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		expect(events).toHaveLength(1);
		expect(itemAt(events, 0).detail.individualId).toBe("0");
		expect(el.getSelectedIds().has("0")).toBe(true);
		expect(one(el, ".clickable-row").classList.contains("selected")).toBe(true);
	});

	it("declares its rows as column items, moves among them by key, and selects a focused row by Enter as a press does", async () => {
		const el = await mount();
		el.setResults(rows(3));
		await rowsDrawn(el);
		const [first, second, third] = el.items();
		if (first === undefined || second === undefined || third === undefined) throw new Error("the table shows three rows");
		expect(first.tabIndex, "a row is reached through the column's one tab stop").toBe(-1);
		expect(await el.itemAfterKey(first, "ArrowDown")).toBe(second);
		expect(await el.itemAfterKey(first, "End")).toBe(third);
		expect(await el.itemAfterKey(first, "ArrowUp"), "before the first row, the reader stays").toBe(first);
		const events = clickEvents(el, SHU_EVENT.ROW_CLICK);
		second.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		expect(events.map((e) => e.detail.individualId)).toEqual(["1"]);
	});

	it("clicking the only selected row again clears the selection", async () => {
		const el = await mount();
		el.setResults(rows(2));
		await rowsDrawn(el);
		const row = () => one(el, ".clickable-row");
		row().dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		row().dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		expect(el.getSelectedIds().size).toBe(0);
	});

	it("ctrl-click adds to the selection instead of replacing it", async () => {
		const el = await mount();
		el.setResults(rows(3));
		await rowsDrawn(el);
		const items = q(el, ".clickable-row") as HTMLElement[];
		itemAt(items, 0).dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		itemAt(items, 1).dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
		await rowsDrawn(el);
		expect([...el.getSelectedIds()].sort()).toEqual(["0", "1"]);
	});

	it("an empty-area click deselects and dispatches a deselect row-click", async () => {
		const el = await mount();
		el.setResults(rows(2));
		await rowsDrawn(el);
		one(el, ".clickable-row").dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		const events = clickEvents(el, SHU_EVENT.ROW_CLICK);
		one(el, ".results-area").dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		expect(el.getSelectedIds().size).toBe(0);
		expect(events.at(-1)?.detail.deselect).toBe(true);
	});

	it("a sortable header's button dispatches sort-change toggling the order, and its header states the order it sorts by", async () => {
		const el = await mount();
		el.setSortableFields(["name"]);
		el.setResults(rows(2));
		await rowsDrawn(el);
		const events = clickEvents(el, SHU_EVENT.SORT_CHANGE);
		const nameHeader = one(el, '.grid-header [role="columnheader"][data-field="name"]');
		expect(nameHeader.getAttribute("aria-sort"), "a sortable column the read doesn't sort by").toBe("none");
		one(el, '[data-field="name"] button').click();
		expect(events).toHaveLength(1);
		expect(itemAt(events, 0).detail).toEqual({ field: "name", order: "asc" });
		el.updateState({ sortBy: "name", sortOrder: "desc" });
		await rowsDrawn(el);
		expect(one(el, '[data-field="name"]').getAttribute("aria-sort")).toBe("descending");
	});

	it("a non-sortable header is inert text without a sort state", async () => {
		const el = await mount();
		el.setSortableFields([]); // the fields aren't sortable
		el.setResults(rows(2));
		await rowsDrawn(el);
		const events = clickEvents(el, SHU_EVENT.SORT_CHANGE);
		const header = q(el, '.grid-header [role="columnheader"]')[0] as HTMLElement;
		header.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(events).toHaveLength(0);
		expect(header.querySelector("button")).toBeNull();
		expect(header.hasAttribute("aria-sort")).toBe(false);
	});

	it("states the table pattern's roles: a table of rows, a columnheader per column, and a cell per value", async () => {
		const el = await mount();
		el.setResults(rows(2));
		await rowsDrawn(el);
		const table = one(el, '[role="table"]');
		expect(table.getAttribute("aria-rowcount"), "the header row and each record's row").toBe("3");
		expect(q(el, '[role="columnheader"]').map((h) => h.textContent.trim())).toEqual(["age", "name"]);
		expect(q(el, '[role="table"] [role="rowgroup"] .clickable-row'), "the rows in their rowgroup, which the rail doesn't enter").toHaveLength(2);
		expect(one(el, SHU_TAG.SCROLLBAR).getAttribute("aria-hidden")).toBe("true");
		const dataRows = q(el, '.clickable-row[role="row"]');
		expect(dataRows).toHaveLength(2);
		expect(dataRows.map((row) => row.querySelectorAll('[role="cell"]').length)).toEqual([2, 2]);
	});

	it("gives a column of instants the wider floor and lets its dates wrap rather than cut them", async () => {
		const el = await mount();
		el.setResults(rows(2).map((row) => ({ ...row, published: "2025-11-29T12:34:00.000Z" })));
		await rowsDrawn(el);
		expect(one(el, ".results-area").style.getPropertyValue("--result-cols")).toContain("minmax(calc(12 * var(--shu-font-md)), 1fr)");
		const cells = q(el, ".clickable-row .td.instant");
		expect(cells, "one instant cell per row").toHaveLength(2);
	});

	it("heads each @type group of a multi-type set, the first included", async () => {
		const el = await mount();
		el.setResults([...rows(2, "Person"), ...rows(2, "Place")]);
		await rowsDrawn(el);
		const groups = q(el, ".group-header").map((g) => g.textContent.trim());
		expect(groups).toEqual([`${SHU_SYMBOLS.group.glyph} Person`, `${SHU_SYMBOLS.group.glyph} Place`]);
	});

	it("heads each run of rows by the declared field it groups by, naming a status by its word", async () => {
		const el = await mount();
		const statuses = ["schema:ActiveActionStatus", "schema:ActiveActionStatus", "schema:CompletedActionStatus"];
		el.setResults(rows(3, "Action").map((row, i) => ({ ...row, actionStatus: statuses[i] })));
		el.updateState({ groupBy: "actionStatus" });
		await rowsDrawn(el);
		expect(q(el, ".group-header").map((g) => g.textContent.trim())).toEqual([`${SHU_SYMBOLS.group.glyph} active`, `${SHU_SYMBOLS.group.glyph} completed`]);
		const items = q(el, ".group-header").map((g) => g.parentElement);
		expect(
			items.map((item) => item?.querySelectorAll(".clickable-row").length),
			"the virtualizer places a heading in the element of the row it heads",
		).toEqual([1, 1]);
	});

	it("states how many records each group holds where the read counted them", async () => {
		const el = await mount();
		const statuses = ["schema:ActiveActionStatus", "schema:ActiveActionStatus", "schema:CompletedActionStatus"];
		el.setResults(rows(3, "Action").map((row, i) => ({ ...row, actionStatus: statuses[i] })));
		el.updateState({ groupBy: "actionStatus", groupCounts: { "schema:ActiveActionStatus": 12 } });
		await rowsDrawn(el);
		expect(q(el, ".group-header").map((g) => g.querySelector(".group-count")?.textContent.trim())).toEqual(["12 records", undefined]);
	});

	it("pins the heading of the group the first row in view is part of, once that group's own heading is scrolled past", async () => {
		const el = await mount();
		const statuses = ["schema:ActiveActionStatus", "schema:ActiveActionStatus", "schema:CompletedActionStatus"];
		el.setResults(rows(3, "Action").map((row, i) => ({ ...row, actionStatus: statuses[i] })));
		el.updateState({ groupBy: "actionStatus" });
		await rowsDrawn(el);
		const pinned = () => q(el, ".group-header.pinned").map((g) => g.textContent.trim());
		const scrollTo = async (first: number) => {
			one(el, SHU_TAG.VIRTUAL_COLUMN).dispatchEvent(new CustomEvent(WINDOW_CHANGED, { detail: { first, visible: 1, total: 3 }, bubbles: true, composed: true }));
			await rowsDrawn(el);
		};
		expect(pinned(), "the first row heads its own group").toEqual([]);
		await scrollTo(1);
		expect(pinned()).toEqual([`${SHU_SYMBOLS.group.glyph} active`]);
		await scrollTo(2);
		expect(pinned(), "a row that starts a group shows its own heading").toEqual([]);
	});

	it("shows a selected row's detail for its record and row", async () => {
		const el = await mount();
		el.setResults(rows(2));
		await rowsDrawn(el);
		one(el, ".clickable-row").dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await rowsDrawn(el);
		const details = q(el, SHU_TAG.ROW_DETAIL) as (HTMLElement & { record?: unknown; row?: Row })[];
		expect(details, "only the selected row shows its detail").toHaveLength(1);
		expect(itemAt(details, 0).record).toEqual({ label: "Person", id: "0" });
		expect(itemAt(details, 0).row?.name).toBe("n0");
		el.selectRecords(["0", "1"]);
		await rowsDrawn(el);
		expect(q(el, SHU_TAG.ROW_DETAIL), "several selected rows offer their calls once, beside their count").toHaveLength(0);
	});

	it("keeps each row's element with its record as a record arrives above it, and draws a record its source lists twice in both places", async () => {
		const el = await mount();
		const listed = rows(3);
		const source = arrayWindowedSource<Row>(listed.slice(0, 2), []);
		el.setSource(source);
		await rowsDrawn(el);
		const rowOf = (id: string) => one(el, `.clickable-row[data-individual-id="${id}"]`);
		rowOf("1").click();
		await rowsDrawn(el);
		const [row, detail] = [rowOf("1"), one(el, SHU_TAG.ROW_DETAIL)];
		source.set([itemAt(listed, 2), ...listed.slice(0, 2)]);
		await rowsDrawn(el);
		expect(rowOf("1"), "the record's row is the element it was").toBe(row);
		expect(one(el, SHU_TAG.ROW_DETAIL), "its detail holds what the reader typed there").toBe(detail);
		source.set([itemAt(listed, 1), ...listed]);
		await rowsDrawn(el);
		expect(q(el, ".clickable-row").map((shown) => shown.getAttribute("data-individual-id"))).toEqual(["1", "0", "1", "2"]);
	});

	it("doesn't show a group header for a single-type set", async () => {
		const el = await mount();
		el.setResults(rows(5, "Person"));
		await rowsDrawn(el);
		expect(q(el, ".group-header")).toHaveLength(0);
	});

	it("drives the same render from an external windowed source", async () => {
		const el = await mount();
		const src = arrayWindowedSource<Row>(rows(3), []);
		el.setSource(src);
		await rowsDrawn(el);
		expect(q(el, ".clickable-row")).toHaveLength(3);
		expect((el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["query-total"]))?.textContent ?? "").trim()).toBe("3 records");
	});

	it("re-renders when the external source appends (a live re-query)", async () => {
		const el = await mount();
		const src = arrayWindowedSource<Row>(rows(2), []);
		el.setSource(src);
		await rowsDrawn(el);
		expect(q(el, ".clickable-row")).toHaveLength(2);
		src.set(rows(6));
		await rowsDrawn(el);
		expect(q(el, ".clickable-row")).toHaveLength(6);
	});

	it("renders a cell that names another individual as a reference to open, not as text", async () => {
		const el = await mount();
		el.setResults([
			{
				"@id": recordIri(RDF_STATEMENT, "1"),
				"@type": RDF_STATEMENT,
				subject: { "@id": "tests/a.feature.ts", "@type": "Document" },
				predicate: "citesAsEvidence",
				outcome: "passed",
			},
		]);
		await rowsDrawn(el);
		const refs = q(el, SHU_TAG.REF);
		expect(refs).toHaveLength(1);
		expect(JSON.parse(itemAt(refs, 0).getAttribute("linkTarget") ?? "{}")).toEqual({ persistedAs: "Document", id: "tests/a.feature.ts" });
		expect(q(el, ".td").some((cell) => cell.textContent.includes("passed"))).toBe(true);
	});

	it.each([
		{ form: "typed record IRIs", reference: (id: string) => ({ "@id": recordIri("Email", id), "@type": "Email" }) },
		{ form: "typed CURIE references", reference: (id: string) => referenceTo("Email", id) },
	])("links every record in a reference list and a scalar whose field declares an edge ($form)", async ({ reference }) => {
		declareSpec({ types: ["Email", "SeqPath"], edgeRanges: { Email: { wasGeneratedBy: ["SeqPath"] } } });
		const el = await mount();
		el.setResults([{ "@id": recordIri("Email", "m1"), "@type": "Email", inReplyTo: reference("m0"), references: [reference("m0"), reference("m2")], wasGeneratedBy: "0.1.2" }]);
		await rowsDrawn(el);
		expect(q(el, SHU_TAG.REF).map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"))).toEqual([
			{ persistedAs: "Email", id: "m0" },
			{ persistedAs: "Email", id: "m0" },
			{ persistedAs: "Email", id: "m2" },
			{ persistedAs: "SeqPath", id: "0.1.2" },
		]);
		expect(el.shadowRoot?.textContent).not.toContain("[object Object]");
	});

	it("renders structured literals as their structure and scalar lists as text without inventing record links", async () => {
		const el = await mount();
		el.setResults([{ ...itemAt(rows(1), 0), metadata: { matches: 2 }, flags: [true, false], missing: null }]);
		await rowsDrawn(el);
		const cells = q(el, ".td").map((cell) => cell.textContent);
		const structure = q(el, ".td .json-disclosure");
		expect(structure, "the object is a disclosure of its fields").toHaveLength(1);
		expect(itemAt(structure, 0).hasAttribute("open"), "closed, so the row stays one line").toBe(false);
		expect(
			cells.filter((cell) => cell.trim().startsWith("{")),
			"no cell shows an object as its raw JSON text",
		).toEqual([]);
		expect(cells).toContain("true, false");
		expect(cells).toContain("");
		expect(q(el, SHU_TAG.REF)).toHaveLength(0);
	});

	it("states each prerequisite a row's read found unheld as a reference, in its column, and not as a refused call", async () => {
		const el = await mount();
		const absent = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: "Action", id: "absent" } };
		el.setResults([{ "@id": recordIri("Action", "a1"), "@type": "Action", name: "a1", [TASK_UNRESOLVED_FIELD]: [absent] }]);
		await rowsDrawn(el);
		const [statement, ...others] = q(el, concernSelector(pageConcern("reference-statement")));
		expect(others).toEqual([]);
		expect(JSON.parse(statement?.querySelector(`${SHU_TAG.REF}[kind="entity"]`)?.getAttribute("linkTarget") ?? "null")).toEqual(absent.ref);
		expect(q(el, SHU_TAG.REFUSAL)).toHaveLength(0);
	});

	it("renders a row that doesn't state the prerequisites its read found, beside one that does", async () => {
		const el = await mount();
		el.setResults([
			{ "@id": recordIri("Action", "a1"), "@type": "Action", name: "a1", [TASK_UNRESOLVED_FIELD]: [] },
			{ "@id": recordIri("Action", "a2"), "@type": "Action", name: "a2" },
		]);
		await rowsDrawn(el);
		expect(q(el, SHU_TAG.REFUSAL)).toHaveLength(0);
		expect(q(el, ".clickable-row")).toHaveLength(2);
	});

	it("shows a type's id field beside the fixed field in pairs mode, where the id field isn't the first field", async () => {
		declareSpec({ types: ["Email"], idFields: { Email: "messageId" }, rels: { Email: { sender: "attributedTo", messageId: "identifier", folder: "context" } } });
		const el = await mount();
		el.setResults([{ "@id": recordIri("Email", "m1"), "@type": "Email", sender: "a@example.org", messageId: "m1", folder: "INBOX" }]);
		el.updateState({ displayMode: "pairs", fixedProperty: "folder" });
		await rowsDrawn(el);
		expect(q(el, ".grid-header .th").map((h) => h.textContent.trim())).toEqual(["messageId", "folder"]);
	});

	it("shows on a row that a model took part in it, and nothing where none did or the read doesn't state it, without a column of it", async () => {
		const [derived, plain, unread] = rows(3);
		const el = await mount();
		el.setResults([
			{ ...derived, [MODEL_DERIVED_FIELD]: { verdict: VERDICT.proved, influences: [{ id: "i-1", agent: "example:thinker" }] } },
			{ ...plain, [MODEL_DERIVED_FIELD]: { verdict: VERDICT.refuted } },
			{ ...unread, [MODEL_DERIVED_FIELD]: { verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.unreadable } },
		]);
		await rowsDrawn(el);
		expect(q(el, ".grid-header .th").map((h) => h.textContent.trim())).toEqual(["age", "name"]);
		const badge = one(el, targetSelector(SHU_TARGETS["record-model-derived"]("0")));
		expect(badge.getAttribute("aria-label")).toBe(`${BADGE_STATE.modelDerived}: example:thinker took part in what it states`);
		for (const row of ["1", "2"]) expect(q(el, targetSelector(SHU_TARGETS["record-model-derived"](row)))).toHaveLength(0);
	});

	it("shows the refuted badge on a row whose read states a held correction, and none on a row whose read states none or didn't read one, without a column of it", async () => {
		const correction = {
			assertion: "a-1",
			assertedBy: "did:key:reader",
			mode: EARL_MODE.manual,
			outcome: EARL_OUTCOME.failed,
			generatedAtTime: "2026-12-07T00:00:00.000Z",
			accessLevel: Access.confidential,
		};
		const [corrected, standing, held] = rows(3);
		const el = await mount();
		el.setResults([
			{ ...corrected, [CORRECTED_FIELD]: { correction } },
			{ ...standing, [CORRECTED_FIELD]: { correction: null } },
			{ ...held, [CORRECTED_FIELD]: { unread: STALENESS_UNREAD.heldCopy } },
		]);
		await rowsDrawn(el);
		expect(q(el, ".grid-header .th").map((h) => h.textContent.trim())).toEqual(["age", "name"]);
		const badge = one(el, targetSelector(SHU_TARGETS["record-correction"]("0")));
		expect(badge.getAttribute("aria-label")).toBe(`${BADGE_STATE.refuted}: did:key:reader corrected its claim at 2026-12-07T00:00:00.000Z`);
		expect(badge.closest(".td"), "in the row's first cell").toBe(q(el, ".clickable-row .td")[0]);
		expect(q(el, targetSelector(SHU_TARGETS["record-correction"]("1")))).toHaveLength(0);
		expect(q(el, targetSelector(SHU_TARGETS["record-correction"]("2")))).toHaveLength(0);
	});
});
