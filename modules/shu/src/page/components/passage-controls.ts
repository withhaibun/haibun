/** The controls of a passage that a reader selects, which a body with notes and every other text of a column offer alike. */
import { html, nothing, type TemplateResult } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_EVENT } from "../../domains/elements.js";
import { barModeLabel } from "../derivations/step-input.js";

/** Keeps the reader's selection as a control is pressed: the control acts on the click that follows, which Enter or Space on it also sends. */
export const keepsSelection = (event: Event): void => event.preventDefault();

/** Returns the control that opens the ask with `quote` in its draft, and then calls `asked`. `label` and `id` are the record the passage is of, where it is of one. */
export function askAboutTpl(quote: string, { label, id }: { label?: string; id?: string }, asked: () => void): TemplateResult {
	const ask = (): void => {
		asked();
		document.dispatchEvent(new CustomEvent(SHU_EVENT.QUOTE_ASK, { detail: { quote } }));
	};
	return html`<button type="button" data-concern=${SHU_CONCERNS["selection-ask"]} data-record-label=${label ?? nothing} data-record-id=${id ?? nothing} data-quote=${quote}
		@mousedown=${keepsSelection} @click=${ask}>${barModeLabel("ask")}</button>`;
}
