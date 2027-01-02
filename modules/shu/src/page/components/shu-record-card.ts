/**
 * <shu-record-card>: a record as the index shows it in a card or a thread, compactly: a line of who made it, where it is posted (titled
 * by the field that states it), its access and its time, then its headline with its body's excerpt beside it or a summary of its
 * fields, and the counts of the records that reach it (`<shu-record-counts>`), which read the record's links through `RecordContext`, the
 * record the card provides. In a thread it states
 * the records it threads under past its parent, and the control that collapses its replies. The slots come from `cardModel`, so the
 * card doesn't hold a rule of its own for any type.
 *
 * A press on the card selects its record, as a row of the table does, and a press on a link or a control inside it follows that
 * target alone.
 *
 * Events dispatched:
 *   row-click: { individualId, label, ctrlKey }
 *   branch-toggle: { individualId }
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, labelledAs } from "./accessible-attributes.js";
import { html, css, unsafeCSS, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles, SHU_METADATA_CSS } from "./styles.js";
import { originLink, recordRef } from "./shu-ref.js";
import { externalLinkTpl } from "./ref-navigation.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { markdownTpl } from "./shu-markdown.js";
import { accessMarkTpl } from "./shu-access-level.js";
import { marksRecord } from "../derivations/access.js";
import { formatInstant, readerZone } from "../derivations/time-format.js";
import { statedCount, type TCardModel, type TCardRef } from "../derivations/card-model.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { REPLIES_TALLY_LABEL } from "@haibun/core/lib/domains/hypermedia.js";
import "./shu-record-steps.js";
import "./shu-record-counts.js";
import type { TParentEdge, TThreadRow } from "../derivations/spanning-forest.js";
import { provideRecord } from "../controllers/record-context.js";
import { correctionBadgeTpl, modelDerivedBadgeTpl, stalenessBadgeTpl, stateBadgeTpl } from "./state-badge.js";
import { outcomeBadge } from "../derivations/state-badge.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** The text between a card's headline and its body's excerpt, written as text so a copy of the card keeps it. */
const CARD_TEXT_SEPARATOR = " — ";

/** The event a thread's branch control dispatches, which collapses or opens the record's replies. */
export const BRANCH_TOGGLE = "branch-toggle";

/** The elements inside a card that follow their own target, so a press on one doesn't select the card's record. */
const OWN_TARGETS = "a, button, input, textarea, select, summary, label, form, shu-ref, shu-record-steps, shu-step-caller, shu-record-counts";

/** A record's place in a thread, as its card shows it. */
export type TCardPlace = Pick<
	TThreadRow<unknown>,
	"visualDepth" | "overflowDepth" | "ancestorRails" | "hasChildren" | "descendantCount" | "collapsed" | "offPageParents" | "crossParents" | "cycleParents"
>;

/** Returns a slot that names a record as a link to it; a web address, as a link that shows it without its scheme; else its text. */
function slotTpl(slot: TCardRef | { text: string; origin?: string }): TemplateResult {
	if ("address" in slot) return html`${recordRef(slot.address, slot.text)}${slot.origin === undefined ? nothing : html` · ${originLink(slot.origin)}`}`;
	if (slot.origin !== undefined && slot.text.startsWith(slot.origin)) return externalLinkTpl(slot.text, slot.text.replace(/^https?:\/\//, ""));
	return html`<span>${slot.text}</span>`;
}

/** Returns a record a thread edge reaches, as a link to it. */
const parentTpl = (edge: TParentEdge): TemplateResult => recordRef({ persistedAs: edge.persistedAs, id: edge.id }, edge.displayLabel);

/** The records a card marks as absent or as changed. */
// C-DECISION: a card's read states the label of each record it names, and not whether the store holds the record, so a card marks none. The record's view does.
const NONE_MARKED = { unheld: new Set<string>(), changed: new Map<string, never>() };

/** The record a card opens: the one its headline names, which is its own unless another titles it (`headlineOf`). */
export const openedByCard = (model: Pick<TCardModel, "address" | "headlineOf">): TCardModel["address"] => (model.headlineOf === undefined ? model.address : model.headlineOf);

export class ShuRecordCard extends ShuElement<typeof EmptyStateSchema> {
	/** The card is part of the stream that shows it, which summarizes the records it shows for a conversation. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** The record the card shows. */
	override presents(): readonly TRecordName[] {
		return this.model === undefined ? [] : [{ label: this.model.address.persistedAs, id: this.model.address.id }];
	}

	static styles = [
		shuBaseStyles,
		css`
			/* The host is a size container, so its header and body wrap by the card's width: a host's width is the column's, which a
			   virtualized row states, and doesn't depend on the card's content. */
			:host { display: block; container-type: inline-size; }
			/* A record's ref reads as the card's text, in its font, rather than as code. */
			.record { padding: var(--shu-space-2) var(--shu-space-3); border-radius: var(--shu-radius); cursor: pointer; --shu-ref-font: var(--shu-font-reading); --shu-ref-font-size: 1em; }
			.record:hover { background: var(--shu-bg-soft); }
			.record:focus-visible { outline: var(--shu-space-1) solid var(--shu-accent); outline-offset: calc(-1 * var(--shu-space-1)); }
			.record.selected { background: var(--shu-bg-info-soft); }
			/* U-DECISION: the card's line wraps as one row, so on a phone its sender, its labelled reference and its access and time
			   continue onto the next line together rather than each taking a line of its own. */
			.card-line { display: flex; flex-wrap: wrap; gap: var(--shu-space-1) var(--shu-space-2); align-items: baseline; min-inline-size: 0; ${unsafeCSS(SHU_METADATA_CSS)} }
			.card-line .actor { color: var(--shu-fg); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-inline-size: 100%; }
			.card-line .scope { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-inline-size: 100%; }
			.card-line .relation { color: var(--shu-fg-faded); }
			.card-line .end { margin-inline-start: auto; display: flex; gap: var(--shu-space-2); align-items: baseline; flex: none; }
			.card-line time { font-variant-numeric: tabular-nums; }
			.card-text {
				margin: 0;
				line-height: 1.4;
				overflow-wrap: anywhere;
				display: -webkit-box;
				-webkit-line-clamp: 2;
				-webkit-box-orient: vertical;
				overflow: hidden;
			}
			.card-text.whole { display: block; }
			.card-headline { font-weight: 600; color: var(--shu-fg); }
			.card-body { color: var(--shu-fg-muted); user-select: text; }
			.relations, .summary { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); display: flex; flex-wrap: wrap; gap: var(--shu-space-2); }
			.card-footer { display: flex; flex-wrap: wrap; gap: var(--shu-space-3); ${unsafeCSS(SHU_METADATA_CSS)} font-variant-numeric: tabular-nums; }
			.card-footer shu-record-steps { flex-basis: 100%; }
			.depth { color: var(--shu-fg-faded); }
			.thread { display: flex; }
			.rail { inline-size: var(--shu-space-5); flex: none; }
			.rail.continues { box-shadow: inset var(--shu-border-w) 0 var(--shu-border); }
			.thread .record { flex: 1; min-inline-size: 0; }
		`,
	];

	/** The record's card. */
	@property({ attribute: false }) accessor model: TCardModel | undefined = undefined;
	/** Whether the record is selected. */
	@property({ type: Boolean }) accessor selected = false;
	/** Whether the record is one of several selected ones, whose calls their list offers once (`<shu-selected-steps>`), so the card doesn't offer its own. */
	@property({ type: Boolean }) accessor oneOfSeveral = false;
	/** The record's place in a thread, where the card shows a thread. */
	@property({ attribute: false }) accessor place: TCardPlace | undefined = undefined;
	/** Whether the card's scope holds records of more than one level, where a card marks a level its type permits. */
	@property({ type: Boolean }) accessor mixedAccess = false;

	/** Whether the card shows the whole of the text its read returned, rather than its first lines. */
	@property({ type: Boolean }) accessor whole = false;

	/** The record the card shows, which its counts read. */
	readonly #record = provideRecord(this);

	constructor() {
		super(EmptyStateSchema);
	}

	protected override willUpdate(changed: PropertyValues): void {
		super.willUpdate(changed);
		if (!changed.has("model")) return;
		const model = this.model;
		this.#record.setValue(model === undefined ? undefined : { address: model.address, links: model.links, ...NONE_MARKED });
	}

	#onPress = (e: MouseEvent): void => {
		if (e.composedPath().some((target) => target instanceof Element && target !== this && target.matches(OWN_TARGETS))) return;
		e.stopPropagation();
		this.#select(e.ctrlKey || e.metaKey);
	};

	/** Selects the card's record, as a press on it does, with `ctrlKey` adding it to the selection. */
	#select(ctrlKey: boolean): void {
		const model = this.model;
		if (model === undefined) return;
		this.dispatchEvent(
			new CustomEvent(SHU_EVENT.ROW_CLICK, { detail: { individualId: model.address.id, label: model.address.persistedAs, ctrlKey }, bubbles: true, composed: true }),
		);
	}

	/** The keys of a focused card: Enter selects its record, and Escape in one of its controls returns focus to the card. The column
	 *  strip moves among the cards. A key in a control the card holds, such as an inline form's text, stays with it. */
	#onKey = (e: KeyboardEvent): void => {
		const article = this.#article();
		if (e.key === "Escape" && e.target !== article) {
			article?.focus();
			return;
		}
		if (e.composedPath()[0] !== article) return;
		if (e.key === "Enter") {
			e.preventDefault();
			this.#select(e.ctrlKey || e.metaKey);
		}
	};

	#article = (): HTMLElement | null => this.shadowRoot?.querySelector<HTMLElement>("article") ?? null;

	/** The card as a column's item: the element that takes focus, which a press and Enter select. */
	get item(): HTMLElement | null {
		return this.#article();
	}

	#toggleBranch = (): void => {
		const model = this.model;
		if (model === undefined) return;
		this.dispatchEvent(new CustomEvent(BRANCH_TOGGLE, { detail: { individualId: model.address.id }, bubbles: true, composed: true }));
	};

	render(): TemplateResult {
		const model = this.model;
		if (model === undefined) return html``;
		const card = this.#card(model);
		const place = this.place;
		if (place === undefined) return card;
		const rails = Array.from({ length: place.visualDepth }, (_, at) => html`<span class="rail ${place.ancestorRails[at] === true ? "continues" : ""}"></span>`);
		return html`<div class="thread">${rails}${card}</div>`;
	}

	#card(model: TCardModel): TemplateResult {
		const id = model.address.id;
		const place = this.place;
		const zone = readerZone();
		// A card is an article named by its headline, or by its body where it doesn't hold one, so a reader's assistive technology
		// states which record it is, and a step finds it by its role and that name.
		const name = model.headline ?? model.body?.text;
		const time = model.time;
		const opened = openedByCard(model);
		const text =
			model.headline === undefined && model.body === undefined
				? nothing
				: html`<div class="card-text ${this.whole ? "whole" : ""}">${model.headline === undefined ? nothing : html`<span class="card-headline" data-concern=${SHU_CONCERNS["card-headline"]}>${recordRef(opened, model.headline)}</span>`}${
						model.body === undefined
							? nothing
							: html`${model.headline === undefined ? nothing : CARD_TEXT_SEPARATOR}<span class="card-body" data-concern=${SHU_CONCERNS["card-body"]}>${model.body.markdown ? markdownTpl(model.body.text, this.whole) : model.body.text}</span>`
					}</div>`;
		return html`<article class="record ${this.selected ? "selected" : ""}" ${labelledAs(name)} data-concern=${SHU_CONCERNS.card} data-concern-key=${id} data-opens=${paneHref({ paneType: "entity", ...opened })} tabindex="-1" @click=${this.#onPress} @keydown=${this.#onKey}>
			<header class="card-line">
				${model.actor === undefined ? nothing : html`<span class="actor">${slotTpl(model.actor)}</span>`}
				${
					// U-DECISION: a reference the card's scope names reads after the relation that reaches it, such as "context Roadmap", so
					// it doesn't read as the card's own subject.
					model.scope === undefined ? nothing : html`<span class="scope"><span class="relation">${model.scope.relation}</span> ${slotTpl(model.scope.shown)}</span>`
				}
				<span class="end">
					${model.outcome === undefined ? nothing : stateBadgeTpl({ ...outcomeBadge(model.outcome.outcome, model.outcome.statedBy), concern: pageConcern("card-outcome"), about: model.address })}
					${model.stale === undefined ? nothing : stalenessBadgeTpl(model.stale, model.address, pageConcern("record-staleness", id))}
					${model.corrected === undefined ? nothing : correctionBadgeTpl(model.corrected, model.address, pageConcern("record-correction", id))}
					${model.modelDerived === undefined ? nothing : modelDerivedBadgeTpl(model.modelDerived, model.address, pageConcern("record-model-derived", id))}
					${marksRecord(model.access, { mixed: this.mixedAccess }) ? accessMarkTpl(model.access) : nothing}
					${time === undefined ? nothing : html`<time datetime=${time.iso} title=${time.iso}>${formatInstant(time.iso, new Date(), zone)}${time.edited ? " · edited" : ""}</time>`}
				</span>
			</header>
			${text}
			${place === undefined ? nothing : this.#relations(place, model)}
			${model.summary.length === 0 ? nothing : html`<div class="summary">${model.summary.map(({ field, value, markdown }) => html`<span>${field}: ${markdown ? markdownTpl(value) : value}</span>`)}</div>`}
			${this.#footer(model, place)}
		</article>`;
	}

	/** The records the card's record threads under past its parent, as links to them. */
	#relations(place: TCardPlace, model: TCardModel): TemplateResult | typeof nothing {
		const links = [
			...place.offPageParents.map((edge) => html`<span data-concern=${SHU_CONCERNS["card-relation"]}>${SYMBOLS.leadsTo.glyph} ${parentTpl(edge)}</span>`),
			...place.crossParents.map((edge) => html`<span data-concern=${SHU_CONCERNS["card-relation"]}>${SYMBOLS.leadsTo.glyph} Also ${parentTpl(edge)}</span>`),
			...place.cycleParents.map(
				(edge) => html`<span data-concern=${SHU_CONCERNS["card-relation"]}>${SHU_SYMBOLS.mutual.glyph} ${edge.id === model.address.id ? "Self-link" : parentTpl(edge)}</span>`,
			),
			...(model.threadParentsTruncated ? [html`<span data-concern=${SHU_CONCERNS["card-relation"]}>${recordRef(model.address, "+ more links")}</span>`] : []),
		];
		return links.length === 0 ? nothing : html`<div class="relations">${links}</div>`;
	}

	/** The card's counts, and in a thread its depth past the deepest indent and the control of the records nested under it. */
	#footer(model: TCardModel, place: TCardPlace | undefined): TemplateResult | typeof nothing {
		// A grouped tally shows each group by its value, each marked where the caller holds a record of it; another shows its count.
		// A thread shows a record's replies under it, with the control that collapses them, so its count of replies isn't shown again.
		// U-DECISION: the control states its replies as a card's count does, through statedCount and the label of the tally that threads, in the
		// footer's font, and its expanded state through aria-expanded and its marker, so a reply count reads alike in a card and a thread.
		// A card that isn't selected shows the counts that hold a record; a selected card offers each count that takes a reader's record.
		const offers = this.selected && !this.oneOfSeveral;
		const held = offers ? model.counts : model.counts.filter((count) => count.total > 0);
		const threading = model.counts.find((count) => count.threads);
		const shown = place === undefined ? held : held.filter((count) => !count.threads);
		const counts = shown.length === 0 ? nothing : html`<shu-record-counts .counts=${shown} ?selected=${offers}></shu-record-counts>`;
		const branch =
			place === undefined || !place.hasChildren
				? nothing
				: html`<button type="button" class="link shu-disclosure-marker" data-concern=${SHU_CONCERNS["card-branch"]} data-concern-key=${model.address.id} ${controlState(ARIA_PARTS.expanded, !place.collapsed)} @click=${this.#toggleBranch}>
						${statedCount(threading === undefined ? REPLIES_TALLY_LABEL : threading.label, place.descendantCount)}
					</button>`;
		const deeper = place === undefined || place.overflowDepth === 0 ? nothing : html`<span class="depth">depth ${place.visualDepth + place.overflowDepth}</span>`;
		// A selected card offers the record's calls beside its counts, as its column does.
		const steps = offers
			? html`<shu-record-steps compact label=${model.address.persistedAs} record-id=${model.address.id} .links=${model.links} .level=${model.access.level}></shu-record-steps>`
			: nothing;
		if (counts === nothing && branch === nothing && deeper === nothing && steps === nothing) return nothing;
		return html`<footer class="card-footer">${counts}${deeper}${branch}${steps}</footer>`;
	}
}

defineElement(SHU_TAG.RECORD_CARD, ShuRecordCard);
