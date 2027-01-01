/**
 * <shu-permission>: what an action allows, the one display of it: each step this page may call whose required action it allows,
 * read by core's `capabilityAllows`, the one reading every gate on a call uses. An action is not a step: one action allows every
 * step that requires it, a read at a level allows reads at narrower ones, and a trailing `*` allows every action it begins. An
 * action that doesn't allow a step this page may call states the steps actuality declares that it allows. With `holder`, it also
 * states who holds the action here. It renders into its host's DOM, so the host's styles apply.
 */
import { pageConcern, type TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, nothing, type TemplateResult } from "lit";
import * as z from "zod";
import { ActionSchema, EVERY_ACTION, type TAction } from "@haibun/core/lib/domains/actions.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import type { TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { availableStepsRead, declaredStepsAllowedBy, stepsAllowedBy } from "../controllers/registry-controller.js";
import { AuthorityController, holderOf, type THolder } from "../controllers/authority-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { actionRef, stepRef } from "./shu-ref.js";
import { loadTpl } from "./load-renders.js";
import { holderTpl } from "./held.js";

const StateSchema = z.object({ action: ActionSchema.or(z.literal("")), holder: z.boolean() });

/** What an action allows: the steps this page may call that it allows, or, where it doesn't allow one, the steps actuality declares
 *  that it allows. Either way, who holds it here. */
type TAllows = ({ allowed: TStepDefinition[] } | { requiring: TStepDefinition[] }) & { held: THolder };

export class ShuPermission extends ShuElement<typeof StateSchema> {
	static attributeFields = { action: "action", holder: "holder" };

	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** The methods of the steps this page may call that the action allows, empty before they are read. */
	get allows(): TStepMethod[] {
		const shown = this.#load.page;
		return shown !== undefined && "allowed" in shown ? shown.allowed.map((step) => step.method) : [];
	}

	readonly #load = new LoadController<TAllows>(this, async (): Promise<TCallOutcome<TAllows>> => {
		const { action } = this.state;
		if (!action) throw new Error("<shu-permission> has no action to read the steps of. State its action attribute.");
		const available = await availableStepsRead();
		if (!available.ok) return available;
		const held = await holderOf(action);
		const allowed = stepsAllowedBy(action);
		return { ok: true, value: allowed.length > 0 ? { allowed, held } : { requiring: declaredStepsAllowedBy(action), held } };
	});

	/** Reads who holds the action again as what the page holds changes, once it has been read. */
	readonly #authority = new AuthorityController(this, () => {
		if (this.#load.page !== undefined) void this.#load.refresh();
	});

	#read: { action: TAction; done: Promise<unknown> } | undefined;

	constructor() {
		super(StateSchema, { action: "", holder: false });
	}

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	/** Reads what the stated action allows, once for each action it states. */
	read(): Promise<unknown> {
		const { action } = this.state;
		if (!action) return Promise.resolve();
		if (this.#read?.action !== action) this.#read = { action, done: this.#load.run() };
		return this.#read.done;
	}

	protected override updated(): void {
		void this.read();
	}

	render(): TemplateResult {
		const { action } = this.state;
		if (!action) return html``;
		return loadTpl(this.#load, html`Reading what ${action} allows`, (shown) => this.renderAllows(action, shown));
	}

	private renderAllows(action: TAction, shown: TAllows): TemplateResult {
		return html`${broadness(action)}${
			"allowed" in shown
				? html`<p>${actionRef(action)} allows these steps this page may call:</p>
						${stepList(shown.allowed, pageConcern("action-column-step"))}`
				: html`<p>${actionRef(action)} doesn't allow a step this page may call, and actuality declares that it allows this many others: ${shown.requiring.length}</p>
						${stepList(shown.requiring, pageConcern("action-column-requirer"))}`
		}${this.state.holder ? holderTpl(action, shown.held) : nothing}`;
	}
}

/** What a wildcard action allows beyond the steps listed, which include only those actuality declares now. */
function broadness(action: TAction): TemplateResult | typeof nothing {
	if (action === EVERY_ACTION) return html`<p>Allows every action, including those of steps added later.</p>`;
	return action.endsWith("*") ? html`<p>Allows every action that begins ${action.slice(0, -1)}, including those of steps added later.</p>` : nothing;
}

/** Steps, each linked by its method, with its line. */
const stepList = (steps: { method: TStepMethod; pattern: string }[], concern: TPageConcern): TemplateResult =>
	html`<ul>
		${steps.map((step) => html`<li>${stepRef(step.method, step.method, concern)}: ${step.pattern}</li>`)}
	</ul>`;

defineElement(SHU_TAG.PERMISSION, ShuPermission);
