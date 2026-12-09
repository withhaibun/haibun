/** The records a typed link a reader writes can name, as a list beside the field, or the statement of why none is offered. */
import { html, nothing, type TemplateResult } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { optionPart, roleOf } from "./accessible-attributes.js";
import type { LinkCompletionController } from "../controllers/link-completion-controller.js";

/** The accessible name of the list of records a link can name. */
export const LINK_COMPLETION_LABEL = "records the link can name";

/** The list of the records `links` offers, each picked by a press, with the one the keys focus selected, or why it offers none. */
export function linkCompletionTemplate(links: LinkCompletionController): TemplateResult | typeof nothing {
	const offered = links.offered;
	if (offered === undefined) return nothing;
	if ("unread" in offered) return html`<span class="link-unread" ${roleOf("status")} data-concern=${SHU_CONCERNS["link-completion-unread"]}>${offered.unread}</span>`;
	if (offered.hits.length === 0) return nothing;
	return html`<ul class="link-completion" ${roleOf("listbox", LINK_COMPLETION_LABEL)} data-concern=${SHU_CONCERNS["link-completion"]}>
		${offered.hits.map(
			(hit, at) =>
				html`<li ${optionPart(at === offered.focus)} @mousedown=${(e: MouseEvent) => (e.preventDefault(), links.pick(at))}>${hit.title} <span class="secondary">${hit.persistedAs}</span></li>`,
		)}
	</ul>`;
}
