/**
 * <shu-row-detail>: what a selected row of the index states of its record beyond its cells. Its task states as the read states them, which
 * state what is done, what is under way and what can start next; the steps the record offers, with what a press of one came to; a link that opens it in
 * each layout of the graph that draws its type; and the records it generated (`prov:generated`), such as the commits that did a task's work, as cards.
 *
 * Events dispatched:
 *   row-click: { individualId, label, ctrlKey }, from an outcome's card
 */
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import * as z from "zod";
import { IN_READ_FIELD, InReadSchema, TASK_STATES_FIELD, TaskStateSchema } from "@haibun/core/lib/records/domains/task-state.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { OutcomesController } from "../controllers/outcomes-controller.js";
import { statedTotal } from "@haibun/core/lib/domains/counted-pages.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { SHU_ROW_LINE_CSS, shuBaseStyles } from "./styles.js";
import { taskStatesTpl } from "./task-states-mark.js";
import { layoutLinksTpl } from "./layout-links.js";
import { loadRefusalTpl } from "./load-renders.js";
import "./shu-record-card.js";
import "./shu-record-steps.js";

/** The task states a row's read states, which a row of a type that holds none doesn't carry. */
const RowStatesSchema = z.array(TaskStateSchema).optional();

export class ShuRowDetail extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		css`
			:host { display: flex; flex-direction: column; gap: var(--shu-space-1); padding: var(--shu-space-1) var(--shu-space-2); }
			${unsafeCSS(SHU_ROW_LINE_CSS)}
			.section-label { color: var(--shu-fg-muted); font-size: 0.85em; }
		`,
	];

	/** The record the row names. */
	@property({ attribute: false }) accessor record: TRecordName | undefined = undefined;
	/** The row as the read returned it, which states the record's task states and the steps its record offers. */
	@property({ attribute: false }) accessor row: Readonly<Record<string, unknown>> = {};

	readonly #outcomes = new OutcomesController(this);

	constructor() {
		super(EmptyStateSchema);
	}

	summarizeForContext(): TLinkedData | null {
		return null;
	}

	override presents(): readonly TRecordName[] {
		return [...(this.record === undefined ? [] : [this.record]), ...(this.#outcomes.page?.cards.map(({ address }) => ({ label: address.persistedAs, id: address.id })) ?? [])];
	}

	protected override willUpdate(): void {
		void this.#outcomes.follow(this.record);
	}

	render(): TemplateResult {
		const { record } = this;
		if (record === undefined) return html``;
		const states = RowStatesSchema.parse(this.row[TASK_STATES_FIELD]);
		const links = (this.row as { _links?: Record<string, TCallLink> })._links;
		// U-DECISION: the steps stand under the record's own line, above what it links, so what a press came to shows beside the record and the control pressed.
		return html`${states === undefined ? nothing : html`<div class="row-line">${taskStatesTpl(states, InReadSchema.optional().parse(this.row[IN_READ_FIELD]))}</div>`}<shu-record-steps compact label=${record.label} record-id=${record.id} .links=${links} .level=${this.row[LinkRelations.ACCESS_LEVEL.rel]}></shu-record-steps>
			${layoutLinksTpl([record.label])}${this.#outcomesTpl(record)}`;
	}

	/** The records the record generated, as cards, with how many there are where the cards show fewer, or the refusal of their read. */
	#outcomesTpl(record: TRecordName): TemplateResult | typeof nothing {
		const { page } = this.#outcomes;
		if (page === undefined || page.cards.length === 0) return loadRefusalTpl(this.#outcomes);
		const { counts, cards } = page;
		const shown = cards.length < counts.total || counts.saturated ? ` (${cards.length} of ${statedTotal(counts)})` : "";
		return html`${loadRefusalTpl(this.#outcomes)}<section data-concern=${SHU_CONCERNS["row-outcomes"]} data-concern-key=${record.id}>
			<span class="section-label">generated${shown}</span>
			${cards.map((model) => html`<shu-record-card .model=${model}></shu-record-card>`)}
		</section>`;
	}
}

defineElement(SHU_TAG.ROW_DETAIL, ShuRowDetail);
