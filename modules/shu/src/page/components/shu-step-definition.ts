/**
 * <shu-step-definition>: one step as actuality declares it. Its line, what it does, the stepper that declares it, the
 * domain of each argument and of what it returns, the actions a caller holds to call it, and the host on which it runs. Each
 * domain links to its view, so a reader follows a step to the domains it joins and from a domain to the steps that
 * take and make it. A step the page may call can be chosen in the actions bar from here; for a step the page can't call,
 * this view states the action the page lacks and who holds it, each linked.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { contractProducts } from "@haibun/core/lib/contract.js";
import type { TDomainKey } from "@haibun/core/lib/domains.js";
import { StepMethodSchema, type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { declaredStepRead, stepperDescribed } from "../controllers/registry-controller.js";
import { AuthorityController, holderOf, pageLacks, type THolder } from "../controllers/authority-controller.js";
import { actionsRequired, isRead, leavesRecord, requirementsOf, type TAction } from "@haibun/core/lib/domains/actions.js";
import { LoadController } from "../controllers/load-controller.js";
import { chooseStep } from "../controllers/step-choice.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { actionRef, domainRef, originLink, sourceRef } from "./shu-ref.js";
import { loadTpl } from "./load-renders.js";
import { holderTpl } from "./held.js";
import { PROV_PLAN } from "@haibun/core/lib/domains/vocabularies.js";
import { describedTpl } from "./shu-markdown.js";

const StateSchema = z.object({ method: StepMethodSchema.or(z.literal("")) });

/** What the pane shows of its step: the step as actuality declares it, what its stepper does, and, for a step this page can't call, the action the page
 *  lacks to call it and who holds that action here. */
type TShown = { step: TStepDefinition; stepper: string; lacks?: { action: TAction; holder: THolder } };

export class ShuStepDefinition extends ShuElement<typeof StateSchema> {
	/** The step as a prov:Plan: what a caller runs to reach its product. */
	summarizeForContext(): TLinkedData | null {
		const shown = this.#load.page;
		if (shown === undefined) return null;
		const { step } = shown;
		return {
			"@id": `step:${step.method}`,
			"@type": PROV_PLAN,
			name: step.pattern,
			...(step.description ? { description: step.description } : {}),
			paramDomains: step.paramDomains,
			...(step.contract ? { contract: step.contract } : {}),
			...requirementsOf(step),
		};
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; overflow: auto; font-size: var(--shu-font-md); }
			.step-definition { padding: var(--shu-space-4); }
			h4 { margin: 0 0 var(--shu-space-3); font-size: var(--shu-font-lg); }
			dl { margin: var(--shu-space-4) 0; }
			dd { grid-column: 2; }
		`,
	];

	constructor() {
		super(StateSchema, { method: "" });
	}

	/** The step under this pane's method as actuality declares it, read where it's needed, with the action the page lacks to call
	 *  it where the page can't. A method actuality doesn't declare is refused, named. */
	readonly #load = new LoadController<TShown>(this, async (): Promise<TCallOutcome<TShown>> => {
		const { method } = this.state;
		if (!method) throw new Error("<shu-step-definition> has no step method to show. Open it with open(method) first.");
		const declared = await declaredStepRead(method);
		if (!declared.ok) return declared;
		const step = declared.value;
		const stepper = await stepperDescribed(method);
		const action = pageLacks(step);
		if (action === undefined) return { ok: true, value: { step, stepper } };
		return { ok: true, value: { step, stepper, lacks: { action, holder: await holderOf(action) } } };
	});

	/** Reads who holds the step's action again as what the page holds changes, once the view has read it. */
	readonly #authority = new AuthorityController(this, () => {
		if (this.#load.page !== undefined) void this.#load.refresh();
	});

	/** Called by the pane afterAttach hook with the step's method. */
	async open(method: TStepMethod): Promise<void> {
		this.setState({ method });
		await this.#load.run();
	}

	private onChoose = (): void => {
		chooseStep(this, { method: this.state.method });
	};

	render(): TemplateResult {
		return loadTpl(this.#load, html`Reading ${this.state.method}`, ({ step, stepper, lacks }) =>
			this.renderDefinition(step, stepper, {
				rows: this.rowsOf(step),
				after:
					lacks === undefined
						? html`<button type="button" class="primary" data-concern=${SHU_CONCERNS["step-definition-choose"]} @click=${this.onChoose}>Choose this step</button>`
						: html`<p data-concern=${SHU_CONCERNS["step-definition-lacks"]}>This page can't call it: it doesn't hold ${actionRef(lacks.action)}.</p>${holderTpl(lacks.action, lacks.holder)}`,
			}),
		);
	}

	/** The domain of each argument and of what a step returns, whether it reads or acts, and where it runs. */
	private rowsOf(step: TStepDefinition): TemplateResult {
		const products = contractProducts<TDomainKey>(step);
		return html`${Object.entries(step.paramDomains).map(
			([name, domain]) =>
				html`<dt>${name}</dt><dd data-concern=${SHU_CONCERNS["step-definition-param"]}>${domainRef(domain)}${step.recordIds?.[name] ? html` of the type <code>{${step.recordIds[name]}}</code> names` : ""}</dd>`,
		)}
			${products.domain ? html`<dt>Returns</dt><dd data-concern=${SHU_CONCERNS["step-definition-products"]}>${domainRef(products.domain)}</dd>` : ""}
			${products.of ? html`<dt>Returns</dt><dd data-concern=${SHU_CONCERNS["step-definition-products"]}>what its <code>{${products.of}}</code> returns</dd>` : ""}
			<dt>Does</dt><dd>${isRead(step) ? "reads" : "acts"}, and actuality ${leavesRecord(step) ? "records each call" : "doesn't record a call"}</dd>
			${step.remoteOrigin ? html`<dt>Runs at</dt><dd>${originLink(step.remoteOrigin)}</dd>` : ""}`;
	}

	/** A step's line, what it does, its stepper, method and the actions it requires, its rows, and what follows. */
	private renderDefinition(step: TStepDefinition, stepper: string, { rows, after }: { rows: TemplateResult; after: TemplateResult }): TemplateResult {
		return html`<div class="step-definition">
			<h4><code data-concern=${SHU_CONCERNS["step-definition-pattern"]}>${step.pattern}</code></h4>
			${step.description ? html`<p>${describedTpl(step)}</p>` : ""}
			<dl>
				<dt>Stepper</dt><dd>${step.stepperName}: ${stepper}</dd>
				<dt>Method</dt><dd><code>${step.method}</code></dd>
				${step._links.source ? html`<dt>Source</dt><dd>${sourceRef(step._links.source, pageConcern("step-definition-source"))}</dd>` : ""}
				<dt>Requires</dt><dd data-concern=${SHU_CONCERNS["step-definition-requires"]}>${actionsRequired(step).map((action) => html`<div>${actionRef(action)}</div>`)}</dd>
				${rows}
			</dl>
			${after}
		</div>`;
	}
}

defineElement(SHU_TAG.STEP_DEFINITION, ShuStepDefinition);
