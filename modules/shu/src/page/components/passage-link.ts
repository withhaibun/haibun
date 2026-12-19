/**
 * A passage a record cites as evidence, as a view shows it: a link that opens the Body with the passage selected where the Body reads
 * as the passage quoted it, and its stale badge where the Body changed after, since the link would select a passage of a text the
 * passage didn't quote.
 */
import type { TPageConcern } from "../../domains/concern-targets.js";
import type { TemplateResult } from "lit";
import { ANCHOR_STATE } from "@haibun/core/lib/domains/quote-anchor.js";
import type { TEvidence } from "../domains/claims.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { linkTpl, passageHref, passageName } from "./ref-navigation.js";
import { stateBadgeTpl } from "./state-badge.js";

/** The page targets of a view's passage: its link, and its stale badge. */
export type TPassageConcerns = { readonly link: TPageConcern; readonly stale: TPageConcern };

/** Returns the passage `evidence` quotes of `what`, under the page targets `concerns`, with `linkClass` on its link, or its stale badge,
 *  which opens the Body as it reads now, where the Body changed after the passage quoted it. */
export function passageTpl(evidence: TEvidence, what: string, concerns: TPassageConcerns, linkClass?: string): TemplateResult | string {
	const named = passageName(what, evidence);
	const body = { persistedAs: evidence.source.label, id: evidence.source.id };
	if (evidence.state === ANCHOR_STATE.stale)
		return stateBadgeTpl({
			badge: { state: BADGE_STATE.stale, derivation: individualRemedy(body) },
			concern: concerns.stale,
			sentence: `${named}, and the Body changed after the passage quoted it`,
			about: body,
		});
	const href = passageHref(evidence);
	if (href === undefined) throw new Error(`the passage of ${what} in the ${evidence.source.label} ${evidence.source.id} can't be opened in a pane, so no link to it can be made`);
	return linkTpl(href, "quote", { concern: concerns.link, label: named, ...(linkClass === undefined ? {} : { linkClass }) });
}
