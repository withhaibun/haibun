/**
 * <shu-selected-steps>: the calls that every one of several selected records offers, such as the tag that adds them to a collection. A reader fills the one input of
 * a call once, and the form makes the call for each record in turn. Where a call is refused, the form stops, shows the refusal and its remedy, and makes the calls
 * that are left when the reader sends it again or the remedy makes the refused one.
 */
import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { recordSteps } from "../controllers/registry-controller.js";
import { OfferedSteps } from "../controllers/pane-access-controller.js";
import { recordsOfRows } from "../controllers/record-controller.js";
import { callsAmongLinksOf } from "../derivations/card-model.js";
import { operationLabel, sharedCalls, type TSharedCall } from "../derivations/record-steps.js";
import { controlState } from "./accessible-attributes.js";
import { offeredCallForm } from "./offered-call.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { stepControl } from "./step-control.js";
import { shuBaseStyles } from "./styles.js";

/** How many records are selected, as the line of their calls states it. */
export const selectedSaid = (count: number): string => `${count} selected`;
/** The control that selects each of the `listed` records of the index. */
export const selectAllSaid = (listed: number): string => `Select all ${listed} listed`;

export class ShuSelectedSteps extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		css`:host { display: block; } .calls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2); padding: var(--shu-space-2) 0; }`,
	];

	/** The selected records, as the index read them. */
	@property({ attribute: false }) accessor records: ReadonlyArray<Record<string, unknown>> = [];
	/** How many records the index lists. */
	@property({ type: Number }) accessor listed = 0;
	/** The rel of the call whose form is open. */
	@state() private accessor opened: string | undefined = undefined;
	readonly #offered = new OfferedSteps(this, () => this.pane);

	constructor() {
		super(EmptyStateSchema);
	}

	/** The index that selects the records states them. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	render(): TemplateResult {
		const calls = sharedCalls(this.records.flatMap((row) => recordsOfRows([row]).map(({ label, id }) => recordSteps(label, id, callsAmongLinksOf(row)))));
		const opened = calls.find(({ rel }) => rel === this.opened);
		const selectsAll = (): void => void this.dispatchEvent(new CustomEvent(SHU_EVENT.SELECT_ALL));
		return html`<div class="calls" data-concern=${SHU_CONCERNS["selected-steps"]}><span>${selectedSaid(this.records.length)}</span>
				${this.records.length === this.listed ? nothing : html`<button type="button" class="link" data-concern=${SHU_CONCERNS["select-all"]} @click=${selectsAll}>${selectAllSaid(this.listed)}</button>`}
				${calls.map((call) => this.#control(call))}</div>
			${opened === undefined ? nothing : this.#form(opened)}`;
	}

	#control({ rel, step }: TSharedCall): TemplateResult {
		const open = this.opened === rel;
		return html`<button type="button" data-concern=${SHU_CONCERNS["selected-step"]} data-concern-key=${rel} ${controlState(ARIA_PARTS.expanded, open)} ${stepControl(
			this.#offered.offer(step),
			{ title: step.summary },
			() => void (this.opened = open ? undefined : rel),
		)}>${operationLabel(step.verb)}</button>`;
	}

	#form({ step, others }: TSharedCall): TemplateResult {
		const close = (): void => void (this.opened = undefined);
		return offeredCallForm(step, step.verb, { succeeded: close, cancelled: close, others });
	}
}

defineElement(SHU_TAG.SELECTED_STEPS, ShuSelectedSteps);
