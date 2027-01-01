/**
 * <shu-permission-change>: the one inline control that allows an agent a step. It states the grant that allows the step already, or offers one native choice of what a grant of it is for, with the press that allows it and,
 * where the agent asked for the step, the one that denies it. A step whose actions this page may not delegate states so in one sentence. A change is raised as a SHU_EVENT.PERMISSION_CHANGE, which the host applies. A grant
 * is withdrawn in its own record's column, which this control links. It renders into its host's DOM, so the host's styles apply.
 */
import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import * as z from "zod";
import { CAPABILITY_LABEL, EVERY_ACTION, type TAction } from "@haibun/core/lib/domains/actions.js";
import type { TStatedGrant } from "@haibun/core/lib/domains/stated-grant.js";
import { SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { PERMISSION_CHANGE } from "../../domains/schemas.js";
import { allowStepLabel, DENIED_SAID, GRANT_SCOPE_LABEL, SHU_EVENT, SHU_TAG, undelegableSaid } from "../../domains/elements.js";
import { GRANT_SCOPES, type TGrantScopeName } from "../../domains/grant-scope.js";
import { defineElement } from "../controllers/element-controller.js";
import { principalAddress } from "@haibun/core/lib/domains/resources.js";
import { pageKey, pageMay } from "../controllers/authority-controller.js";
import { openAuthority } from "../controllers/remedy-controller.js";
import { optionTpl } from "./option.js";
import { MEANING_SAID, phraseTpl } from "./phrase.js";
import { recordRef } from "./shu-ref.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { disclosure } from "./styles.js";

export type TPermissionChange = { change: typeof PERMISSION_CHANGE.allow; scope: TGrantScopeName } | { change: typeof PERMISSION_CHANGE.deny };

export class ShuPermissionChange extends ShuElement<z.ZodObject> {
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** The step a grant allows, and each action a call of it requires. */
	@property({ attribute: false }) accessor step = "";
	@property({ attribute: false }) accessor actions: readonly TAction[] = [];
	/** The scopes a reader may allow the step for, none where the page may not delegate its actions. */
	@property({ attribute: false }) accessor scopes: readonly TGrantScopeName[] = [];
	/** The grant that allows the step already. */
	@property({ attribute: false }) accessor grant: TStatedGrant | undefined;
	/** The test target of the disclosure, which a host that lists a turn's requests states. */
	@property({ attribute: false }) accessor concern: TPageConcern | undefined;
	/** The disclosure's summary. */
	@property({ attribute: false }) accessor label = "";
	/** A control the disclosure states before the change, such as running a refused call. */
	@property({ attribute: false }) accessor lead: TemplateResult | typeof nothing = nothing;
	/** Whether the agent asked for the step, which a reader may deny, and whether they did. */
	@property({ attribute: false }) accessor deniable = false;
	@property({ attribute: false }) accessor denied = false;

	#open = false;

	constructor() {
		super(z.object({}), {});
	}

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	private raise(change: TPermissionChange): void {
		this.dispatchEvent(new CustomEvent<TPermissionChange>(SHU_EVENT.PERMISSION_CHANGE, { detail: change, bubbles: true, composed: true }));
	}

	render(): TemplateResult {
		const every = this.actions.includes(EVERY_ACTION as TAction) ? html`This requests every action.` : nothing;
		if (this.denied) return html`${every} ${DENIED_SAID}`;
		const change = this.grant === undefined ? this.changeTemplate() : nothing;
		if (change === nothing && this.lead === nothing) return html`${every}`;
		return html`${every}
			${disclosure(this.label, html`${this.lead}${change}`, this.#open, {
				concern: this.concern,
				onToggle: (open) => {
					this.#open = open;
					this.requestUpdate();
				},
			})}`;
	}

	private changeTemplate(): TemplateResult {
		const deny = this.deniable
			? html`<button type="button" data-concern=${SHU_CONCERNS["turn-deny"]} @click=${() => this.raise({ change: PERMISSION_CHANGE.deny })}>Deny</button>`
			: nothing;
		if (this.scopes.length === 0) {
			// The page may hold each action, and no one delegation of them all.
			const lacked = this.actions.filter((action) => !pageMay(action));
			return html`<p>${undelegableSaid(lacked.length === 0 ? this.actions : lacked)}</p>${deny}`;
		}
		return html`<label>${GRANT_SCOPE_LABEL} <select data-concern=${SHU_CONCERNS["turn-allow-scope"]}>${this.scopes.map((name) => optionTpl(name, this.scopes[0], GRANT_SCOPES[name].said))}</select></label>
			<button type="button" data-concern=${SHU_CONCERNS["turn-allow"]} value=${this.step} @click=${this.onAllow}>${allowStepLabel(this.step)}</button>
			${deny}
			<p>Signed by ${signerTpl()}. ${phraseTpl("allowingAgent", MEANING_SAID)}</p>`;
	}

	/** Raises the allow for the scope the reader chose. */
	private onAllow = (): void => {
		const chosen = this.querySelector("select")?.value;
		const scope = this.scopes.find((name) => name === chosen);
		if (scope === undefined) throw new Error(`${String(chosen)} isn't a scope this page offers for ${this.step}`);
		this.raise({ change: PERMISSION_CHANGE.allow, scope });
	};
}

/** The key that signs, as the record of its principal, by its name, with the control that opens what it holds. */
export function signerTpl(): TemplateResult {
	const key = pageKey();
	const named = key === undefined ? html`this page's key` : recordRef(principalAddress(key));
	return html`${named} (<button type="button" @click=${openAuthority}>what it holds</button>)`;
}

/** The grant `grant`, as the record that states its terms and withdraws it. */
export const grantRef = ({ id }: Pick<TStatedGrant, "id">, said: string): TemplateResult => recordRef({ persistedAs: CAPABILITY_LABEL, id }, said);

defineElement(SHU_TAG.PERMISSION_CHANGE, ShuPermissionChange);
