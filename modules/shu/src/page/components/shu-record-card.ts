/**
 * <shu-record-card>: a record as the index shows it in a card or a thread, compactly: a line of who made it, where it is posted (titled
 * by the field that states it), its access and its time, then its headline with its body's excerpt beside it or a summary of its
 * fields, and the counts of the records that reach it. In a thread it states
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
import { html, css, unsafeCSS, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { cardCountTestId, SHU_TEST_IDS } from "../../domains/test-ids.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles, SHU_METADATA_CSS } from "./styles.js";
import { originLink, recordRef } from "./shu-ref.js";
import { accessLevelTpl } from "./shu-access-level.js";
import { formatInstant, readerZone } from "../derivations/time-format.js";
import type { TCardCount, TCardModel, TCardRef } from "../derivations/card-model.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import * as z from "zod";
import { findStep } from "../controllers/registry-controller.js";
import { oneOpenParam } from "../derivations/record-steps.js";
import { refusalOf } from "../derivations/refusal.js";
import { pageMay } from "../controllers/authority-controller.js";
import { conduit } from "../controllers/conduit-controller.js";
import { acts } from "../domains/links.js";
import "./shu-record-steps.js";
import "./shu-refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TParentEdge, TThreadRow } from "../derivations/spanning-forest.js";

/** The event a thread's branch control dispatches, which collapses or opens the record's replies. */
export const BRANCH_TOGGLE = "branch-toggle";
/** The event a focused card dispatches for an arrow key, whose detail is how many cards focus moves: 1 for the next card,
 *  -1 for the one before it. */
export const CARD_MOVE = "card-move";
/** How many cards each arrow key moves focus. */
const MOVES: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/** The elements inside a card that follow their own target, so a press on one doesn't select the card's record. */
const OWN_TARGETS = "a, button, input, textarea, select, summary, label, form, shu-ref, shu-record-steps, shu-step-caller";

/** A record's place in a thread, as its card shows it. */
export type TCardPlace = Pick<
	TThreadRow<unknown>,
	"visualDepth" | "overflowDepth" | "ancestorRails" | "hasChildren" | "descendantCount" | "collapsed" | "offPageParents" | "crossParents" | "cycleParents"
>;

/** Returns a slot that names a record as a link to it; a web address, as a link that shows it without its scheme; else its text. */
function slotTpl(slot: TCardRef | { text: string; origin?: string }): TemplateResult {
	if ("address" in slot) return html`${recordRef(slot.address, slot.text)}${slot.origin === undefined ? nothing : html` · ${originLink(slot.origin)}`}`;
	if (slot.origin !== undefined && slot.text.startsWith(slot.origin))
		return html`<a href=${slot.text} target="_blank" rel="noopener" @click=${(e: Event) => e.stopPropagation()}>${slot.text.replace(/^https?:\/\//, "")}</a>`;
	return html`<span>${slot.text}</span>`;
}

/** The class of a count, marked held where the caller holds a record it counts. */
const countClass = (held: boolean): string => (held ? "count held" : "count");

/** Returns a count of a card, marked where the caller holds a record it counts. */
const countTpl = (text: string, mine: boolean, testid: string): TemplateResult => html`<span class=${countClass(mine)} data-testid=${testid}>${text}</span>`;

/** What a press on a count does: the call that removes the caller's record of it where the caller holds one, else the call that adds
 *  one, each with its one open input filled, and the action the call requires. */
type TToggle = { method: string; params: Record<string, unknown>; capability: string };

/** Returns the call a press on a count makes with `link`, its one open input taking `value`. Throws where the step leaves more than one
 *  input open, since a press doesn't fill another. */
function toggleOf(link: TCallLink, value: string): TToggle {
	const step = findStep(link.method);
	if (step === undefined) throw new Error(`a card's count calls ${link.method}, which the page's steps don't hold`);
	const bound = link.params === undefined ? {} : link.params;
	const input = oneOpenParam(step, bound, `a card's count calls ${link.method}, which`);
	return { method: link.method, params: { ...bound, [input]: value }, capability: step.capability };
}

/** Returns what a press on a count does: undo the caller's record `mineId` where it holds one and the count offers its undo, else add
 *  one with `value`, where the count offers its act. */
function toggleFor(count: TCardCount, mineId: string | undefined, value: string | undefined): TToggle | undefined {
	if (mineId !== undefined) return count.undo === undefined ? undefined : toggleOf(count.undo, mineId);
	return count.act === undefined || value === undefined ? undefined : toggleOf(count.act.link, value);
}

/** Returns a record a thread edge reaches, as a link to it. */
const parentTpl = (edge: TParentEdge): TemplateResult => recordRef({ persistedAs: edge.persistedAs, id: edge.id }, edge.displayLabel ?? edge.id);

export class ShuRecordCard extends ShuElement<typeof EmptyStateSchema> {
	/** The card is part of the stream that shows it, which summarizes the records it shows for a conversation. */
	summarizeForContext(): TLinkedData | null {
		return null;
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
			.card-line { display: flex; gap: var(--shu-space-2); align-items: baseline; min-inline-size: 0; ${unsafeCSS(SHU_METADATA_CSS)} }
			.card-line .actor { color: var(--shu-fg); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
			.card-line .scope { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
			.card-headline { font-weight: 600; color: var(--shu-fg); }
			.card-headline + .card-body::before { content: " — "; }
			.card-body { color: var(--shu-fg-muted); user-select: text; }
			.relations, .summary { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); display: flex; flex-wrap: wrap; gap: var(--shu-space-2); }
			.card-footer { display: flex; flex-wrap: wrap; gap: var(--shu-space-3); ${unsafeCSS(SHU_METADATA_CSS)} font-variant-numeric: tabular-nums; }
			.card-footer button { font: inherit; color: inherit; background: none; border: none; padding: 0; cursor: pointer; }
			.card-footer button:hover { color: var(--shu-fg); text-decoration: underline; }
			.card-footer shu-record-steps { flex-basis: 100%; }
			.count.held { color: var(--shu-accent); font-weight: 600; }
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
	/** The record's place in a thread, where the card shows a thread. */
	@property({ attribute: false }) accessor place: TCardPlace | undefined = undefined;

	constructor() {
		super(EmptyStateSchema);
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

	/** The keys of a focused card: Enter selects its record, an arrow key moves focus to the card next to it, and Escape in one of
	 *  its controls returns focus to the card. A key in a control the card holds, such as an inline form's text, stays with it. */
	#onKey = (e: KeyboardEvent): void => {
		const article = this.#article();
		if (e.key === "Escape" && e.target !== article) {
			article?.focus();
			return;
		}
		if (e.composedPath()[0] !== article) return;
		const move = MOVES[e.key];
		if (move !== undefined) {
			e.preventDefault();
			this.dispatchEvent(new CustomEvent(CARD_MOVE, { detail: move, bubbles: true, composed: true }));
		} else if (e.key === "Enter") {
			e.preventDefault();
			this.#select(e.ctrlKey || e.metaKey);
		}
	};

	#article = (): HTMLElement | null => this.shadowRoot?.querySelector<HTMLElement>("article") ?? null;

	/** Focuses the card itself, as an arrow key moves focus across the cards. */
	override focus(options?: FocusOptions): void {
		this.#article()?.focus(options);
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
		const ids = SHU_TEST_IDS.CARD;
		const id = model.address.id;
		const place = this.place;
		const zone = readerZone();
		// A card is an article named by its headline, or by its body where it doesn't hold one, so a reader's assistive technology
		// states which record it is, and a step finds it by its role and that name.
		const name = model.headline ?? model.body?.text;
		const time = model.time;
		const text =
			model.headline === undefined && model.body === undefined
				? nothing
				: html`<p class="card-text">${model.headline === undefined ? nothing : html`<span class="card-headline" data-testid=${ids.HEADLINE}>${recordRef(model.address, model.headline)}</span>`}${
						model.body === undefined ? nothing : html`<span class="card-body" data-testid=${ids.BODY}>${model.body.text}</span>`
					}</p>`;
		return html`<article class="record ${this.selected ? "selected" : ""}" aria-label=${name ?? nothing} data-testid="${ids.ROOT}-${id}" tabindex="0" @click=${this.#onPress} @keydown=${this.#onKey}>
			<header class="card-line">
				${model.actor === undefined ? nothing : html`<span class="actor">${slotTpl(model.actor)}</span>`}
				${model.scope === undefined ? nothing : html`<span class="scope" title=${model.scope.field}>${slotTpl(model.scope.shown)}</span>`}
				<span class="end">
					${model.access === undefined ? nothing : accessLevelTpl(model.access)}
					${time === undefined ? nothing : html`<time datetime=${time.iso} title=${time.iso}>${formatInstant(time.iso, new Date(), zone)}${time.edited ? " · edited" : ""}</time>`}
				</span>
			</header>
			${text}
			${place === undefined ? nothing : this.#relations(place, model)}
			${model.summary.length === 0 ? nothing : html`<div class="summary">${model.summary.map(({ field, value }) => html`<span>${field}: ${value}</span>`)}</div>`}
			${this.#footer(model, place)}
		</article>`;
	}

	/** The records the card's record threads under past its parent, as links to them. */
	#relations(place: TCardPlace, model: TCardModel): TemplateResult | typeof nothing {
		const testid = SHU_TEST_IDS.CARD.RELATION;
		const links = [
			...place.offPageParents.map((edge) => html`<span data-testid=${testid}>→ ${parentTpl(edge)}</span>`),
			...place.crossParents.map((edge) => html`<span data-testid=${testid}>→ Also ${parentTpl(edge)}</span>`),
			...place.cycleParents.map((edge) => html`<span data-testid=${testid}>↔ ${edge.id === model.address.id ? "Self-link" : parentTpl(edge)}</span>`),
			...(model.threadParentsTruncated ? [html`<span data-testid=${testid}>${recordRef(model.address, "+ more links")}</span>`] : []),
		];
		return links.length === 0 ? nothing : html`<div class="relations">${links}</div>`;
	}

	/** The card's counts, and in a thread its depth past the deepest indent and the control of its replies. */
	#footer(model: TCardModel, place: TCardPlace | undefined): TemplateResult | typeof nothing {
		// A grouped tally shows each group by its value, each marked where the caller holds a record of it; another shows its count.
		// A thread shows a record's replies under it, with the control that collapses them, so its count of replies isn't shown again.
		// A card that isn't selected shows the counts that hold a record; a selected card offers each count that takes a reader's record.
		const held = this.selected ? model.counts : model.counts.filter((count) => count.total > 0);
		const shown = place === undefined ? held : held.filter((count) => !count.threads);
		// A selected card's counts are controls: a press adds the caller's record of the count, or removes it where the caller holds one.
		const shownCount = (count: TCardCount, text: string, mineId: string | undefined, value: string | undefined, id: string) => {
			const toggle = this.selected ? toggleFor(count, mineId, value) : undefined;
			if (toggle === undefined) return countTpl(text, mineId !== undefined, id);
			const allowed = pageMay(toggle.capability);
			return html`<button
				type="button"
				class=${countClass(mineId !== undefined)}
				data-testid=${id}
				aria-pressed=${String(mineId !== undefined)}
				aria-busy=${String(this.#toggling)}
				title=${allowed ? (mineId === undefined ? count.label : `Undo ${count.label}`) : `requires ${toggle.capability}`}
				@click=${() => void this.#toggle(toggle)}
			>${allowed ? nothing : html`<span aria-hidden="true">🔒</span>`}${text}</button>`;
		};
		const counts = shown.flatMap((count) =>
			count.buckets === undefined
				? [shownCount(count, `${count.glyph === undefined ? count.label : count.glyph} ${count.total}`, count.mineId, count.act?.value, cardCountTestId(count.id))]
				: [
						...count.buckets.map((bucket) => shownCount(count, `${bucket.key} ${bucket.count}`, bucket.mineId, bucket.key, cardCountTestId(count.id, bucket.key))),
						...(count.saturated ? [countTpl(`+ ${count.label}`, false, cardCountTestId(count.id))] : []),
					],
		);
		const branch =
			place === undefined || !place.hasChildren
				? nothing
				: html`<button type="button" class="shu-disclosure-marker" data-testid="${SHU_TEST_IDS.CARD.BRANCH}-${model.address.id}" aria-expanded=${!place.collapsed} @click=${this.#toggleBranch}>
						${place.descendantCount} ${place.descendantCount === 1 ? "reply" : "replies"}${place.collapsed ? " hidden" : ""}
					</button>`;
		const deeper = place === undefined || place.overflowDepth === 0 ? nothing : html`<span class="depth">depth ${place.visualDepth + place.overflowDepth}</span>`;
		// A selected card offers the record's calls beside its counts, as its column does.
		const steps = this.selected
			? html`<shu-record-steps compact label=${model.address.persistedAs} record-id=${model.address.id} .links=${model.links}></shu-record-steps>`
			: nothing;
		const refused = this.#refusal === undefined ? nothing : html`<shu-refusal data-testid=${SHU_TEST_IDS.CARD.REFUSAL} .refusal=${this.#refusal}></shu-refusal>`;
		if (counts.length === 0 && branch === nothing && deeper === nothing && steps === nothing && refused === nothing) return nothing;
		return html`<footer class="card-footer">${counts}${deeper}${branch}${steps}${refused}</footer>`;
	}

	/** Whether a press on a count is in flight, so a second press is refused rather than make its call twice. */
	#toggling = false;

	/** Why the last press on a count was refused, which the card shows until the next press. */
	#refusal: TPageRefusal | undefined = undefined;

	/** Makes the call a press on a count makes, and states its success, after which the index reads its records again, or shows why
	 *  the call was refused. */
	async #toggle({ method, params }: TToggle): Promise<void> {
		if (this.#toggling) {
			this.#refusal = { error: `${method} is still running` };
			this.requestUpdate();
			return;
		}
		this.#toggling = true;
		this.#refusal = undefined;
		this.requestUpdate();
		try {
			const result = await conduit().follow(acts(method, params), `card: ${method}`, z.unknown());
			this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: result }));
		} catch (err: unknown) {
			this.#refusal = refusalOf(err);
		} finally {
			this.#toggling = false;
			this.requestUpdate();
		}
	}
}

defineElement(SHU_TAG.RECORD_CARD, ShuRecordCard);
