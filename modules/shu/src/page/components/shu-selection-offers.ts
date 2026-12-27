/**
 * <shu-selection-offers>: what a passage a reader selects in a column offers: the ask control, and a note on the record the passage is of.
 *
 * [The annotated body](./shu-annotated-body.ts) offers a note on a selected passage in a document body alone; a passage selected
 * wherever else a record's text shows (a record's field, a card's summary, a table's cell) offered nothing, because the affordance was
 * part of the one view that happened to hold it. This is the ONE affordance a column mounts: every pane of the strip holds one
 * (`ShuColumnPane`), and the record a passage is of is read of the selection itself, so a column offers the two controls by showing a
 * record rather than by wiring them. Both controls carry the passage's identity in their data-* attributes (`data-record-label`,
 * `data-record-id`, `data-quote`), so a feature names the passage a control acts on without reading the browser's selection.
 * - The ask control opens the actions bar's ask pane with the passage quoted in its draft, so the question the reader writes is about
 *   it, in the context the column already set as its subject.
 * - Annotate, which appears where one record holds the passage, writes a Note anchored in that record through the same write as the
 *   annotated body's (`annotatePassage`), and shows the store's refusal where the record holds no Body whose text the passage is.
 *
 * The record a passage is of is the row or card that names one (`data-persisted-as` with `data-individual-id`), else the one record of
 * the innermost view that holds the text and presents records: the identity is the selection's, never a per-view option. A passage
 * that is of no single record shows the ask control alone, and a passage of an annotated body is that body's own affordance's, which
 * floats the record's calls on it there too.
 *
 * The controls are a manual popover in the browser's top layer, placed at the passage in the viewport's own coordinates, so no scroll region
 * or stacking context cuts them off and the element takes no space in the column's layout.
 */
import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import * as z from "zod";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { shuBaseStyles } from "./styles.js";
import { barModeLabel } from "../derivations/step-input.js";
import { annotatePassage } from "../controllers/entity-controller.js";
import { OfferedSteps } from "../controllers/pane-access-controller.js";
import { ANNOTATE_TITLE, ANNOTATES_A_PASSAGE } from "../domains/entity.js";
import { lockTpl } from "./held.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { selectionWithin } from "../derivations/selection.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { refusalTpl } from "./load-renders.js";
import { isEntered } from "../domains/keys.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** Characters of the text around a selection captured as its prefix and suffix, so a short or repeated quote re-anchors to the right passage. */
const CONTEXT_CHARS = 32;
/** The gap left between a passage and the controls that float below it. */
const OFFER_GAP = 4;
/** The block a passage is quoted from: its text is what the quote's context is taken out of. */
const BLOCK_SELECTOR = "p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, dd, dt, div";

/** The address of a record, as the markup of the row or card that shows it states it. */
const RECORD_LABEL = "data-persisted-as";
const RECORD_ID = "data-individual-id";

/** What a reader selected: the passage and the context that re-anchors it, the record it is a passage of (undefined where the column
 *  shows none), and where the passage lies, so the controls float at it. */
type TPassage = { text: string; prefix: string; suffix: string; record: TRecordName | undefined; top: number; left: number };

/** Returns the record `element` states on itself, or undefined where it states none. */
const statedRecord = (element: Element): TRecordName | undefined => {
	const label = element.getAttribute(RECORD_LABEL);
	const id = element.getAttribute(RECORD_ID);
	return label === null || label === "" || id === null || id === "" ? undefined : { label, id };
};

/** Returns the elements from `node` up to `column`, crossing into the host of each shadow root on the way, innermost first. */
function* elementsUpTo(node: Node, column: HTMLElement): Generator<Element> {
	let current: Element | null = node instanceof Element ? node : node.parentElement;
	while (current !== null && current !== column) {
		yield current;
		const root = current.getRootNode();
		current = current.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
	}
}

/** The innermost view between the passage and the column that presents records, or undefined where the column's text is no record view's.
 *  A passage inside an annotated body is that body's own, whose affordance offers the record's calls on the passage there too. */
function presentingView(node: Node, column: HTMLElement): ShuElement<z.ZodObject> | undefined {
	for (const element of elementsUpTo(node, column)) {
		if (element.localName === SHU_TAG.ANNOTATED_BODY) return undefined;
		if (element instanceof ShuElement && element.presents().length > 0) return element;
	}
	return undefined;
}

/** Returns the record the passage that starts at `node` is of: the row or card that states one, else the one record of the innermost
 *  view that presents records, or undefined where the passage is of none or the column shows several records at once. */
function recordOfPassage(node: Node, column: HTMLElement): TRecordName | undefined {
	for (const element of elementsUpTo(node, column)) {
		const stated = statedRecord(element);
		if (stated !== undefined) return stated;
		if (element instanceof ShuElement && element.presents().length === 1) return itemAt(element.presents(), 0);
	}
	return undefined;
}

/** What the log states of a note that wasn't written once the reader had selected another passage. */
const noteUnwrittenReport = (label: string, id: string, cause: string): string => `the note on a passage of ${label} ${id} wasn't written: ${cause}`;

export class ShuSelectionOffers extends ShuElement<typeof EmptyStateSchema> {
	/** The offers are controls over text another view shows, so they add nothing of their own to a conversation's context. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: contents; }
			/* The controls are a manual popover: the browser floats them in its own top layer, above the column they stand over, so no
			   scroll region or stacking context cuts them off. They take their position from the passage in the viewport's coordinates, and
			   the element holds no space in the column's layout. */
			[popover] {
				position: fixed; inset: auto; margin: 0; display: none; align-items: center; gap: var(--shu-space-1);
				padding: var(--shu-space-1) var(--shu-space-2); background: var(--shu-bg-elevated); color: var(--shu-fg);
				border: var(--shu-border-w) solid var(--shu-accent); border-radius: var(--shu-radius);
				box-shadow: 0 var(--shu-border-w) var(--shu-space-2) var(--shu-shadow); font-size: var(--shu-font-sm);
			}
			[popover]:popover-open { display: flex; }
			.offers button { font: inherit; color: var(--shu-accent); background: none; border: none; padding: 0 var(--shu-space-1); cursor: pointer; white-space: nowrap; }
			.offers button:hover { text-decoration: underline; }
			.compose input { font: inherit; font-size: var(--shu-font-md); min-inline-size: 18ch; }
		`,
	];

	/** The column whose text these are the offers of, which the pane that mounts this element states before it attaches it. */
	accessor column: HTMLElement | undefined = undefined;
	/** The passage the reader has selected in the column, or null while none is. */
	@state() private accessor passage: TPassage | null = null;
	/** Whether the reader is writing the note on the passage, with its field open at the passage. */
	@state() private accessor drafting = false;
	/** Why the last note wasn't written, shown at the passage until the next selection. */
	@state() private accessor refusal: TPageRefusal | null = null;
	/** The note the reader is writing on the passage, kept so a refused write leaves it where the reader can correct it. */
	@state() private accessor note = "";
	/** The passage whose note is being written, so a second Enter doesn't write it again. */
	#writing: TPassage | undefined = undefined;

	readonly #offered = new OfferedSteps(this, () => this.pane);

	constructor() {
		super(EmptyStateSchema);
	}

	protected override onConnected(): void {
		if (this.column === undefined) return;
		// The column holds whatever tree of its views the selected text lies in, so its own mouse and key releases, which every view
		// composes up to it, are where a selection settles.
		this.autoListen(this.column, "mouseup", this.onSettled);
		this.autoListen(this.column, "keyup", this.onSettled);
	}

	/** A settled mouse or key release offers the controls at the passage it leaves selected, and takes them away where the reader let go
	 *  of a passage, moved it out of this column, or took text of one of the column's own controls. */
	private onSettled = (event: Event): void => {
		// A release of the pointer or of a key inside these controls isn't a reader settling a passage: the pane holds them, so their own
		// events reach here, and the passage they were made upon is the one already offered at the controls.
		if (event.composedPath().includes(this)) return;
		const { column } = this;
		if (column === undefined || column.hasAttribute(SHU_ATTR.COLLAPSED)) return this.clear();
		const held = event.composedPath()[0];
		const selection = held instanceof Node ? selectionWithin(held) : null;
		if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return this.clear();
		const text = selection.toString();
		if (text.trim() === "") return this.clear();
		const range = selection.getRangeAt(0);
		const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
		if (start === null || start.closest("input, textarea, select, [contenteditable]") !== null) return this.clear();
		if (range.startContainer.getRootNode() !== range.endContainer.getRootNode()) return this.clear();
		if (presentingView(range.startContainer, column) === undefined) return this.clear();
		const rect = range.getBoundingClientRect();
		this.refusal = null;
		this.drafting = false;
		this.passage = {
			text,
			prefix: this.#context(range, "before"),
			suffix: this.#context(range, "after"),
			record: recordOfPassage(range.startContainer, column),
			top: rect.bottom + OFFER_GAP,
			left: rect.left,
		};
	};

	/** The text before or after the selection within the block it lies in, up to `CONTEXT_CHARS`, which re-anchors a short or repeated quote. */
	#context(range: Range, side: "before" | "after"): string {
		const block = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest(BLOCK_SELECTOR);
		if (block === null || block === undefined) return "";
		const context = document.createRange();
		context.selectNodeContents(block);
		if (side === "before") context.setEnd(range.startContainer, range.startOffset);
		else context.setStart(range.endContainer, range.endOffset);
		const text = context.toString();
		return side === "before" ? text.slice(-CONTEXT_CHARS) : text.slice(0, CONTEXT_CHARS);
	}

	/** Takes the controls, the note being written and the refusal of the last one away. */
	private clear(): void {
		if (this.passage === null && !this.drafting && this.refusal === null && this.note === "") return;
		this.passage = null;
		this.drafting = false;
		this.refusal = null;
		this.note = "";
	}

	/** Sends the passage to the actions bar, which opens its ask pane with the passage quoted in the draft, which the column's subject
	 *  is already the context of. */
	#ask(): void {
		const { passage } = this;
		if (passage === null) return;
		const quote = passage.text;
		this.clear();
		document.dispatchEvent(new CustomEvent(SHU_EVENT.QUOTE_ASK, { detail: { quote } }));
	}

	/** Writes the reader's note on the passage into the record the passage is of, then lets the record's notes show it. The passage and the
	 *  note stay at the controls until the write succeeds, so a refusal shows beside the note the reader can correct rather than closing them
	 *  over a passage that no longer shows them. */
	async #annotate(note: string): Promise<void> {
		const { passage } = this;
		if (passage === null || note.trim() === "" || passage.record === undefined || this.#writing === passage) return;
		const { label, id } = passage.record;
		const { text, prefix, suffix } = passage;
		this.refusal = null;
		this.#writing = passage;
		const written = await annotatePassage(label, id, { exact: text, prefix, suffix, text: note }).finally(() => {
			if (this.#writing === passage) this.#writing = undefined;
		});
		// The reader may have selected another passage since, whose controls and note stay as they are.
		if (this.passage !== passage) {
			if (!written.ok) reportToRun("warn", SHU_TAG.SELECTION_OFFERS, noteUnwrittenReport(label, id, written.refusal.error));
			return;
		}
		if (written.ok) this.clear();
		else this.refusal = written.refusal;
	}

	private onNoteInput = (event: Event): void => {
		this.note = (event.target as HTMLInputElement).value;
	};

	private onNoteKeydown = (event: KeyboardEvent): void => {
		if (isEntered(event)) void this.#annotate((event.target as HTMLInputElement).value);
		else if (event.key === "Escape") this.clear();
	};

	/** A press on one of the controls must not take the reader's selection from the column, so it keeps it; the control acts on the click
	 *  that follows, which a press of Enter or Space on it focused also sends. */
	private keepSelection = (event: MouseEvent): void => {
		event.preventDefault();
	};

	/** Shows the controls at the passage as a popover in the top layer. */
	protected override updated(): void {
		const controls = this.renderRoot.querySelector<HTMLElement>("[popover]");
		if (controls === null) return;
		if (!controls.matches(":popover-open")) controls.showPopover();
		// The field takes the keyboard's focus as it opens, so the note lands where the reader types it without a press into the field,
		// which would settle a selection of its own on the way.
		if (!this.drafting) return;
		this.renderRoot.querySelector<HTMLInputElement>(`[data-concern="${SHU_CONCERNS["selection-compose-input"]}"]`)?.focus();
	}

	/** The controls at the passage: the ask control, and annotate where one record holds the passage, each carrying that record and the
	 *  passage; or the field that writes the note; or the reason the last note wasn't written. One popover container stays mounted across
	 *  the offers and compose states so opening the compose field updates the top-layer popover in place. */
	render(): TemplateResult {
		const { passage } = this;
		if (passage === null) return html``;
		const at = `top: ${Math.round(passage.top)}px; left: ${Math.round(passage.left)}px`;
		const { label, id } = passage.record ?? { label: undefined, id: undefined };
		const refusal = this.refusal === null ? nothing : refusalTpl(this.refusal);
		const annotates = passage.record === undefined ? undefined : this.#offered.named(ANNOTATES_A_PASSAGE);
		return html`<div class=${this.drafting ? "compose" : "offers"} popover="manual" style=${at}>
			${
				this.drafting
					? html`<input
						data-concern=${SHU_CONCERNS["selection-compose-input"]}
						placeholder="Add a note…"
						.value=${this.note}
						@input=${this.onNoteInput}
						@keydown=${this.onNoteKeydown}
					/>`
					: html`<button
						type="button"
						data-concern=${SHU_CONCERNS["selection-ask"]}
						data-record-label=${label ?? nothing}
						data-record-id=${id ?? nothing}
						data-quote=${passage.text}
						@mousedown=${this.keepSelection}
						@click=${() => this.#ask()}
					>
						${barModeLabel("ask")}
					</button>
					${
						annotates === undefined
							? nothing
							: html`<button
								type="button"
								data-concern=${SHU_CONCERNS["selection-annotate"]}
								data-record-label=${label ?? nothing}
								data-record-id=${id ?? nothing}
								data-quote=${passage.text}
								title=${annotates.titled(ANNOTATE_TITLE)}
								@mousedown=${this.keepSelection}
								@click=${() =>
									annotates.press(() => {
										this.drafting = true;
									})}
						  >
							${lockTpl(annotates)}${SHU_SYMBOLS.add.glyph} Annotate
						  </button>`
					}`
			}
			${refusal}
		</div>`;
	}
}

defineElement(SHU_TAG.SELECTION_OFFERS, ShuSelectionOffers);
