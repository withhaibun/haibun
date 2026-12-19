/** The records a typed link a reader writes can name, as a list beside the field, or the statement of why none is offered. */
import { html, nothing, type TemplateResult } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { optionPart, roleOf } from "./accessible-attributes.js";
import type { LinkCompletionController } from "../controllers/link-completion-controller.js";
import type { TLinkHit } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { TYPE_MORE } from "@haibun/core/lib/domains/link-completion.js";

/** The accessible name of the list of records a link can name. */
export const LINK_COMPLETION_LABEL = "records this link can point to";

/** The list of the records `links` offers, each picked by a press, with the one the keys focus selected, or why it offers none. */
export function linkCompletionTemplate(links: LinkCompletionController): TemplateResult | typeof nothing {
	const offered = links.offered;
	if (offered === undefined) return nothing;
	if ("unread" in offered) return html`<span class="link-unread" ${roleOf("status")} data-concern=${SHU_CONCERNS["link-completion-unread"]}>${offered.unread}</span>`;
	if (offered.hits.length === 0) return nothing;
	return html`<ul class="link-completion" ${roleOf("listbox", LINK_COMPLETION_LABEL)} data-concern=${SHU_CONCERNS["link-completion"]}>
			${offered.hits.map((hit, at) => html`<li ${optionPart(at === offered.focus)} @mousedown=${(e: MouseEvent) => (e.preventDefault(), links.pick(at))}>${hitText(hit)}</li>`)}
		</ul>
		${offered.more ? html`<span class="secondary" ${roleOf("status")} data-concern=${SHU_CONCERNS["link-completion-more"]}>${TYPE_MORE}</span>` : nothing}`;
}

/** A hit's text: its id, with the part the draft typed marked, where the draft names it by its id, and else its title, beside its type. */
const hitText = ({ title, id, typed, persistedAs }: TLinkHit): TemplateResult =>
	html`${typed === undefined ? title : html`<mark>${typed}</mark>${id.slice(typed.length)}`} <span class="secondary">${persistedAs}</span>`;
