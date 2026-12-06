/**
 * <shu-record-counts>: the counts of the records that reach a record, as its card shows them: a grouped tally by each group's value,
 * another by its glyph or label, each marked where the caller holds a record it counts. On a selected card each count is a control:
 * a press adds the caller's record of it through the record's act link, or removes the caller's own record through its undo link. The
 * links are the record's, which the view that shows the record provides (`RecordContext`), and a press fills the link's one open input
 * as a reader's inline input does (`filledCall`): a waypoint's call takes the value in its open placeholder, with the time of the press.
 *
 * Events dispatched:
 *   step-success: the result of a press's call, after which the index reads its records again
 */
import { cardCountKey, pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState } from "./accessible-attributes.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { statedCount, type TCardCount } from "../derivations/card-model.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { findStep, StepsChangedController } from "../controllers/registry-controller.js";
import { filledCall, openInputsOf } from "../derivations/record-steps.js";
import { pageMay } from "../controllers/authority-controller.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import { consumeRecord } from "../controllers/record-context.js";
import "./shu-refusal.js";

/** What a press on a count does: the call that removes the caller's record of it where the caller holds one, else the call that adds
 *  one, each with its one open input filled and the time of the press its call states, and the action the call requires. */
type TToggle = { method: string; paramsAt: (pressed: Date) => Record<string, unknown>; capability: string };

/** The class of a count, marked held where the caller holds a record it counts. */
const countClass = (held: boolean): string => (held ? "count held" : "count");

/** A count's page target: the tally's id, and its group after a hyphen where it states one. */
type TCountIds = { concern: TPageConcern };
const countIds = (id: string, bucket?: string): TCountIds => ({ concern: pageConcern("card-count", cardCountKey(id, bucket)) });

/** Returns a count as text, marked where the caller holds a record it counts. */
const countTpl = (text: string, mine: boolean, { concern }: TCountIds): TemplateResult =>
	html`<span class=${countClass(mine)} data-concern=${concern.concern} data-concern-key=${concern.key ?? nothing}>${text}</span>`;

/** Returns the call a press on a count makes with `link`, its open input taking `value` where the press holds one. Throws as the count
 *  renders where the page doesn't hold the link's step, or the link leaves another number of inputs open than the press fills. */
// U-DECISION: a count whose call the page's steps don't hold yet shows as text, and the counts render again as the page reads its steps,
// so a count a card renders before the steps arrive becomes a control once they do.
function toggleOf(link: TCallLink, value: string | undefined): TToggle | undefined {
	const step = findStep(link.method);
	if (step === undefined) return undefined;
	// A count without a value, as a grouped tally at 0 is while its groups are empty, is a control only where its call leaves its
	// inputs filled; a count that holds a value fills the call's one open input.
	if (value === undefined && openInputsOf(step, link).length > 0) return undefined;
	const paramsAt = (pressed: Date) => filledCall(step, link, value, pressed, `a card's count calls ${link.method}, which`);
	paramsAt(new Date());
	return { method: link.method, paramsAt, capability: step.capability };
}

// U-DECISION: the counts are the first reader of RecordContext. A count names its tally's act and undo links by rel, and the counts read
// the links from the record the card provides, so the card doesn't copy a link into each count.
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
		`,
	];

	/** The counts the card shows. */
	@property({ attribute: false }) accessor counts: TCardCount[] = [];
	/** Whether the card is selected, where its counts are controls. */
	@property({ type: Boolean }) accessor selected = false;

	/** The record the card shows, whose links a press follows. */
	readonly #record = consumeRecord(this);
	/** The call a press makes: under way, which disables the counts so a press doesn't make it twice, returned, or refused, which the
	 *  counts show until the next press. */
	readonly #call = new StepCallController(this);
	/** Renders the counts again as the page reads its steps, by which a count's control names its call. */
	readonly #steps = new StepsChangedController(this, () => this.requestUpdate());

	constructor() {
		super(EmptyStateSchema);
	}

	/** Returns what a press on `count` does: undo the caller's record `mineId` where it holds one and the record offers the undo, else
	 *  add one with `value`, where the record offers the act. */
	#toggleFor(count: TCardCount, mineId: string | undefined, value: string | undefined): TToggle | undefined {
		const links = this.#record.value?.links;
		const linked = (rel: string | undefined) => (rel === undefined || links === undefined ? undefined : links[rel]);
		const undo = linked(count.undoLink);
		if (mineId !== undefined) return undo === undefined ? undefined : toggleOf(undo, mineId);
		const act = linked(count.actLink);
		return act === undefined ? undefined : toggleOf(act, value);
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
		const refusal = this.#call.refusal;
		return html`${counts}${refusal === undefined ? nothing : html`<shu-refusal data-concern=${SHU_CONCERNS["card-refusal"]} .refusal=${refusal}></shu-refusal>`}`;
	}

	/** A count as text, or on a selected card, the control a press on which adds or removes the caller's record of it. */
	#count(count: TCardCount, text: string, mineId: string | undefined, value: string | undefined, ids: TCountIds): TemplateResult {
		const toggle = this.selected ? this.#toggleFor(count, mineId, value) : undefined;
		if (toggle === undefined) return countTpl(text, mineId !== undefined, ids);
		const allowed = pageMay(toggle.capability);
		const busy = this.#call.calling;
		return html`<button
			type="button"
			class=${countClass(mineId !== undefined)}
			data-concern=${ids.concern.concern}
			data-concern-key=${ids.concern.key ?? nothing}
			${controlState(ARIA_PARTS.pressed, mineId !== undefined)}
			${controlState(ARIA_PARTS.busy, busy)}
			?disabled=${busy}
			title=${allowed ? (mineId === undefined ? count.label : `Undo ${count.label}`) : `requires ${toggle.capability}`}
			@click=${() => void this.#toggle(toggle)}
		>${allowed ? "" : "🔒 "}${text}</button>`;
	}

	/** Makes the call a press on a count makes, and states its success, after which the index reads its records again, or shows why
	 *  the call was refused. */
	async #toggle({ method, paramsAt }: TToggle): Promise<void> {
		if (this.#call.calling) return;
		await this.#call.call(method, paramsAt(new Date()));
		const returned = this.#call.returned;
		if (returned !== undefined) this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: returned.result }));
	}
}

defineElement(SHU_TAG.RECORD_COUNTS, ShuRecordCounts);
