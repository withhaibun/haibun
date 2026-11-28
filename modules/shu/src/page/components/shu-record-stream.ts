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
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import "./shu-virtual-column.js";
import "./shu-record-card.js";
import { BRANCH_TOGGLE } from "./shu-record-card.js";
import { virtualColumnCss } from "./shu-virtual-column.js";
import { arrayWindowedSource, residentRows, statedCountOf, unmarked, type WindowedSource } from "../derivations/windowed-source.js";
import { cardModel, cardOf } from "../derivations/card-model.js";
import { MAX_INDENT_DEPTH, spanningForest, threadRows, type TThreadRow } from "../derivations/spanning-forest.js";
import { selectedAfter } from "../derivations/row-selection.js";

type TRecord = Record<string, unknown>;

/** The layouts the stream shows: a card for each record, or the threads of the records. */
export const STREAM_LAYOUT = { cards: "cards", thread: "thread" } as const;
export type TStreamLayout = (typeof STREAM_LAYOUT)[keyof typeof STREAM_LAYOUT];

export class ShuRecordStream extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		virtualColumnCss,
		css`
			:host { display: flex; flex-direction: column; min-height: 0; flex: 1; }
			/* A virtualized row is placed absolutely, which would shrink a card to its content, so each card takes the column's width. */
			shu-record-card { padding-block: var(--shu-space-1); width: 100%; box-sizing: border-box; }
			shu-record-card.root { padding-block-start: var(--shu-space-3); }
		`,
	];

	/** The concern of the type the stream shows, from which each card states its slots. */
	@property({ attribute: false }) accessor concern: THypermediaConcern | undefined = undefined;
	/** The layout the stream shows. */
	@property() accessor layout: TStreamLayout = STREAM_LAYOUT.cards;

	#source: WindowedSource<TRecord> = arrayWindowedSource<TRecord>([], []);
	#threads = arrayWindowedSource<TThreadRow<TRecord>>([], []);
	#unsubscribe: (() => void) | undefined;
	#collapsed = new Set<string>();
	#selected = new Set<string>();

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

	/** Threads the records again where the layout or the type changes, since the threads are of the type's records in this layout. */
	protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
		if (changed.has("layout") || changed.has("concern")) this.#rethread();
	}

	/** Threads the records the source holds and shows them. */
	#thread(): void {
		this.#rethread();
		this.requestUpdate();
	}

	/** Threads the records the source holds, where the stream shows threads and states the type of its records. */
	#rethread(): void {
		if (this.layout === STREAM_LAYOUT.thread && this.concern !== undefined) {
			const concern = this.#concern();
			const records = residentRows(this.#source, Number.POSITIVE_INFINITY);
			const forest = spanningForest(records, {
				idOf: (record) => String(record[concern.idField]),
				parentsOf: (record) => {
					const parents = cardOf(record).threadParents;
					return parents === undefined ? [] : parents;
				},
				timeOf: (record) => String(record[concern.validTimeField]),
			});
			this.#threads.set(threadRows(forest, this.#collapsed, MAX_INDENT_DEPTH), unmarked());
		}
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
		this.#thread();
	};

	#cardRow = (_: number, row: unknown): TemplateResult => {
		if (row === undefined) return html`<shu-record-card></shu-record-card>`;
		const model = cardModel(row as TRecord, this.#concern());
		return html`<shu-record-card .model=${model} ?selected=${this.#selected.has(model.address.id)}></shu-record-card>`;
	};

	#threadRow = (_: number, row: unknown): TemplateResult => {
		if (row === undefined) return html`<shu-record-card></shu-record-card>`;
		const place = row as TThreadRow<TRecord>;
		const model = cardModel(place.item, this.#concern());
		return html`<shu-record-card class=${place.depth === 0 ? "root" : "reply"} .model=${model} .place=${place} ?selected=${this.#selected.has(model.address.id)}></shu-record-card>`;
	};

	render(): TemplateResult {
		if (this.concern === undefined) return html``;
		const threaded = this.layout === STREAM_LAYOUT.thread;
		return html`<shu-virtual-column
			data-testid=${SHU_TEST_IDS.QUERY.STREAM}
			.source=${threaded ? this.#threads : this.#source}
			.renderRow=${(at: number, row: unknown) => (threaded ? this.#threadRow(at, row) : this.#cardRow(at, row))}
		></shu-virtual-column>`;
	}
}

defineElement(SHU_TAG.RECORD_STREAM, ShuRecordStream);
