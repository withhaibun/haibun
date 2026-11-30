/**
 * <shu-record-stream>: the records of the index as cards, or as threads of cards. A card layout paints its source's rows through
 * <shu-virtual-column>, so a set of any length renders only the cards in view. A thread layout threads the records its source holds
 * (`spanningForest`) and paints the threads' rows through the same column, each record once, under the record it threads under,
 * with the records it threads under past that one beside it.
 *
 * A press on a card selects its record, as a row of the table does, and the selection follows the subject the page states, so a
 * record activated in another view is selected here. A thread's branch control collapses or opens its record's replies.
 *
 * Events dispatched (from its cards):
 *   row-click: { individualId, label, ctrlKey }
 */
import { html, css, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { viewCollection, type THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";
import { INDEX_LAYOUT, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import "./shu-virtual-column.js";
import "./shu-record-card.js";
import { BRANCH_TOGGLE, CARD_MOVE } from "./shu-record-card.js";
import { virtualColumnCss, type ShuVirtualColumn } from "./shu-virtual-column.js";
import { revealInDocument } from "./reveal.js";
import { SubjectController } from "../controllers/subject-controller.js";
import { arrayWindowedSource, residentRows, statedCountOf, unmarked, type WindowedSource } from "../derivations/windowed-source.js";
import { cardModel, cardOf, type TCardModel } from "../derivations/card-model.js";
import { MAX_INDENT_DEPTH, spanningForest, threadRows, type TForestNode, type TThreadRow } from "../derivations/spanning-forest.js";
import { selectedAfter } from "../derivations/row-selection.js";

type TRecord = Record<string, unknown>;

/** The layouts the stream shows: a card for each record, or the threads of the records. */
export type TStreamLayout = Exclude<TIndexLayout, typeof INDEX_LAYOUT.table>;

/** Where a focused card scrolls: the least that shows it whole. */
const NEAREST: ScrollLogicalPosition = "nearest";

export class ShuRecordStream extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		virtualColumnCss,
		css`
			:host { display: flex; flex-direction: column; min-height: 0; flex: 1; }
			/* A virtualized row is placed absolutely, which would shrink a card to its content, so each card takes the column's width. */
			shu-record-card { padding-block: var(--shu-space-1); width: 100%; box-sizing: border-box; }
			shu-record-card.root { padding-block-start: var(--shu-space-2); }
		`,
	];

	/** The concern of the type the stream shows, from which each card states its slots. */
	@property({ attribute: false }) accessor concern: THypermediaConcern | undefined = undefined;
	/** The layout the stream shows. */
	@property() accessor layout: TStreamLayout = INDEX_LAYOUT.cards;

	#source: WindowedSource<TRecord> = arrayWindowedSource<TRecord>([], []);
	#threads = arrayWindowedSource<TThreadRow<TRecord>>([], []);
	#unsubscribe: (() => void) | undefined;
	#collapsed = new Set<string>();
	#selected = new Set<string>();
	#forest: ReadonlyMap<string, TForestNode<TRecord>> = new Map();
	/** Each record's card, by the record object the source holds, so a render reuses the card of a record that didn't change. */
	#models = new WeakMap<TRecord, TCardModel>();
	/** The page's active record: where it is a record of the stream's type that the selection doesn't hold, its card is selected,
	 *  so a record activated in a column, the graph or the transcript is marked here as well. */
	#subject = new SubjectController(this, (record) => {
		if (record === null || record.label !== this.concern?.label || this.#selected.has(record.id)) return;
		this.select(record.id);
	});

	constructor() {
		super(EmptyStateSchema);
		this.addEventListener(SHU_EVENT.ROW_CLICK, this.#onSelect);
		this.addEventListener(BRANCH_TOGGLE, this.#onBranch);
		this.addEventListener(CARD_MOVE, this.#onMove);
	}

	/** Shows the records of `source`. */
	setSource(source: WindowedSource<TRecord>): void {
		this.#unsubscribe?.();
		this.#source = source;
		this.#collapsed = new Set();
		this.#unsubscribe = source.subscribe(() => this.#thread());
		this.#thread();
	}

	/** Selects the record `id` alone, as the subject the page states, or clears the selection. */
	select(id: string | undefined): void {
		this.#selected = id === undefined ? new Set() : new Set([id]);
		this.requestUpdate();
	}

	protected override onDisconnected(): void {
		this.#unsubscribe?.();
		this.#unsubscribe = undefined;
	}

	summarizeForContext(): TLinkedData | null {
		const { total, saturated } = statedCountOf(this.#source);
		if (total === 0) return null;
		return viewCollection({
			id: "view:query",
			name: `the records this index shows as ${this.layout}`,
			items: residentRows(this.#source, Number.POSITIVE_INFINITY),
			totalItems: total,
			stated: { saturated, ...(this.concern === undefined ? {} : { queryType: this.concern.label }) },
		});
	}

	/** Threads the records again where the layout or the type changes, since the threads are of the type's records in this layout, and
	 *  states each card again where the type changes. */
	protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
		const concernChanged = changed.has("concern");
		if (concernChanged) this.#models = new WeakMap();
		if (changed.has("layout") || concernChanged) this.#rethread();
	}

	/** Threads the records the source holds and shows them. */
	#thread(): void {
		this.#rethread();
		this.requestUpdate();
	}

	/** Threads the records the source holds, where the stream shows threads and states the type of its records. */
	#rethread(): void {
		const concern = this.concern;
		if (this.layout !== INDEX_LAYOUT.thread || concern === undefined) return;
		this.#forest = spanningForest(residentRows(this.#source, Number.POSITIVE_INFINITY), {
			idOf: (record) => String(record[concern.idField]),
			parentsOf: (record) => {
				const parents = cardOf(record).threadParents;
				return parents === undefined ? [] : parents;
			},
			timeOf: (record) => String(record[concern.validTimeField]),
		});
		this.#threadRows();
	}

	/** Lays out the threads' rows, each record under its parent apart from the replies of a collapsed record. */
	#threadRows(): void {
		this.#threads.set(threadRows(this.#forest, this.#collapsed, MAX_INDENT_DEPTH), unmarked());
	}

	/** The card of `record`, which a record's card states from its type's concern, held until the record or the concern changes. */
	#modelOf(record: TRecord): TCardModel {
		const held = this.#models.get(record);
		if (held !== undefined) return held;
		const model = cardModel(record, this.#concern());
		this.#models.set(record, model);
		return model;
	}

	#concern(): THypermediaConcern {
		const concern = this.concern;
		if (concern === undefined) throw new Error("<shu-record-stream> shows the records of one type, and its host doesn't state the type's concern");
		return concern;
	}

	#onSelect = (e: Event): void => {
		const { individualId, ctrlKey } = (e as CustomEvent<{ individualId: string | null; ctrlKey?: boolean }>).detail;
		if (individualId === null) return;
		this.#selected = selectedAfter(this.#selected, individualId, ctrlKey === true);
		this.requestUpdate();
	};

	#onBranch = (e: Event): void => {
		const { individualId } = (e as CustomEvent<{ individualId: string }>).detail;
		if (this.#collapsed.has(individualId)) this.#collapsed.delete(individualId);
		else this.#collapsed.add(individualId);
		// The threads stay as they are, so the rows are laid out again without threading the records again.
		this.#threadRows();
		this.requestUpdate();
	};

	/** A row of the stream: a record's card, under its parent where the stream shows threads. */
	#row = (at: number, row: unknown): TemplateResult => {
		if (row === undefined) return html`<shu-record-card data-row=${at}></shu-record-card>`;
		if (this.layout !== INDEX_LAYOUT.thread) {
			const model = this.#modelOf(row as TRecord);
			return html`<shu-record-card data-row=${at} .model=${model} ?selected=${this.#selected.has(model.address.id)}></shu-record-card>`;
		}
		const place = row as TThreadRow<TRecord>;
		const model = this.#modelOf(place.item);
		return html`<shu-record-card data-row=${at} class=${place.depth === 0 ? "root" : "reply"} .model=${model} .place=${place} ?selected=${this.#selected.has(model.address.id)}></shu-record-card>`;
	};

	/** Moves focus from the card that dispatched the move to the card `detail` rows from it. A card outside the rendered window is
	 *  scrolled into it first, so focus walks every card of a long stream. */
	#onMove = async (e: Event): Promise<void> => {
		// The stream listens on its host, where the event's target is the stream, so the card is read from the event's path.
		const moved = e.composedPath().find((at): at is HTMLElement => at instanceof HTMLElement && at.dataset.row !== undefined);
		const from = moved === undefined ? Number.NaN : Number(moved.dataset.row);
		const step = (e as CustomEvent<number>).detail;
		const column = this.shadowRoot?.querySelector<ShuVirtualColumn>("shu-virtual-column");
		if (Number.isNaN(from) || column === null || column === undefined) return;
		const at = from + step;
		const { total } = statedCountOf(this.layout === INDEX_LAYOUT.thread ? this.#threads : this.#source);
		if (at < 0 || at >= total) return;
		const cardAt = () => this.shadowRoot?.querySelector<HTMLElement>(`shu-record-card[data-row="${at}"]`);
		if (cardAt() === null || cardAt() === undefined) {
			column.scrollToIndex(at, step > 0 ? "end" : "start");
			await column.updateComplete;
		}
		const card = cardAt();
		if (card === null || card === undefined) return;
		card.focus({ preventScroll: true });
		revealInDocument(card, { block: NEAREST, inline: NEAREST, behavior: "auto" });
	};

	render(): TemplateResult {
		if (this.concern === undefined) return html``;
		const threaded = this.layout === INDEX_LAYOUT.thread;
		// A new renderRow on each render repaints the rows the column shows, as a selection changes; each card's model is held.
		return html`<shu-virtual-column
			data-testid=${SHU_TEST_IDS.QUERY.STREAM}
			.source=${threaded ? this.#threads : this.#source}
			.renderRow=${(at: number, row: unknown) => this.#row(at, row)}
		></shu-virtual-column>`;
	}
}

defineElement(SHU_TAG.RECORD_STREAM, ShuRecordStream);
