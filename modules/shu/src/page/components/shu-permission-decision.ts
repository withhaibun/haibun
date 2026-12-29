/**
 * <shu-permission-decision>: a reader's decision on a permission, as one disclosure headed by what was decided and when. Its body
 * states the step request that led to it, what it applies to, and each signed delegation that carries it, linked to its `Capability`
 * record with the agents that acted under it. The heading's action link opens what the action permits. It renders into its host's
 * DOM, so the host's styles apply.
 */
import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import * as z from "zod";
import { CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { PERMISSION_CHANGE, type TDecisionEvidence } from "../../domains/schemas.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { instantSaid } from "../controllers/clock-controller.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { actionRef, recordRef, stepRef } from "./shu-ref.js";
import { joined } from "./joined.js";
import { disclosure } from "./styles.js";

type TStatedDelegation = TDecisionEvidence["delegations"][number];

const instant = (at: string): TemplateResult => html`<time datetime=${at}>${instantSaid(at)}</time>`;
const VERB = { [PERMISSION_CHANGE.allow]: "Allowed", [PERMISSION_CHANGE.withdraw]: "Withdrew", [PERMISSION_CHANGE.deny]: "Denied" } as const;
/** Why one decision can be carried by several delegations, as `heldTurnServes` decides. */
const SIGNED_AGAIN = "A new delegation is signed after the page reloads, when what it allows changes, and once half of the last one's time has passed.";

export class ShuPermissionDecision extends ShuElement<z.ZodObject> {
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	@property({ attribute: false }) accessor evidence: TDecisionEvidence | undefined;

	#open = false;

	constructor() {
		super(z.object({}), {});
	}

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	render(): TemplateResult {
		const evidence = this.evidence;
		if (evidence === undefined) return html``;
		const { change, actions, request, decidedAtTime } = evidence;
		const header = html`${VERB[change]} ${joined(actions.map((action) => actionRef(action)))} ${instant(decidedAtTime)}`;
		const body = html`${request === undefined ? nothing : html`<p>The turn requested ${stepRef(request.step)}, because ${request.reason}.</p>`}
			${this.statedTemplate(evidence)}`;
		return disclosure(header, body, this.#open, {
			onToggle: (open) => {
				this.#open = open;
				this.requestUpdate();
			},
		});
	}

	/** What the decision changes, and the signed delegations that carry it. */
	private statedTemplate({ change, delegations }: TDecisionEvidence): TemplateResult {
		if (change === PERMISSION_CHANGE.deny) return html`<p>Nothing was signed.</p>`;
		const scope =
			change === PERMISSION_CHANGE.allow
				? html`<p>Applies to every question this browser sends, to any model, until you withdraw it under Authority in the question settings.</p>`
				: html`<p>Later questions are no longer delegated it. A delegation signed before still carries it until it expires.</p>`;
		const [only, ...more] = delegations;
		if (only === undefined)
			return html`${scope}<p>${change === PERMISSION_CHANGE.allow ? "No question has been sent since, so nothing is signed with it yet." : "No unexpired delegation carries it."}</p>`;
		if (more.length === 0) return html`${scope}<p>Carried by ${this.delegationTemplate(only, "a signed delegation")}.</p>`;
		return html`${scope}<p>${SIGNED_AGAIN}</p>
			<ul>
				${delegations.map((delegation) => html`<li>${this.delegationTemplate(delegation, `delegation signed ${instantSaid(delegation.signedAtTime)}`)}</li>`)}
			</ul>`;
	}

	private delegationTemplate({ capability, expires, agents }: TStatedDelegation, text: string): TemplateResult {
		const used = agents.length === 0 ? nothing : html`, used by ${joined(agents.map((agent) => recordRef(agent)))}`;
		return html`<span data-concern=${SHU_CONCERNS["turn-delegation"]}>${recordRef({ persistedAs: CAPABILITY_LABEL, id: capability }, text)}, expires ${instant(expires)}${used}</span>`;
	}
}

defineElement(SHU_TAG.PERMISSION_DECISION, ShuPermissionDecision);
