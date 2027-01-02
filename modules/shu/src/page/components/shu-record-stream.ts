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
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { MAX_PAGE_ROWS, validTimeOf, viewCollection } from "@haibun/core/lib/domains/hypermedia.js";
import { INDEX_LAYOUT, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import "./shu-virtual-column.js";
import "./shu-record-card.js";
import { BRANCH_TOGGLE, ShuRecordCard } from "./shu-record-card.js";
import { rowAfterKey, virtualColumnCss, type ShuVirtualColumn } from "./shu-virtual-column.js";
import { SubjectController } from "../controllers/subject-controller.js";
import { arrayWindowedSource, residentRows, statedCountOf, unmarked, type WindowedSource } from "../derivations/windowed-source.js";
import { cardModel, cardOf, type TCardModel } from "../derivations/card-model.js";
import { MAX_INDENT_DEPTH, spanningForest, threadRows, type TForestNode, type TThreadRow } from "../derivations/spanning-forest.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import { idOf, recordOf, recordsOfRows, threadRowKey, type TShownRecords } from "../controllers/record-controller.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { selectedAfter } from "../derivations/row-selection.js";

type TRecord = Record<string, unknown>;

/** The layouts the stream shows: a card for each record, or the threads of the records. */
export type TStreamLayout = Exclude<TIndexLayout, typeof INDEX_LAYOUT.table>;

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

	/** The type the stream shows, from which each card states its slots. */
	@property({ attribute: false }) accessor type: ConcernType | undefined = undefined;
	/** The layout the stream shows. */
	@property() accessor layout: TStreamLayout = INDEX_LAYOUT.cards;
	/** Whether the stream's records state more than one access level, where each card marks a level its type permits. */
	@property({ type: Boolean }) accessor mixedAccess = false;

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
	#subject = new SubjectController(this, (record) => this.#selectActive(record));

	/** Selects the card of the page's active record `record` where it is a record of the stream's type. */
	#selectActive(record: SubjectController["record"]): void {
		if (record === null || record.label !== this.type?.label || this.#selected.has(record.id)) return;
		this.selectRecords([record.id]);
	}

	constructor() {
		super(EmptyStateSchema);
		this.addEventListener(SHU_EVENT.ROW_CLICK, this.#onSelect);
		this.addEventListener(BRANCH_TOGGLE, this.#onBranch);
	}

	/** Shows the records of `source`. */
	setSource(source: WindowedSource<TRecord>): void {
		this.#unsubscribe?.();
		this.#source = source;
		this.#collapsed = new Set();
		this.#unsubscribe = source.subscribe(() => this.#thread());
		this.#thread();
	}

	/** Selects the records `ids` and no other. */
	selectRecords(ids: Iterable<string>): void {
		this.#selected = new Set(ids);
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
			stated: { saturated, ...(this.type === undefined ? {} : { queryType: this.type.label }) },
		});
	}

	/** The records of the stream, each of its own type or the stream's. */
	override presents(): readonly TRecordName[] {
		return recordsOfRows(residentRows(this.#source, MAX_PAGE_ROWS), this.type?.label);
	}

	override shownRecords(): TShownRecords {
		return { of: statedCountOf(this.#source), label: this.type?.label, rows: () => residentRows(this.#source, Number.POSITIVE_INFINITY) };
	}

	/** Threads the records again where the layout or the type changes, since the threads are of the type's records in this layout, and
	 *  states each card again where the type changes. */
	protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
		const typeChanged = changed.has("type");
		if (typeChanged) this.#models = new WeakMap();
		// A record activated before the stream is given its type, as a reload's open column states one, is selected as the type is set.
		if (typeChanged) this.#selectActive(this.#subject.record);
		if (changed.has("layout") || typeChanged) this.#rethread();
	}

	/** Threads the records the source holds and shows them. */
	#thread(): void {
		this.#rethread();
		this.requestUpdate();
	}

	/** Threads the records the source holds, where the stream shows threads and states the type of its records. */
	#rethread(): void {
		const { type } = this;
		if (this.layout !== INDEX_LAYOUT.thread || type === undefined) return;
		this.#forest = spanningForest(residentRows(this.#source, Number.POSITIVE_INFINITY), {
			idOf,
			parentsOf: (record) => {
				const parents = cardOf(record).threadParents;
				return parents === undefined ? [] : parents;
			},
			timeOf: (record) => validTimeOf(record, type.validTimeField) ?? "",
		});
		this.#threadRows();
	}

	/** Lays out the threads' rows, each record under its parent apart from the replies of a collapsed record. */
	#threadRows(): void {
		this.#threads.set(threadRows(this.#forest, this.#collapsed, MAX_INDENT_DEPTH), unmarked());
	}

	/** The card of `record`, which a record's card states from its type, held until the record or the type changes. */
	#modelOf(record: TRecord): TCardModel {
		const held = this.#models.get(record);
		if (held !== undefined) return held;
		const model = cardModel(record, this.#declaredType());
		this.#models.set(record, model);
		return model;
	}

	#declaredType(): ConcernType {
		const { type } = this;
		if (type === undefined) throw new Error("<shu-record-stream> has no type for the records it shows. Its host sets the type property.");
		return type;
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
			return html`<shu-record-card data-row=${at} .model=${model} ?selected=${this.#selected.has(model.address.id)} ?oneOfSeveral=${this.#selected.size > 1} ?mixedAccess=${this.mixedAccess}></shu-record-card>`;
		}
		const place = row as TThreadRow<TRecord>;
		const model = this.#modelOf(place.item);
		return html`<shu-record-card data-row=${at} class=${place.depth === 0 ? "root" : "reply"} .model=${model} .place=${place} ?selected=${this.#selected.has(model.address.id)} ?oneOfSeveral=${this.#selected.size > 1}
			?mixedAccess=${this.mixedAccess}></shu-record-card>`;
	};

	/** The cards the stream draws, in the order of their rows. */
	#cards(): ShuRecordCard[] {
		const cards = [...this.renderRoot.querySelectorAll<ShuRecordCard>(SHU_TAG.RECORD_CARD)];
		return cards.sort((a, b) => Number(a.dataset.row) - Number(b.dataset.row));
	}

	override items(): readonly HTMLElement[] {
		return this.#cards().flatMap((card) => (card.item === null ? [] : [card.item]));
	}

	/** The card `key` moves the reader on `item` to, among every row of the stream, drawing a card outside the window first. */
	override async itemAfterKey(item: HTMLElement, key: string): Promise<HTMLElement | undefined> {
		const card = this.#cards().find((c) => c.item === item);
		const column = this.shadowRoot?.querySelector<ShuVirtualColumn>(SHU_TAG.VIRTUAL_COLUMN);
		if (card === undefined || column === null || column === undefined) return undefined;
		const { total } = statedCountOf(this.layout === INDEX_LAYOUT.thread ? this.#threads : this.#source);
		const reached = await rowAfterKey(column, () => this.#cards(), total, card, key);
		return reached instanceof ShuRecordCard ? (reached.item ?? undefined) : undefined;
	}

	render(): TemplateResult {
		if (this.type === undefined) return html``;
		const threaded = this.layout === INDEX_LAYOUT.thread;
		// A new renderRow on each render repaints the rows the column shows, as a selection changes; each card's model is held.
		return html`<shu-virtual-column data-concern=${SHU_CONCERNS["query-stream"]}
			.source=${threaded ? this.#threads : this.#source}
			.rowKey=${threaded ? threadRowKey : (row: Record<string, unknown>) => recordOf(row).key}
			.renderRow=${(at: number, row: unknown) => this.#row(at, row)}
		></shu-virtual-column>`;
	}
}

defineElement(SHU_TAG.RECORD_STREAM, ShuRecordStream);
