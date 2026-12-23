import { html, nothing, type TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import "./shu-spinner.js";

/**
 * The one pathway for every view's empty, unavailable or failed state. A state names the missing data and the next step
 * (`TLeadsOn`): a reference to its subject, a control that reads again or opens a view, or a refusal with its remedy. A state
 * therefore never ends in text alone. While the data is being read (`loaded` is false), the pathway reports a wait, NEVER a
 * false "no data".
 *
 * Each control supplies its own `loaded` (e.g. a run source's `loaded`, the clustered base's snapshot-loaded, or a
 * per-view fetch flag); the render is shared so the distinction is made identically everywhere. Uses the shared base
 * sheet's `.empty` presentation and the globally-registered `<shu-spinner>`.
 */

/** The next step a state offers: a reference, a control or a refusal with its remedy. */
export type TLeadsOn = TemplateResult;

/** An empty, unavailable or failed state: what isn't there, the next step it offers, and the page target of its markup. */
export type TEmptyState = { message: string | TemplateResult; next: TLeadsOn; concern?: TPageConcern };

/** The markup of a state of the given class. */
const stateOf =
	(stated: string) =>
	({ message, next, concern }: TEmptyState): TemplateResult =>
		html`<div class=${stated} data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing}>${message} ${next}</div>`;

/** The markup of an empty state. */
export const emptyState = stateOf("empty");

/** The markup of data that is UNAVAILABLE: not cached on this device and a server didn't return it. */
export const unavailableState = stateOf("empty unavailable");

/** A wait for a read, stating what it reads. */
export const waitingTpl = (reading: TemplateResult | typeof nothing): TemplateResult => html`<div class="empty"><shu-spinner visible></shu-spinner> ${reading}</div>`;

/** A wait for a read within a line of text, stating what it reads. It stays in the line, so the line keeps its height and the
 *  controls under it keep their place while the read runs. */
export const waitingInLineTpl = (reading: TemplateResult): TemplateResult => html`<em>${reading}</em>`;

/** The control that reads again what a view couldn't read. */
export const readAgainControl = (readAgain: () => void): TLeadsOn => html`<button type="button" @click=${readAgain}>Read again</button>`;

/** An empty region: a wait that states what is being read while the data is read, and the empty state once it is. */
// U-DECISION: a wait names what it reads, "Reading actuality's events…", rather than "Waiting…" alone, so a reader knows what the view
// waits for while it waits.
export function emptyOrLoading(loaded: boolean, reading: string, empty: TEmptyState): TemplateResult {
	return loaded ? emptyState(empty) : waitingTpl(html`Reading ${reading}…`);
}

/** The same pathway for data that may be UNAVAILABLE. That is a third state, distinct from loading and from empty, and the
 *  reader is told which it is rather than shown a false "no data". */
export function unavailableOrEmpty(loaded: boolean, reading: string, unavailable: TEmptyState | undefined, empty: TEmptyState): TemplateResult {
	return unavailable === undefined ? emptyOrLoading(loaded, reading, empty) : unavailableState(unavailable);
}
