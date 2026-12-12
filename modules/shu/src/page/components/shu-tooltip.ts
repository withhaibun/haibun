/**
 * <shu-tooltip>: the hover box that shows an element's description beside it. The element it describes is slotted into the
 * component, and the box shows while a pointer rests on the component or a link in the box holds focus, so a description that
 * links stays pressable and reachable with the keyboard. The description renders as markdown through <shu-markdown>, as every
 * other surface of a markdown description does.
 * A press on the element closes the box until the pointer enters again or focus leaves, since a pressed element keeps focus and its box
 * would stay over what lies beside it.
 */
import { html, css, type TemplateResult } from "lit";
import { roleOf } from "./accessible-attributes.js";
import { property } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { markdownTpl } from "./shu-markdown.js";
import { shuBaseStyles } from "./styles.js";

export class ShuTooltip extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		css`
			:host { position: relative; display: inline-block; }
			.tooltip-box {
				display: none; position: absolute; left: 0; top: 100%; z-index: 1; max-width: 40ch; padding: var(--shu-space-2);
				background: var(--shu-bg-elevated); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius);
				text-align: left; font-weight: 400; white-space: normal;
			}
			:host(:hover) .tooltip-box, :host(:focus-within) .tooltip-box { display: block; }
			:host([dismissed]) .tooltip-box { display: none; }
		`,
	];

	/** Whether a press on the described element closed the box. */
	@property({ type: Boolean, reflect: true }) accessor dismissed = false;

	#reopen = (): void => {
		this.dismissed = false;
	};

	constructor() {
		super(EmptyStateSchema);
		this.addEventListener("pointerenter", this.#reopen);
		this.addEventListener("focusout", this.#reopen);
	}

	/** The description the box shows, as markdown. */
	@property({ attribute: false }) accessor text = "";

	/** The description is part of the view that shows it, which summarizes it. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	render(): TemplateResult {
		return html`<slot @click=${() => (this.dismissed = true)}></slot><div class="tooltip-box" ${roleOf("tooltip")}>${markdownTpl(this.text)}</div>`;
	}
}

defineElement(SHU_TAG.TOOLTIP, ShuTooltip);
