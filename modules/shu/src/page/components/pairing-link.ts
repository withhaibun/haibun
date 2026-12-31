/** The link to the page this site serves that pairs the browser's key, which each view that a reader without access meets shows. */
import { html, nothing, type TemplateResult } from "lit";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { PHRASE } from "../../domains/guide.js";
import { PAIR_READS_SAID } from "../../domains/elements.js";
import { pageProvesDelegation } from "../controllers/authority-controller.js";
import { deploymentPairingPage } from "../controllers/hydration-controller.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { servedUnder } from "../domains/view-script.js";
import { linkTpl } from "./ref-navigation.js";

/** Returns the pairing link, under the prefix that serves this page, followed by `after`, or nothing where the deployment names no such page. */
export function pairingTpl(after: string): TemplateResult | typeof nothing {
	const page = deploymentPairingPage();
	return page === undefined ? nothing : html`<p>${linkTpl(`${servedUnder()}${page}`, PHRASE.signIn.said, { concern: pageConcern("pairing-page"), linkClass: "" })}${after}</p>`;
}

/** The causes a read of a record is refused for to a reader whose key was given no access to it. */
const UNREAD_WITHOUT_ACCESS: readonly string[] = [REFUSAL_CAUSE.unheld, REFUSAL_CAUSE.unproven];

/** Returns the pairing link beside the refused read of a record, where the page's key proves no delegation, so the record may be one its
 *  reader was given access to with another key. */
export const pairingForRefusalTpl = (refusal: TPageRefusal): TemplateResult | typeof nothing =>
	"refused" in refusal && UNREAD_WITHOUT_ACCESS.includes(refusal.refused.cause) && !pageProvesDelegation() ? pairingTpl(` ${PAIR_READS_SAID}`) : nothing;
