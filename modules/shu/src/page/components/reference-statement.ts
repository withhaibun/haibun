/**
 * The one lit template of a record the instance holds only as a reference: the mark of a reference, the record, each record that refers to it
 * with its relation, the document that declares it, whether it may still arrive, and one remedy.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { REFERENCE_MARK_STYLE } from "../derivations/status-mark.js";
import { declaringDocument, mayArrive, referenceRemedy } from "../derivations/reference.js";
import { refLabel, refOf } from "../derivations/markdown.js";
import { recordRef, refTpl, relationRef } from "./shu-ref.js";

/** What the statement says of a record a later step of a running feature may write. */
export const MAY_ARRIVE_SAID = "The feature that read this link is still running, and a later step of it may read the record.";

/** The remedy's control, a link to what the remedy opens. */
function remedyTpl(cause: TUnheldCause): TemplateResult {
	const { ref } = referenceRemedy(cause);
	const opened = refOf(ref.kind, ref.target);
	if (opened === undefined)
		throw new Error(`the remedy of the reference ${cause.ref.persistedAs}:${cause.ref.id} opens a reference of the kind ${ref.kind}, but its target isn't valid`);
	return refTpl(opened, `Open ${refLabel(opened)}`, pageConcern("reference-remedy"));
}

/** The statement of the record `cause` names, as a state of the record. */
// C-DECISION: the mark is the one a graph's reference node has, so one record held as a reference reads alike in each view.
export function referenceTpl(cause: TUnheldCause): TemplateResult {
	const { ref, namedBy = [], namedByMore } = cause;
	const document = declaringDocument(cause);
	const { color, symbol } = REFERENCE_MARK_STYLE;
	return html`<span class="reference-statement" data-concern=${pageConcern("reference-statement").concern}>
		<span style=${`color: ${color}`} title=${symbol.title}>${symbol.glyph}</span> ${recordRef(ref)} is held as a reference, without its record.
		${namedBy.map(({ record, rel }) => html` ${recordRef(record)} refers to it through ${relationRef(rel)}.`)}
		${namedByMore === undefined ? nothing : " Other records refer to it too."}
		${document === undefined ? nothing : html` It is declared in ${recordRef(document.record)}${document.held ? "" : ", which isn't held either"}.`}
		${mayArrive(cause) ? html` ${MAY_ARRIVE_SAID}` : nothing} ${remedyTpl(cause)}
	</span>`;
}
