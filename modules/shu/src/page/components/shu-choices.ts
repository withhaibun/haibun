/**
 * <shu-choices>: a field that takes several of its options. Closed, it is one button that states the chosen options, or `any`
 * where there are none. A press opens a popover of checkboxes, one for each option, which the browser closes on a press outside
 * it or on Escape. Each check reports the chosen values to its holder.
 */
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { labelledAs } from "./accessible-attributes.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import { defineElement } from "../controllers/element-controller.js";
import type { TSelectOption } from "../derivations/catalog.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { placeAt } from "./popover-place.js";
import { shuBaseStyles, SHU_POPOVER_CSS, SHU_TRUNCATE_CSS } from "./styles.js";
import { choiceKeyOf } from "../../domains/concern-targets.js";

/** What a field with no chosen option states: the field doesn't restrict the records. */
export const ANY = "any";
/** The value of the choice of any: no value, so it restricts nothing. */
const ANY_VALUE = "";
/** The id of the list the button opens, within the element's own shadow root. */
const LIST_ID = "choices";

export class ShuChoices extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		css`
			:host { display: inline-block; font: inherit; }
			button { max-width: var(--shu-choices-max-w); ${unsafeCSS(SHU_TRUNCATE_CSS)} }
			/* The mark that the button opens a list is the look of the control, and not a part of what the button states. */
			button::after { content: " ${unsafeCSS(SHU_SYMBOLS.expanded.glyph)}" / ""; }
			[popover] { ${unsafeCSS(SHU_POPOVER_CSS)} padding: var(--shu-space-2) var(--shu-space-3); }
			/* One choice to a line: a grid places each label on its own row, whatever display a label takes. */
			[popover]:popover-open { display: grid; justify-items: start; }
			label { gap: var(--shu-space-2); white-space: nowrap; }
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
		throw new Error("<shu-choices> has no handler to report the chosen values to. Set its onChoose property.");
	};

	/** The view that holds the control states what is chosen, as part of its query's class expression, so the control adds nothing to a conversation's context. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** A focus on the element, such as from a page target that names it, is the button's. */
	override focus(options?: FocusOptions): void {
		this.shadowRoot?.querySelector("button")?.focus(options);
	}

	#choose(value: string, checked: boolean): void {
		const others = this.chosen.filter((held) => held !== value);
		this.onChoose(value === ANY_VALUE ? [] : checked ? [...others, value] : others);
	}

	#option(value: string, label: string, checked: boolean): TemplateResult {
		return html`<label
			><input
				type="checkbox"
				data-concern=${ifDefined(this.optionConcern)}
				data-concern-key=${choiceKeyOf(this.optionKey, value)}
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
		return html`<button type="button" popovertarget=${LIST_ID} title=${stated} ${labelledAs(`${this.name}: ${stated}`)}>${stated}</button>
			<div id=${LIST_ID} popover @toggle=${this.#place}>
				${this.#option(ANY_VALUE, ANY, this.chosen.length === 0)} ${this.options.map((option) => this.#option(option.value, option.label, this.chosen.includes(option.value)))}
			</div>`;
	}
}

defineElement(SHU_TAG.CHOICES, ShuChoices);
