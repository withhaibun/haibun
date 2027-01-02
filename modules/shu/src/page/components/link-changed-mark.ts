/** The mark of a link to a record that changed after the record that holds the link was written, so a reader sees which of its sentences rest on a changed source. */
import { html, type TemplateResult } from "lit";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import type { TRecordChange } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { roleOf } from "./accessible-attributes.js";

/** The mark of a link to the record `id`, whose title states what became of the record since the record that holds the link was written. */
export function changedMark(change: TRecordChange["change"], id: string): TemplateResult {
	const said = `${change} after this was written`;
	return html`<span style="color: var(--shu-warn)" title=${said} data-concern=${SHU_CONCERNS["link-changed"]} data-concern-key=${id} ${roleOf("img", said)}>${SYMBOLS.stale.glyph}</span>`;
}
