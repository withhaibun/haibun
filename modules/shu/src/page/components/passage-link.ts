/**
 * A passage a record cites as evidence, as a view shows it: a link that opens the Body with the passage selected where the Body reads
 * as the passage quoted it, and its stale mark where the Body changed after, since the link would select a passage of a text the
 * passage didn't quote.
 */
import type { TPageConcern } from "../../domains/concern-targets.js";
import { html, nothing, type TemplateResult } from "lit";
import { ANCHOR_STATE } from "@haibun/core/lib/domains/quote-anchor.js";
import type { TEvidence } from "../domains/claims.js";
import { linkTpl, passageHref, passageName } from "./ref-navigation.js";

/** The page targets of a view's passage: its link, and its stale mark. */
export type TPassageConcerns = { readonly link: TPageConcern; readonly stale: TPageConcern };

/** Returns the mark of a passage or a note whose Body changed after it quoted the Body: `text`, described by `description`. */
export const staleMarkTpl = (text: string, description: string, concern?: TPageConcern): TemplateResult =>
	html`<span class="anchor-stale" data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing} aria-description=${description}>${text}</span>`;

/** Returns the passage `evidence` quotes of `what`, under the page targets `concerns`, with `linkClass` on its link. */
export function passageTpl(evidence: TEvidence, what: string, concerns: TPassageConcerns, linkClass?: string): TemplateResult | string {
	const named = passageName(what, evidence);
	if (evidence.state === ANCHOR_STATE.stale) return staleMarkTpl(ANCHOR_STATE.stale, `${named}, and the Body changed after the passage quoted it`, concerns.stale);
	const href = passageHref(evidence);
	if (href === undefined) throw new Error(`the passage of ${what} in the ${evidence.source.label} ${evidence.source.id} doesn't address a pane`);
	return linkTpl(href, "quote", { concern: concerns.link, label: named, ...(linkClass === undefined ? {} : { linkClass }) });
}
