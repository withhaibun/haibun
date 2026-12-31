/** The ways a person gets access, each with the link or the control that does it, which each view that a reader without access meets shows. */
import { html, nothing, type TemplateResult } from "lit";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { PHRASE } from "../../domains/guide.js";
import { PAIR_READS_SAID } from "../../domains/elements.js";
import { pageProvesDelegation } from "../controllers/authority-controller.js";
import { deploymentPairingPage } from "../controllers/hydration-controller.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { servedUnder } from "../domains/view-script.js";
import { MEANING_SAID, phraseTpl, saidTpl } from "./phrase.js";
import { linkTpl } from "./ref-navigation.js";
import { reloadTpl } from "./reload-control.js";
import "./shu-page-key.js";

/** Returns the link to the page of this site that signs a person in, under the prefix that serves this page, or undefined where the deployment names no such page. */
function signInLink(): TemplateResult | undefined {
	const page = deploymentPairingPage();
	return page === undefined ? undefined : linkTpl(`${servedUnder()}${page}`, PHRASE.signIn.said, { concern: pageConcern("pairing-page"), linkClass: "" });
}

/** Returns the ways to get access, the quickest first. A person who is `signedIn` needs another permission and not another sign-in, and an instance without a sign-in page offers none.
 *  `controller` is the key to send to whoever gives access. */
export function accessWaysTpl(signedIn: boolean, controller: string | undefined): TemplateResult {
	const signIn = signedIn ? undefined : signInLink();
	return html`<ul>
		${signIn === undefined ? nothing : html`<li>${signIn}: ${saidTpl(PHRASE.signIn.means)} ${phraseTpl("signIn", MEANING_SAID)}</li>`}
		<li>${phraseTpl("askForAccess")}: ${saidTpl(PHRASE.askForAccess.means)}${controller === undefined ? nothing : html`<shu-page-key controller=${controller}></shu-page-key>`}${reloadTpl()}</li>
		<li>${phraseTpl("approveCall")}: ${saidTpl(PHRASE.approveCall.means)}</li>
	</ul>`;
}

const readsBySignInTpl = (signIn: TemplateResult | undefined): TemplateResult | typeof nothing => (signIn === undefined ? nothing : html`<p>${signIn} ${PAIR_READS_SAID}</p>`);

/** The causes a read of a record is refused for to a reader whose key was given no access to it. */
const UNREAD_WITHOUT_ACCESS: readonly string[] = [REFUSAL_CAUSE.unheld, REFUSAL_CAUSE.unproven];

/** Returns the pairing link beside the refused read of a record, where the page's key proves no delegation, so the record may be one its
 *  reader was given access to with another key. */
export const pairingForRefusalTpl = (refusal: TPageRefusal): TemplateResult | typeof nothing =>
	"refused" in refusal && UNREAD_WITHOUT_ACCESS.includes(refusal.refused.cause) && !pageProvesDelegation() ? readsBySignInTpl(signInLink()) : nothing;
