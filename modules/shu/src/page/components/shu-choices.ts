/**
 * <shu-choices>: a field that takes several of its options. Closed, it is one button that states the chosen options, or `any`
 * where there are none. A press opens a popover of checkboxes, one for each option, which the browser closes on a press outside
 * it or on Escape. Each check reports the chosen values to its holder.
 */
import { html, css, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { labelledAs } from "./accessible-attributes.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import type { TSelectOption } from "../derivations/catalog.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { placeAt } from "./popover-place.js";
import { shuBaseStyles } from "./styles.js";

/** What a field with no chosen option states: the field doesn't restrict the records. */
export const ANY = "any";

export class ShuChoices extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		css`
			:host { display: inline-block; font: inherit; }
			button { font: inherit; min-height: var(--shu-control-target); max-width: 28ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
			[popover] { position: fixed; inset: auto; margin: 0; padding: var(--shu-space-2); max-height: 240px; overflow: auto; background: var(--shu-bg); color: var(--shu-fg); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); }
			label { display: flex; align-items: center; gap: var(--shu-space-2); white-space: nowrap; min-height: var(--shu-control-target); }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
	}

	/** The field's name, which names the button beside what it states. */
	@property({ attribute: false }) accessor name = "";
	@property({ attribute: false }) accessor options: readonly TSelectOption[] = [];
	@property({ attribute: false }) accessor chosen: readonly string[] = [];
	/** The page target of each option's checkbox, keyed by `optionKey` and its value (no value for `any`). The holder states the element's own. */
	@property({ attribute: false }) accessor optionConcern: string | undefined = undefined;
	@property({ attribute: false }) accessor optionKey = "";
	@property({ attribute: false }) accessor onChoose: (values: string[]) => void = () => {
		throw new Error("shu-choices reports intent to its holder: set .onChoose");
	};

	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** A focus on the element, such as from a page target that names it, is the button's. */
	override focus(options?: FocusOptions): void {
		this.shadowRoot?.querySelector("button")?.focus(options);
	}

	#choose(value: string, checked: boolean): void {
		const others = this.chosen.filter((held) => held !== value);
		this.onChoose(value === "" ? [] : checked ? [...others, value] : others);
	}

	#option(value: string, label: string, checked: boolean): TemplateResult {
		return html`<label
			><input
				type="checkbox"
				data-concern=${ifDefined(this.optionConcern)}
				data-concern-key=${`${this.optionKey}-option-${value}`}
				value=${value}
				.checked=${live(checked)}
				@change=${(e: Event) => this.#choose(value, (e.target as HTMLInputElement).checked)}
			/>${label}</label
		>`;
	}

	#place = (e: Event): void => {
		const popover = e.target as HTMLElement;
		const button = this.shadowRoot?.querySelector("button");
		if (button && popover.matches(":popover-open")) placeAt(popover, button);
	};

	render(): TemplateResult {
		const stated = this.chosen.length === 0 ? ANY : this.chosen.map((value) => this.options.find((option) => option.value === value)?.label ?? value).join(", ");
		return html`<button type="button" popovertarget="choices" title=${stated} ${labelledAs(`${this.name}: ${stated}`)}>${stated}</button>
			<div id="choices" popover @toggle=${this.#place}>
				${this.#option("", ANY, this.chosen.length === 0)} ${this.options.map((option) => this.#option(option.value, option.label, this.chosen.includes(option.value)))}
			</div>`;
	}
}

defineElement(SHU_TAG.CHOICES, ShuChoices);
