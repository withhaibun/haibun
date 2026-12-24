/** The options of a `<select>`, the one place a view's template writes them. */
import { html, nothing, type TemplateResult } from "lit";

/** Returns the option `value` of a select whose choice is `chosen`, showing `label`. It sets the option's `selected` property, since a browser
 *  ignores the attribute of an option a reader has chosen before, so a view that returns to that choice, as Back does, would show another. */
export const optionTpl = (value: string, chosen: string | undefined, label = value, title?: string): TemplateResult =>
	html`<option value=${value} title=${title ?? nothing} .selected=${value === chosen}>${label}</option>`;
