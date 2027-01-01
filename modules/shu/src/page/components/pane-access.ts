/** What a pane states of its access in its details: each action its steps require, those the page lacks first, and why it couldn't be read again. An action
 *  opens its own column, which holds what a person does about it, so an entry repeats no control. */
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { isOffline } from "../controllers/hydration-controller.js";
import type { PaneAccess, TPaneAction } from "../controllers/pane-access-controller.js";
import { heldTpl } from "./held.js";
import { refusalTpl } from "./load-renders.js";
import { phraseTpl } from "./phrase.js";
import { actionRef, stepRef } from "./shu-ref.js";
import { pageKeyControl } from "./shu-refusal.js";

/** What a pane states where none of its steps requires an action. */
export const NO_STEP_SAID = "This pane offers no step.";
/** What a pane of a page that carries a record of actuality states of its actions. */
export const CARRIED_SAID = "This page carries a record of actuality and calls no step, so it needs none of these.";

/** What an entry states after its action: that a call here was refused for it, and who holds it, where the page read that. */
const accessTpl = ({ refused, holder }: TPaneAction): TemplateResult | typeof nothing => {
	if (holder === undefined) return refused ? html`: refused here` : nothing;
	if (!refused) return html`: ${heldTpl(holder)}`;
	return html`: refused here${holder.holds ? ", though the page reads that its key holds it" : html`, and ${heldTpl(holder)}`}`;
};

const actionTpl = (required: TPaneAction): TemplateResult => {
	const { action, methods, lacked } = required;
	const { concern, key } = pageConcern("pane-access-action", action);
	return html`<li data-concern=${concern} data-concern-key=${key}>
		${lacked ? `${SYMBOLS.locked.glyph} ` : nothing}${actionRef(action)}${accessTpl(required)}${
			methods.length === 0
				? nothing
				: html`. Required by ${methods.map((method, i) => html`${i === 0 ? "" : ", "}${stepRef(StepMethodSchema.parse(method), undefined, pageConcern("pane-access-step"))}`)}`
		}
	</li>`;
};

/** The row of a pane's details that states its access, which its header's lock moves the focus to. Each entry is keyed by its action, since a press can take
 *  what a view offers away before its click, and the link pressed then still opens its own action. */
export function paneAccessTpl(access: PaneAccess): TemplateResult {
	const actions = access.actions();
	const carried = actions.length > 0 && isOffline();
	return html`<dt>${phraseTpl("paneAccess", "Access")}</dt><dd tabindex="-1" data-concern=${SHU_CONCERNS["pane-access"]}>
		${carried ? html`<p>${CARRIED_SAID}</p>` : nothing}
		${actions.length === 0 ? NO_STEP_SAID : html`<ul>${repeat(actions, ({ action }) => action, actionTpl)}</ul>`}
		${access.lacks() > 0 ? pageKeyControl() : nothing}
		${access.unread === undefined ? nothing : refusalTpl(access.unread)}
	</dd>`;
}
