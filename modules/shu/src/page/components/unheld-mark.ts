/** The mark of a record the store holds only as a reference, which a statement of the reference and each link to the record draw alike. */
import { html, type TemplateResult } from "lit";
import { REFERENCE_MARK_STYLE } from "../derivations/status-mark.js";
import { roleOf } from "./accessible-attributes.js";

/** Returns the mark, whose title states what it means and whose accessible name states it beside a link's text. */
export function unheldMark(): TemplateResult {
	const { color, symbol } = REFERENCE_MARK_STYLE;
	return html`<span style=${`color: ${color}`} title=${symbol.title} ${roleOf("img", symbol.label)}>${symbol.glyph}</span>`;
}
