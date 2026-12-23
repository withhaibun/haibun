// @vitest-environment jsdom
/**
 * A passage a reader selects in a column offers Ask about it and an annotation of it, the same way in every column, and each control
 * carries the record the passage is of. A column's field offers nothing today: only an annotated body offers a note on a selection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShuColumnPane } from "./shu-column-pane.js";
import type { ShuSelectionOffers } from "./shu-selection-offers.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { persistedTypeDefinition, serveThePage, newPage, stepsShown, TestConduit } from "../../test/setup.js";
import { declareCatalog, declareRegistry } from "../../test/catalog-fixture.js";
import { installAuthority, installConduit } from "../root.js";
import { authorityPort } from "../authority/controllers/page-authority-controller.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { barModeLabel } from "../derivations/step-input.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const WIDGET = "Widget";
const PASSAGE = "the passage a reader selects";
/** The note the reader writes on the passage. */
const NOTE = "this name reads as the widget's own";
/** The step of actuality that writes a note on a passage of a record, which the offers call by its name. */
const ANNOTATE_METHOD = "ResourcesStepper-annotateNote";
const ANNOTATE = "annotate note {data}";

/** A column that shows its record in the page's own tree, so a reader's selection of its text is one the test can settle. */
class ShuFieldColumn extends ShuEntityColumn {
	protected override createRenderRoot(): HTMLElement {
		return this;
	}
}
customElements.define("test-field-column", ShuFieldColumn);

/** The control of `concern` among the offers the pane floats at a selected passage, or null where it offers none. */
function offer<E extends HTMLElement = HTMLElement>(pane: ShuColumnPane, concern: "selection-ask" | "selection-annotate" | "selection-compose-input"): E | null {
	const offers = pane.shadowRoot?.querySelector("shu-selection-offers")?.shadowRoot as ShadowRoot | undefined;
	return offers?.querySelector<E>(targetSelector(SHU_TARGETS[concern])) ?? null;
}

/** Opens a column of one Widget, in the pane that holds it, and returns both. */
async function openColumn(): Promise<{ pane: ShuColumnPane; column: ShuFieldColumn }> {
	const pane = new ShuColumnPane();
	pane.setAttribute("label", "Widget x1");
	pane.setAttribute("column-type", "entity");
	pane.dataset.columnKey = "widget-x1";
	const column = new ShuFieldColumn();
	pane.appendChild(column);
	document.body.appendChild(pane);
	await pane.updateComplete;
	column.openProducts({ _type: WIDGET, _summary: "x1", id: "x1", name: PASSAGE });
	await column.updateComplete;
	return { pane, column };
}

/** Opens the note field at the selected passage, as the reader's press on the annotate control does: the release that ends the press
 *  reaches the pane before the click that opens the field, and is composed, as a browser's own release is. */
async function openNoteField(pane: ShuColumnPane): Promise<HTMLInputElement> {
	const control = offer(pane, "selection-annotate");
	if (control === null) throw new Error("the column offers no annotation of the passage");
	control.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, composed: true }));
	control.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	return await vi.waitFor(() => {
		const field = offer<HTMLInputElement>(pane, "selection-compose-input");
		if (field === null) throw new Error("the offers don't open the field that states the note");
		return field;
	});
}

/** Types `note` into `field` as a reader's keys do: the release of the press into the field and the release of each key reach the pane,
 *  where the offers read every settled selection. */
function typeNote(field: HTMLInputElement, note: string): void {
	field.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, composed: true }));
	field.value = note;
	field.dispatchEvent(new Event("input", { bubbles: true }));
	field.dispatchEvent(new KeyboardEvent("keyup", { key: "a", bubbles: true, composed: true }));
}

/** Settles `passage` as the text the reader selected in `column`, as the mouse release that ends the selection does. */
function selectPassage(column: HTMLElement, passage: string): void {
	const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
	let holder: Text | undefined = undefined;
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		const text = node as Text;
		if (text.data.includes(passage) && (text.parentElement?.closest("script, style, textarea") ?? null) === null) {
			holder = text;
			break;
		}
	}
	if (holder === undefined) throw new Error(`the column doesn't show ${passage}`);
	const range = document.createRange();
	range.setStart(holder, holder.data.indexOf(passage));
	range.setEnd(holder, holder.data.indexOf(passage) + passage.length);
	document.getSelection()?.removeAllRanges();
	document.getSelection()?.addRange(range);
	column.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
}

describe("a column's offers on a selected passage", () => {
	let pane: ShuColumnPane;
	let column: ShuFieldColumn;
	let followed: Array<{ method: string; params: Record<string, unknown> }>;

	beforeEach(async () => {
		document.body.innerHTML = "";
		document.getSelection()?.removeAllRanges();
		provideLayout();
		newPage();
		serveThePage();
		installAuthority({ ...authorityPort(), may: () => true });
		followed = [];
		installConduit(
			new TestConduit((method, params) => {
				followed.push({ method, params });
				return {};
			}),
		);
		const catalog = buildConcernCatalog(
			mapDefinitionsToDomains([persistedTypeDefinition(WIDGET, { description: "A widget.", properties: { name: LinkRelations.NAME.rel } })], resolveOrigin),
			[],
		);
		declareCatalog(catalog);
		const listed = stepsShown([{ method: ANNOTATE_METHOD, stepperName: "ResourcesStepper", stepName: "annotateNote", pattern: ANNOTATE, description: "Annotates." }], {}, catalog);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalog, predicates: [] });
		({ pane, column } = await openColumn());
	});

	afterEach(() => {
		document.body.innerHTML = "";
		document.getSelection()?.removeAllRanges();
	});

	it("offers Ask and annotate at a passage selected in a record's field, each carrying the record and the passage", async () => {
		selectPassage(column, PASSAGE);
		const asked = await vi.waitFor(() => {
			const control = offer(pane, "selection-ask");
			if (control === null) throw new Error("the column offers no ask on the selected passage");
			return control;
		});
		const annotated = offer(pane, "selection-annotate");
		expect(annotated, "the column offers the annotation of the same passage").not.toBeNull();
		expect([asked.getAttribute("data-record-label"), asked.getAttribute("data-record-id"), asked.getAttribute("data-quote")]).toEqual([WIDGET, "x1", PASSAGE]);
		expect(annotated?.getAttribute("data-record-id"), "the annotation stands on the record the passage is of").toBe("x1");
		expect(asked.textContent.trim(), "the ask control carries the ask mode's name").toBe(barModeLabel("ask"));
	});

	it("keeps the field open, and the note in it, through the releases and keys of the reader who writes the note", async () => {
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => {
			if (offer(pane, "selection-annotate") === null) throw new Error("the column offers no annotation of the passage");
		});
		const field = await openNoteField(pane);
		typeNote(field, NOTE);
		const offers = pane.shadowRoot?.querySelector<ShuSelectionOffers>("shu-selection-offers");
		if (offers === null || offers === undefined) throw new Error("the pane doesn't hold the offers of its column");
		await offers.updateComplete; // the release of the reader's key reaches the pane, which reads it as a settled selection
		expect(offer<HTMLInputElement>(pane, "selection-compose-input")?.value, "the field stays open with the note the reader is writing").toBe(NOTE);
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		await vi.waitFor(() => expect(followed.filter(({ method }) => method === ANNOTATE_METHOD)).toHaveLength(1));
		expect(followed.find(({ method }) => method === ANNOTATE_METHOD)?.params).toMatchObject({ data: { text: NOTE } });
	});

	it("holds the keyboard's focus as the note field opens, so the reader's next keys are the note's", async () => {
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => {
			if (offer(pane, "selection-annotate") === null) throw new Error("the column offers no annotation of the passage");
		});
		const field = await openNoteField(pane);
		const offers = pane.shadowRoot?.querySelector("shu-selection-offers");
		expect(offers?.shadowRoot?.activeElement, "the field the reader writes in is the focused element").toBe(field);
	});

	it("writes the reader's note on the record the passage is of, quoting the passage", async () => {
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => {
			if (offer(pane, "selection-annotate") === null) throw new Error("the column offers no annotation of the passage");
		});
		const field = await openNoteField(pane);
		typeNote(field, NOTE);
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		await vi.waitFor(() => expect(followed.filter(({ method }) => method === ANNOTATE_METHOD)).toHaveLength(1));
		expect(followed.find(({ method }) => method === ANNOTATE_METHOD)?.params).toMatchObject({ data: { label: WIDGET, id: "x1", exact: PASSAGE, text: NOTE } });
		await vi.waitFor(() => expect(offer(pane, "selection-compose-input")).toBeNull());
	});

	it("writes a note once where Enter is pressed again while it is being written", async () => {
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => {
			if (offer(pane, "selection-annotate") === null) throw new Error("the column offers no annotation of the passage");
		});
		const field = await openNoteField(pane);
		typeNote(field, NOTE);
		for (let press = 0; press < 2; press++) field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		await vi.waitFor(() => expect(offer(pane, "selection-compose-input")).toBeNull());
		expect(followed.filter(({ method }) => method === ANNOTATE_METHOD)).toHaveLength(1);
	});

	it("keeps the compose field and its note when focus leaves the input, and closes on Escape", async () => {
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => {
			if (offer(pane, "selection-annotate") === null) throw new Error("the column offers no annotation of the passage");
		});
		const popoverBefore = pane.shadowRoot?.querySelector("shu-selection-offers")?.shadowRoot?.querySelector("[popover]");
		const field = await openNoteField(pane);
		const popoverAfter = pane.shadowRoot?.querySelector("shu-selection-offers")?.shadowRoot?.querySelector("[popover]");
		expect(popoverAfter, "one popover container stays mounted across offers and compose").toBe(popoverBefore);
		typeNote(field, NOTE);
		field.dispatchEvent(new FocusEvent("blur"));
		const offers = pane.shadowRoot?.querySelector<ShuSelectionOffers>("shu-selection-offers");
		if (offers === null || offers === undefined) throw new Error("the pane doesn't hold the offers of its column");
		await offers.updateComplete;
		expect(offer<HTMLInputElement>(pane, "selection-compose-input")?.value, "blur does not discard the typed note").toBe(NOTE);
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
		await offers.updateComplete;
		expect(offer(pane, "selection-compose-input")).toBeNull();
	});

	it("keeps the passage and the note at the controls, and shows the cause, when the write is refused", async () => {
		// A conduit that refuses the note's write: the offer must show why at the passage, not close them over it.
		installConduit(
			new TestConduit((method, params) => {
				if (method === ANNOTATE_METHOD) throw new Error("the record holds no text the passage is quoted from");
				followed.push({ method, params });
				return {};
			}),
		);
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => {
			if (offer(pane, "selection-annotate") === null) throw new Error("the column offers no annotation of the passage");
		});
		const field = await openNoteField(pane);
		typeNote(field, "a note the record won't hold");
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		const shown = await vi.waitFor(() => {
			const controls = pane.shadowRoot?.querySelector("shu-selection-offers")?.shadowRoot as ShadowRoot | undefined;
			const refusal = controls?.querySelector(".refusal") ?? null;
			if (refusal === null) throw new Error("the refusal of the note isn't shown at the passage");
			return refusal;
		});
		expect(shown.querySelector("shu-refusal"), "the refusal states its cause beside the passage").not.toBeNull();
		expect(offer<HTMLInputElement>(pane, "selection-compose-input")?.value, "the note stays for the reader to correct").toBe("a note the record won't hold");
	});

	it("offers nothing when the selected text is whitespace alone", async () => {
		selectPassage(column, PASSAGE);
		await vi.waitFor(() => expect(offer(pane, "selection-ask")).not.toBeNull());
		selectPassage(column, " ");
		const offers = pane.shadowRoot?.querySelector<ShuSelectionOffers>("shu-selection-offers");
		if (offers === null || offers === undefined) throw new Error("the pane doesn't hold the offers of its column");
		await offers.updateComplete;
		expect(offer(pane, "selection-ask")).toBeNull();
		expect(offer(pane, "selection-annotate")).toBeNull();
	});

	it("offers nothing at a passage of a column that shows no record", async () => {
		const blank = new ShuColumnPane();
		blank.setAttribute("label", "Nothing");
		blank.setAttribute("column-type", "entity");
		blank.dataset.columnKey = "nothing";
		const empty = new ShuFieldColumn();
		blank.appendChild(empty);
		document.body.appendChild(blank);
		await blank.updateComplete;
		empty.openProducts({ _type: "Widget", id: "x2", name: "another passage" });
		await empty.updateComplete;
		selectPassage(empty, "another passage");
		const offers = blank.shadowRoot?.querySelector<ShuSelectionOffers>("shu-selection-offers");
		if (offers === null || offers === undefined) throw new Error("the pane doesn't hold the offers of its column");
		await offers.updateComplete;
		expect(offer(blank, "selection-ask"), "a column that shows no record offers no ask").toBeNull();
	});
});
