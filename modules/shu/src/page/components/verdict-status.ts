/**
 * The status of a statement or a claim as the page shows it: its mark and its word, described by its sentence. The mark is hidden
 * from assistive technology, which reads the word and the sentence, so colour and a symbol aren't the only signal of a status.
 */
import type { TPageConcern } from "../../domains/concern-targets.js";
import { html, nothing, type TemplateResult } from "lit";
import { STATUS_MARK, type TStatementStatus } from "@haibun/core/lib/domains/protocol.js";

// U-DECISION (A6): a verdict states its word as text beside its mark, so colour isn't its only signal. A change of a verdict reaches a
// reader through the page's one live region (A5), so a listed verdict doesn't take the status role, which would make each of them a
// live region of its own.
/** The status `status`, under the page target `concern`, described by `sentence`. */
export const verdictStatusTpl = (concern: TPageConcern, sentence: string, status: TStatementStatus): TemplateResult =>
	html`<span class="verdict verdict-${status}" data-concern=${concern.concern} data-concern-key=${concern.key ?? nothing} aria-description=${sentence}><span aria-hidden="true">${STATUS_MARK[status]}</span> ${status}</span>`;
