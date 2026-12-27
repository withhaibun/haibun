/** What a pane states of its access in its details: each action its steps require, those the page lacks first, and in words how many it lacks. An action
 *  opens its own column, which holds what a person does about it, so an entry repeats no control. */
import { html, nothing, type TemplateResult } from "lit";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { isOffline } from "../controllers/hydration-controller.js";
import type { PaneAccess, TPaneAction } from "../controllers/pane-access-controller.js";
import { actionRef, recordRef, stepRef } from "./shu-ref.js";
import { pageKeyControl } from "./shu-refusal.js";

/** What a pane states where none of its steps requires an action. */
export const NO_STEP_SAID = "This pane offers no step. An action that a call here is refused for shows here.";
/** What a pane of a page that carries a record of actuality states of its actions. */
export const CARRIED_SAID = "This page carries a record of actuality and calls no step, so it needs none of these.";

/** The title of a pane's lock: how many of its actions the page lacks. */
export const paneLacksSaid = (lacks: number): string =>
	lacks === 1 ? "1 of this pane's actions isn't allowed to this page" : `${lacks} of this pane's actions aren't allowed to this page`;

/** Who holds an action here, in words, with the delegation it is held by as a link where the page may read its record. */
const heldSaid = ({ holder: { holds, delegation } }: TPaneAction): TemplateResult =>
	!holds ? html`not allowed to this page` : delegation === undefined ? html`allowed to this page` : html`allowed to this page by ${recordRef(delegation, "its delegation")}`;

const actionTpl = (required: TPaneAction, carried: boolean): TemplateResult => {
	const { action, methods, refused, holder } = required;
	const { concern, key } = pageConcern("pane-access-action", action);
	return html`<li data-concern=${concern} data-concern-key=${key}>
		${carried || holder.holds ? nothing : `${SYMBOLS.locked.glyph} `}${actionRef(action)}${carried ? nothing : html`: ${heldSaid(required)}`}${refused ? ", and refused here" : nothing}${
			methods.length === 0
				? nothing
				: html`. Required by ${methods.map((method, i) => html`${i === 0 ? "" : ", "}${stepRef(StepMethodSchema.parse(method), undefined, pageConcern("pane-access-step"))}`)}`
		}
	</li>`;
};

/** The row of a pane's details that states its access, which its header's lock moves the focus to. */
export function paneAccessTpl(access: PaneAccess): TemplateResult {
	const actions = access.actions();
	const carried = actions.length > 0 && isOffline();
	return html`<dt>Access</dt><dd tabindex="-1" data-concern=${SHU_CONCERNS["pane-access"]}>
		${carried ? html`<p>${CARRIED_SAID}</p>` : nothing}
		${actions.length === 0 ? NO_STEP_SAID : html`<ul>${actions.map((action) => actionTpl(action, carried))}</ul>`}
		${access.lacks() > 0 ? pageKeyControl() : nothing}
	</dd>`;
}
