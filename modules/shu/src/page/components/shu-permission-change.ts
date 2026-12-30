/**
 * <shu-permission-change>: the one inline control that changes what later turns are allowed. Each action states whether it is
 * allowed, or offers to allow it where this page may delegate it; the actions this page may not delegate are stated in one sentence;
 * and each action has a closed disclosure of what allowing it permits, through <shu-permission>, of which one is open at a time. A change is raised as a SHU_EVENT.PERMISSION_CHANGE, which the host applies. It renders into its host's
 * DOM, so the host's styles apply.
 */
import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import * as z from "zod";
import { EVERY_ACTION, type TAction } from "@haibun/core/lib/domains/actions.js";
import { SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { PERMISSION_CHANGE } from "../../domains/schemas.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { principalAddress } from "@haibun/core/lib/domains/resources.js";
import { pageKey, pageMay } from "../controllers/authority-controller.js";
import { stepCountAllowedBy } from "../controllers/registry-controller.js";
import { openAuthority } from "../controllers/remedy-controller.js";
import { recordRef } from "./shu-ref.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { disclosure } from "./styles.js";
import "./shu-permission.js";

export type TPermissionChange = { change: "allow" | "withdraw"; action: TAction } | { change: "deny" };

export class ShuPermissionChange extends ShuElement<z.ZodObject> {
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** The actions the change is about. */
	@property({ attribute: false }) accessor actions: readonly TAction[] = [];
	/** What the page allows its later turns. */
	@property({ attribute: false }) accessor allowance: readonly TAction[] = [];
	/** What the turn was already delegated. */
	@property({ attribute: false }) accessor delegated: readonly TAction[] = [];
	/** The test target of the disclosure, which a host that lists a turn's requests states. */
	@property({ attribute: false }) accessor concern: TPageConcern | undefined;
	/** The disclosure's summary. */
	@property({ attribute: false }) accessor label = "";
	/** A control the disclosure states before the change, such as running a refused call. */
	@property({ attribute: false }) accessor lead: TemplateResult | typeof nothing = nothing;
	/** Whether the turn has ended, before which its authority doesn't change. */
	@property({ attribute: false }) accessor ended = true;
	@property({ attribute: false }) accessor deniable = false;
	@property({ attribute: false }) accessor denied = false;
	/** Whether the host already states that the actions are allowed, as a list of what is allowed does. */
	@property({ attribute: false }) accessor listed = false;

	#open = false;
	/** The action whose disclosure of what it allows is open. */
	#shown: TAction | undefined;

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
		if (this.denied) return html`${every} Denied.`;
		const held = [...this.allowance, ...this.delegated];
		const all = this.actions.every((action) => held.includes(action));
		return html`${every} ${all && !this.listed ? html`Allowed for later turns.` : nothing}
			${disclosure(this.label, this.changeTemplate(held, all), this.#open, {
				concern: this.concern,
				onToggle: (open) => {
					this.#open = open;
					this.requestUpdate();
				},
			})}`;
	}

	private changeTemplate(held: readonly TAction[], all: boolean): TemplateResult {
		return html`${this.lead}
			${this.actions.map((action) => this.actionTemplate(action, held))}
			${this.undelegableTemplate(held)}
			${this.deniable && this.ended && !all ? html`<button type="button" data-concern=${SHU_CONCERNS["turn-deny"]} @click=${() => this.raise({ change: PERMISSION_CHANGE.deny })}>Deny</button>` : nothing}
			${this.actions.map((action) => this.allowsTemplate(action))}
			<p>${this.lead === nothing ? "An allowance is" : "A run and an allowance are each"} signed by ${signerTpl()}. An allowance lasts for the turns this page sends, until withdrawn under Authority in the question settings.</p>`;
	}

	private actionTemplate(action: TAction, held: readonly TAction[]): TemplateResult | typeof nothing {
		if (held.includes(action)) {
			if (!this.allowance.includes(action)) return nothing;
			return html`<button type="button" value=${action} @click=${() => this.raise({ change: PERMISSION_CHANGE.withdraw, action })}>Withdraw ${action}</button>`;
		}
		if (!this.ended || !pageMay(action)) return nothing;
		return html`<button type="button" data-concern=${SHU_CONCERNS["turn-allow"]} value=${action} @click=${() => this.raise({ change: PERMISSION_CHANGE.allow, action })}>Allow ${action} for later turns</button>${breadthTpl(action)}`;
	}

	/** One sentence naming every requested action this page's key may not delegate. The host's line links each action. */
	private undelegableTemplate(held: readonly TAction[]): TemplateResult | typeof nothing {
		const undelegable = this.ended ? this.actions.filter((action) => !held.includes(action) && !pageMay(action)) : [];
		if (undelegable.length === 0) return nothing;
		return html`<p>This key cannot delegate ${undelegable.join(", ")}. Ask an authority to delegate ${undelegable.length === 1 ? "it" : "them"} to this key.</p>`;
	}

	/** What an action allows, behind a disclosure of its own that reads it when opened; opening one closes the others. */
	private allowsTemplate(action: TAction): TemplateResult {
		const open = this.#shown === action;
		return disclosure(html`What ${action} allows`, open ? html`<shu-permission action=${action}></shu-permission>` : html``, open, {
			onToggle: (opened) => {
				if (opened) this.#shown = action;
				else if (this.#shown === action) this.#shown = undefined;
				this.requestUpdate();
			},
		});
	}
}

/** The key that signs: this page's key as the record of its principal, named by the end of its did:key, with the control that opens what it holds. */
function signerTpl(): TemplateResult {
	const key = pageKey();
	const named = key === undefined ? html`this page's key` : recordRef(principalAddress(key), `this page's key …${key.slice(-6)}`);
	return html`${named} (<button type="button" @click=${openAuthority}>what it holds</button>)`;
}

/** How many steps an action allows where it allows more than one, so a reader sees that an allowance is wider than the step asked for. */
function breadthTpl(action: TAction): TemplateResult | typeof nothing {
	const count = stepCountAllowedBy(action);
	return count === undefined || count < 2 ? nothing : html`<p>An allowance is of an action, and this action allows ${count} steps, listed below.</p>`;
}

defineElement(SHU_TAG.PERMISSION_CHANGE, ShuPermissionChange);
