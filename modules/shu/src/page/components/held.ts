/** The words in which the page states who holds an action, in one place, so a pane's details, an action's column and a step's column say the same: an action is
 *  held by this page's key, by its delegation where a delegation gives it, or not held by the key. */
import { html, type TemplateResult } from "lit";
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { REQUEST_FROM_SAID } from "../../domains/elements.js";
import type { THolder } from "../controllers/authority-controller.js";
import { authorityLinkTpl } from "./authority-link.js";
import { actionRef, recordRef } from "./shu-ref.js";
import { delegatorTpl, pageKeyControl } from "./shu-refusal.js";

/** Who holds an action, beside the action: "held by its delegation", whose record it links, or "not held by this page's key". */
export const heldTpl = ({ holds, delegation }: THolder): TemplateResult =>
	!holds ? html`not held by this page's key` : delegation === undefined ? html`held by this page's key` : html`held by ${recordRef(delegation, "its delegation")}`;

/** The title of a pane's lock: how many of its actions the page's key doesn't hold. */
export const paneLacksSaid = (lacks: number): string => `This page's key doesn't hold ${lacks} of this pane's actions`;

/** Who holds an action here: this page's key, with the delegation of the action to it where the page may read it, or, where the
 *  key doesn't hold it, the key that can delegate it, as the page's delegations state it, and the control that opens the page's key
 *  to hand to that key's holder. */
export function holderTpl(action: TAction, { holds, delegation, delegator }: THolder): TemplateResult {
	if (!holds)
		return html`<p data-concern=${SHU_CONCERNS["action-column-holds"]} data-copy=${action}>
			This page's key doesn't hold ${actionRef(action)}, ${REQUEST_FROM_SAID} ${delegator === undefined ? html`from a key that delegates it.` : delegatorTpl(delegator)} ${pageKeyControl()}
		</p>`;
	if (delegation === undefined) return html`<p data-concern=${SHU_CONCERNS["action-column-holds"]}>This page's key holds ${actionRef(action)}.</p>`;
	return html`<p data-concern=${SHU_CONCERNS["action-column-holds"]}>This page's key holds ${actionRef(action)}, delegated by ${recordRef(delegation, "its delegation")}. ${authorityLinkTpl("delegation", delegation)}</p>`;
}
