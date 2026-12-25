/**
 * <shu-record-counts>: the counts of the records that reach a record, as its card shows them: a grouped tally by each group's value,
 * another by its glyph or label, each marked where the caller holds a record it counts. On a selected card each count is a control: a press
 * adds the caller's record of it through the act link of the record, which the view that shows the record provides (`RecordContext`), and takes
 * the count's value in the link's one open input (`filledCall`). A press on a count the caller holds a record of follows the undo link that
 * record offers: it removes the record at once, or, where the link leaves an input open, as the reason of a recall, opens the link's form.
 *
 * Events dispatched:
 *   step-success: the result of a press's call, after which the index reads its records again
 */
import { cardCountKey, pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState } from "./accessible-attributes.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { statedCount, type TCardCount } from "../derivations/card-model.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { findStep } from "../controllers/registry-controller.js";
import { filledCall, lockedStepTitle, openInputsOf } from "../derivations/record-steps.js";
import { requirementsOf, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { pageLacks } from "../controllers/authority-controller.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import { consumeRecord } from "../controllers/record-context.js";
import { callRefusalTpl } from "./load-renders.js";
import { offeredCallForm } from "./offered-call.js";
import { catalog } from "../controllers/catalog-controller.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** What a press on a count does: the call it makes, or the link whose form it opens for the one input a reader states, what that does, and the action the
 *  call requires. */
type TToggle = { summary: string; requires: TRequirements } & ({ call: { method: string; params: Record<string, unknown> } } | { form: TCallLink; verb: string });

/** The class of a count, marked held where the caller holds a record it counts. */
const countClass = (held: boolean): string => (held ? "count held" : "count");

/** A count's page target: the tally's id, and its group after a hyphen where it states one. */
type TCountIds = { concern: TPageConcern };
const countIds = (id: string, bucket?: string): TCountIds => ({ concern: pageConcern("card-count", cardCountKey(id, bucket)) });

/** Returns a count as text, marked where the caller holds a record it counts. */
const countTpl = (text: string, mine: boolean, { concern }: TCountIds): TemplateResult =>
	html`<span class=${countClass(mine)} data-concern=${concern.concern} data-concern-key=${concern.key ?? nothing}>${text}</span>`;

/** Returns the call of `link` with its open input taking `value`. Throws, naming the count, where the link leaves another number of inputs open than the press
 *  fills. */
const callOf = (step: Parameters<typeof filledCall>[0], link: TCallLink, value: string | undefined) => ({
	method: link.method,
	params: filledCall(step, link, value, `a card's count calls ${link.method}, which`),
});

// U-DECISION: the counts are the first reader of RecordContext. A count names its tally's act link by rel, and the counts read the link from the
// record the card provides, so the card doesn't copy a link into each count.
export class ShuRecordCounts extends ShuElement<typeof EmptyStateSchema> {
	/** The counts are part of the card that shows them, which summarizes its record for a conversation. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: contents; }
			button { font: inherit; color: inherit; background: none; border: none; padding: 0; cursor: pointer; }
			button:hover { color: var(--shu-fg); text-decoration: underline; }
			.count.held { color: var(--shu-accent); font-weight: 600; }
			.undo { flex-basis: 100%; }
		`,
	];

	/** The counts the card shows. */
	@property({ attribute: false }) accessor counts: TCardCount[] = [];
	/** Whether the card is selected, where its counts are controls. */
	@property({ type: Boolean }) accessor selected = false;
	/** The caller's record whose undo's form is open, by its id, or undefined while none is. */
	@state() private accessor undoing: string | undefined = undefined;

	/** The record the card shows, whose links a press follows. */
	readonly #record = consumeRecord(this);
	/** The call a press makes: under way, which disables the counts so a press doesn't make it twice, returned, or refused, which the
	 *  counts show until the next press. A call that returned states its success, after which the index reads its records again. */
	readonly #call = new StepCallController(this, (outcome) => {
		if (outcome.ok) this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: outcome.value }));
	});

	constructor() {
		super(EmptyStateSchema);
	}

	// U-DECISION: a count whose call the page may not make, or whose step it doesn't hold yet, shows as text, and the counts render again as the page reads
	// its steps, so a count a card renders before the steps arrive becomes a control once they do.
	/** Returns what a press on `count` does: it removes the caller's record `mineId` where the caller holds one, else it adds one with `value`, each where the
	 *  record that offers the link does. */
	#toggleFor(count: TCardCount, mineId: string | undefined, value: string | undefined): TToggle | undefined {
		const rel = mineId === undefined ? count.actLink : count.undoLink;
		if (rel === undefined) return undefined;
		const link = mineId === undefined ? this.#record.value?.links[rel] : catalog().type(count.from)?.callOf(mineId, rel);
		const step = link === undefined ? undefined : findStep(link.method);
		if (link === undefined || step?.callable !== true) return undefined;
		const { label } = count;
		const does = { summary: link.summary === undefined ? label : `${label}: ${link.summary}`, requires: requirementsOf(step) };
		const opens = openInputsOf(step, link).length > 0;
		if (mineId !== undefined) return opens ? { ...does, form: link, verb: link.summary ?? label } : { ...does, call: callOf(step, link, undefined) };
		// A count without a value, as a grouped tally at 0 is while its groups are empty, is a control only where its call leaves its
		// inputs filled; a count that holds a value fills the call's one open input.
		return value === undefined && opens ? undefined : { ...does, call: callOf(step, link, value) };
	}

	render(): TemplateResult {
		const counts = this.counts.flatMap((count) =>
			count.buckets === undefined
				? [this.#count(count, statedCount(count.glyph === undefined ? count.label : count.glyph, count.total), count.mineId, count.actValue, countIds(count.id))]
				: [
						...count.buckets.map((bucket) => this.#count(count, statedCount(bucket.key, bucket.count), bucket.mineId, bucket.key, countIds(count.id, bucket.key))),
						...(count.saturated ? [countTpl(`+ ${count.label}`, false, countIds(count.id))] : []),
					],
		);
		return html`${counts}${this.#undoForm()}${callRefusalTpl(this.#call, SHU_CONCERNS["card-refusal"])}`;
	}

	/** The form of the undo a reader opened, beside the count it was opened from. It closes where the card isn't selected any more, or doesn't count the
	 *  caller's record. */
	#undoForm(): TemplateResult | typeof nothing {
		const undone = this.counts.find((count) => (count.buckets ?? [count]).some(({ mineId }) => mineId !== undefined && mineId === this.undoing));
		const toggle = undone === undefined || !this.selected ? undefined : this.#toggleFor(undone, this.undoing, undefined);
		if (toggle === undefined || !("form" in toggle)) return nothing;
		const close = (): void => void (this.undoing = undefined);
		return html`<div class="undo">${offeredCallForm(toggle.form, toggle.verb, { succeeded: close, cancelled: close })}</div>`;
	}

	/** A count as text, or on a selected card, the control a press on which adds or removes the caller's record of it. */
	#count(count: TCardCount, text: string, mineId: string | undefined, value: string | undefined, ids: TCountIds): TemplateResult {
		const toggle = this.selected ? this.#toggleFor(count, mineId, value) : undefined;
		if (toggle === undefined) return countTpl(text, mineId !== undefined, ids);
		const lacks = pageLacks(toggle.requires);
		const { summary } = toggle;
		const busy = this.#call.calling;
		const press =
			"form" in toggle ? () => void (this.undoing = this.undoing === mineId ? undefined : mineId) : () => void this.#call.call(toggle.call.method, toggle.call.params, ids.concern);
		return html`<button
			type="button"
			class=${countClass(mineId !== undefined)}
			data-concern=${ids.concern.concern}
			data-concern-key=${ids.concern.key ?? nothing}
			${controlState(ARIA_PARTS.pressed, mineId !== undefined)}
			${"form" in toggle ? controlState(ARIA_PARTS.expanded, this.undoing === mineId) : nothing}
			${controlState(ARIA_PARTS.busy, busy)}
			?disabled=${busy}
			title=${lacks === undefined ? summary : lockedStepTitle(summary, lacks)}
			@click=${press}
		>${lacks === undefined ? "" : `${SYMBOLS.locked.glyph} `}${text}</button>`;
	}
}

defineElement(SHU_TAG.RECORD_COUNTS, ShuRecordCounts);
