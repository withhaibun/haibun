/** Parts of a line that a separator joins. */
import { html, type TemplateResult } from "lit";

/** Returns `parts` with `separator` between each two. */
export const joined = (parts: ReadonlyArray<TemplateResult | string>, separator = ", "): TemplateResult =>
	html`${parts.map((part, at) => html`${at === 0 ? "" : separator}${part}`)}`;
