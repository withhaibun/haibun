/**
 * <shu-action-column>: an action a caller holds or a step requires, by what it allows: each step this page may call whose
 * required action it allows, read by core's `capabilityAllows`, the one reading every gate on a call uses. An action is
 * not a step: one action allows every step that requires it, a read at a level allows reads at narrower ones, and a
 * trailing `*` allows every action it begins. An action that doesn't allow a step this page may call states the steps
 * actuality declares that it allows. Either way the column states who holds the action here.
 */
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ActionSchema, type TAction } from "@haibun/core/lib/domains/actions.js";
import { hbnTerm } from "@haibun/core/lib/domains/vocabularies.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import type { TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { availableStepsRead, declaredStepsAllowedBy, stepsAllowedBy } from "../controllers/registry-controller.js";
import { holderOf, type THolder } from "../controllers/authority-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { actionRef, recordRef, stepRef } from "./shu-ref.js";
import { loadTpl } from "./load-renders.js";
import { delegatorTpl, pageKeyControl } from "./shu-refusal.js";
const StateSchema = z.object({ action: ActionSchema.or(z.literal("")) });

/** What an action allows: the steps this page may call that it allows, or, where it doesn't allow one, the steps actuality declares
 *  that it allows. Either way, who holds it here. */
type TAllows = ({ allowed: TStepDefinition[] } | { requiring: TStepDefinition[] }) & { holder: THolder };

/** Who holds an action here: this page's key, with the delegation of the action to it where the page may read it, or, where the
 *  key doesn't hold it, the key that can delegate it, as the page's delegations state it, and the control that opens the page's key
 *  to hand to that key's holder. */
export function holderTpl(action: TAction, { holds, delegation, delegator }: THolder): TemplateResult {
	if (!holds)
		return html`<p data-concern=${SHU_CONCERNS["action-column-holds"]} data-copy=${action}>
			This page's key doesn't hold ${actionRef(action)}. Request it ${delegator === undefined ? html`from a key that delegates it` : delegatorTpl(delegator)}. ${pageKeyControl()}
		</p>`;
	if (delegation === undefined) return html`<p data-concern=${SHU_CONCERNS["action-column-holds"]}>This page's key holds ${actionRef(action)}.</p>`;
	return html`<p data-concern=${SHU_CONCERNS["action-column-holds"]}>This page's key holds ${actionRef(action)}, delegated by ${recordRef(delegation, "its delegation")}.</p>`;
}

export class ShuActionColumn extends ShuElement<typeof StateSchema> {
	/** The action, and the steps it allows. */
	summarizeForContext(): TLinkedData | null {
		const shown = this.#load.page;
		if (shown === undefined) return null;
		const { action } = this.state;
		const allows = "allowed" in shown ? shown.allowed.map((step) => step.method) : [];
		return { "@id": `action:${action}`, "@type": hbnTerm("Action"), name: action, allows };
	}

	static styles = [
		shuBaseStyles,
		css`
			:host {
				display: block;
				overflow: auto;
				font-size: var(--shu-font-md);
			}
			.action-column {
				padding: var(--shu-space-4);
			}
			h4 {
				margin: 0 0 var(--shu-space-3);
				font-size: var(--shu-font-lg);
			}
			ul {
				margin: 0;
				padding-left: var(--shu-space-5);
			}
		`,
	];

	constructor() {
		super(StateSchema, { action: "" });
	}

	/** The steps this page may call that the action allows, or, where it doesn't allow one, the steps actuality declares that it
	 *  allows, read where they're needed; and who holds it. */
	readonly #load = new LoadController<TAllows>(this, async (): Promise<TCallOutcome<TAllows>> => {
		const { action } = this.state;
		if (!action) throw new Error("<shu-action-column> has no action to read the steps of. Open it with open(action) first.");
		const available = await availableStepsRead();
		if (!available.ok) return available;
		const holder = await holderOf(action);
		const allowed = stepsAllowedBy(action);
		return { ok: true, value: allowed.length > 0 ? { allowed, holder } : { requiring: declaredStepsAllowedBy(action), holder } };
	});

	/** Called by the pane afterAttach hook with the action. */
	async open(action: TAction): Promise<void> {
		this.setState({ action });
		await this.#load.run();
	}

	render(): TemplateResult {
		return loadTpl(this.#load, html`Reading what ${this.state.action} allows`, (shown) => this.renderAllows(shown));
	}

	/** What the action allows, and who holds it here. */
	private renderAllows(shown: TAllows): TemplateResult {
		const { action } = this.state;
		if (!action) throw new Error("<shu-action-column> has no action to show. Open it with open(action) first.");
		return html`<div class="action-column">
			<h4><code>${action}</code></h4>
			${
				"allowed" in shown
					? html`<p>Allows these steps this page may call:</p>
							${stepList(shown.allowed, pageConcern("action-column-step"))}`
					: html`<p>Doesn't allow a step this page may call. Steps actuality declares that it allows: ${shown.requiring.length}</p>
							${stepList(shown.requiring, pageConcern("action-column-requirer"))}`
			}
			${holderTpl(action, shown.holder)}
		</div>`;
	}
}

/** Steps, each linked by its method, with its line. */
const stepList = (steps: { method: TStepMethod; pattern: string }[], concern: TPageConcern): TemplateResult =>
	html`<ul>
		${steps.map((step) => html`<li>${stepRef(step.method, step.method, concern)}: ${step.pattern}</li>`)}
	</ul>`;

defineElement(SHU_TAG.ACTION_COLUMN, ShuActionColumn);
