/**
 * <shu-permission-request>: the one place where a turn asks its reader for permission. It lists each step once, however often the agent asked for it or was refused it, with one choice of how long a permission of them lasts, one press
 * that allows what is listed and one that doesn't. Where the turn has ended, the press that allows also sends its question again. A step whose actions this page may not delegate states so on its own line. The calls the turn was refused,
 * and the key that signs, are behind one disclosure. A permission is withdrawn in its own record's column, which its line links. It renders into its host's DOM, so the host's styles apply.
 */
import { html, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { CAPABILITY_LABEL, EVERY_ACTION, type TAction } from "@haibun/core/lib/domains/actions.js";
import type { TStatedGrant } from "@haibun/core/lib/domains/stated-grant.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { principalAddress } from "@haibun/core/lib/domains/resources.js";
import { joined } from "../../components/joined.js";
import type { TStepAllowed } from "@haibun/core/lib/step-stream-context.js";
import { pageConcern, SHU_CONCERNS } from "../../../domains/concern-targets.js";
import {
	allowLabel,
	allowedBySaid,
	ASK_AGAIN_LABEL,
	ASK_AGAIN_TITLE,
	DENIED_SAID,
	DENY_LABEL,
	GRANT_SCOPE_LABEL,
	includeStepLabel,
	SHU_TAG,
	SIGNING_SAID,
	undelegableSaid,
} from "../../../domains/elements.js";
import { GRANT_SCOPES, type TGrantScopeName } from "../../../domains/grant-scope.js";
import { labelledAs } from "../../components/accessible-attributes.js";
import { waitingInLineTpl } from "../../components/empty-state.js";
import { refusalTpl } from "../../components/load-renders.js";
import { optionTpl } from "../../components/option.js";
import { MEANING_SAID, phraseTpl } from "../../components/phrase.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { actionRef, recordRef, stepRef } from "../../components/shu-ref.js";
import { disclosure } from "../../components/styles.js";
import { pageKey, pageMay } from "../../controllers/authority-controller.js";
import { defineElement } from "../../controllers/element-controller.js";
import { openAuthority } from "../../controllers/remedy-controller.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TPageRefusal } from "../../domains/refusal.js";
import { stepKey } from "../domains/conversation.js";
import type { TStepNeeded } from "../derivations/steps-needed.js";

/** A step the turn needs, the scopes its reader may allow it for, none where the page may not delegate its actions, and the permission that allows it already with where and until when it does. */
export type TPermissionNeeded = TStepNeeded & { scopes: readonly TGrantScopeName[]; grant?: { record: TStatedGrant; scope: TemplateResult } | undefined };

export class ShuPermissionRequest extends ShuElement<typeof EmptyStateSchema> {
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** The agent of the turn, and each step it needs. */
	@property({ attribute: false }) accessor agent: TIndividualAddress | undefined;
	@property({ attribute: false }) accessor needs: readonly TPermissionNeeded[] = [];
	/** The calls the turn was refused, which the disclosure shows. */
	@property({ attribute: false }) accessor calls: TemplateResult | typeof nothing = nothing;
	/** Signs a permission of each step for a scope, and declines each step. */
	@property({ attribute: false }) accessor allow: (steps: TStepAllowed[], scope: TGrantScopeName) => Promise<void> = () => Promise.resolve();
	@property({ attribute: false }) accessor deny: (steps: TStepAllowed[]) => void = () => undefined;
	/** Sends the question of the turn again, where the turn has ended. */
	@property({ attribute: false }) accessor again: (() => void) | undefined;

	#open = false;
	#signing = false;
	#refusal: TPageRefusal | undefined;
	/** The steps that the reader left out of what the press allows. */
	readonly #leftOut = new Set<string>();

	constructor() {
		super(EmptyStateSchema);
	}

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	render(): TemplateResult {
		const open = this.needs.filter(({ grant, denied }) => grant === undefined && !denied);
		const offered = open.filter(({ scopes }) => scopes.length > 0);
		return html`${open.length === 0 ? nothing : html`<p>${this.agent === undefined ? "The agent" : recordRef(this.agent)} needs your permission to use:</p>`}
			<ul>${this.needs.map((need) => this.needTemplate(need, offered.length > 1 && offered.includes(need)))}</ul>
			${this.#signing ? html`<p>${waitingInLineTpl(html`${SIGNING_SAID}`)}</p>` : this.controlsTemplate(open, offered)}
			${this.#refusal === undefined ? nothing : refusalTpl(this.#refusal)}
			${open.length === 0 && this.calls === nothing ? nothing : this.detailsTemplate()}`;
	}

	/** One step: what it requires, what the agent states of it, and whether it is allowed. `choosable` has the reader include it or leave it out. */
	private needTemplate({ allowed, reasons, calls, denied, grant, scopes }: TPermissionNeeded, choosable: boolean): TemplateResult {
		const { step, actions, agent } = allowed;
		const key = stepKey(allowed);
		const callers = [...new Set(calls.map((call) => call.step))].filter((caller) => caller !== step);
		// The page may hold each action, and no one delegation of them all.
		const lacked = actions.filter((action) => !pageMay(action));
		const state =
			grant !== undefined
				? html`<p data-concern=${SHU_CONCERNS["turn-allowed"]}>${grantRef(grant.record, allowedBySaid(step))} ${grant.scope}.</p>`
				: denied
					? html`<p>${DENIED_SAID}</p>`
					: scopes.length === 0
						? html`<p>${undelegableSaid(lacked.length === 0 ? actions : lacked)}</p>`
						: nothing;
		return html`<li data-concern=${SHU_CONCERNS["turn-request"]}>
			<p>${choosable ? html`<input type="checkbox" .checked=${!this.#leftOut.has(key)} ${labelledAs(includeStepLabel(step))} @change=${() => this.choose(key)}> ` : nothing}${stepRef(step)}${
				agent === undefined ? nothing : html` for ${recordRef(agent)}`
			}${callers.length === 0 ? nothing : html`, which ${joined(callers.map((caller) => stepRef(caller)))} calls`}. It requires ${joined(actions.map((action) => actionRef(action)))}.${
				actions.includes(EVERY_ACTION as TAction) ? " This requests every action." : nothing
			}</p>
			${reasons.map((reason) => html`<p>The agent's reason: <q>${reason}</q></p>`)}
			${state}
		</li>`;
	}

	/** The steps of `offered` that the reader didn't leave out. */
	private included(offered: readonly TPermissionNeeded[]): TStepAllowed[] {
		return offered.map(({ allowed }) => allowed).filter((allowed) => !this.#leftOut.has(stepKey(allowed)));
	}

	/** Includes the step of `key` in what the press allows, or leaves it out. */
	private choose(key: string): void {
		if (!this.#leftOut.delete(key)) this.#leftOut.add(key);
		this.requestUpdate();
	}

	/** The choice of the scope, the press that allows the steps of `offered` which the reader didn't leave out, and the one that declines every step of `open`. */
	private controlsTemplate(open: readonly TPermissionNeeded[], offered: readonly TPermissionNeeded[]): TemplateResult | typeof nothing {
		if (open.length === 0) {
			return this.again === undefined || !this.needs.some(({ grant }) => grant !== undefined)
				? nothing
				: html`<button type="button" class="primary" data-concern=${SHU_CONCERNS["turn-ask-again"]} title=${ASK_AGAIN_TITLE} @click=${this.again}>${ASK_AGAIN_LABEL}</button>`;
		}
		const scopes = offered[0]?.scopes.filter((name) => offered.every((need) => need.scopes.includes(name))) ?? [];
		const allow =
			scopes.length === 0
				? nothing
				: html`<label>${GRANT_SCOPE_LABEL} <select data-concern=${SHU_CONCERNS["turn-allow-scope"]}>${scopes.map((name) => optionTpl(name, scopes[0], GRANT_SCOPES[name].said))}</select></label>
				<button type="button" class="primary" data-concern=${SHU_CONCERNS["turn-allow"]} ?disabled=${this.included(offered).length === 0} @click=${() => void this.sign(this.included(offered), scopes)}>${allowLabel(this.again !== undefined)}</button>`;
		return html`<div class="row-line">${allow}
			<button type="button" data-concern=${SHU_CONCERNS["turn-deny"]} @click=${() => this.deny(open.map(({ allowed }) => allowed))}>${DENY_LABEL}</button></div>`;
	}

	private detailsTemplate(): TemplateResult {
		const inner = html`${this.calls}<p>Signed by ${signerTpl()}. ${phraseTpl("allowingAgent", MEANING_SAID)}</p>`;
		return disclosure("Details", inner, this.#open, {
			concern: pageConcern("turn-review"),
			onToggle: (open) => {
				this.#open = open;
				this.requestUpdate();
			},
		});
	}

	/** Has the page sign a permission of `steps` for the scope the reader chose of `scopes`, and shows why where it can't. */
	private async sign(steps: TStepAllowed[], scopes: readonly TGrantScopeName[]): Promise<void> {
		const chosen = this.querySelector("select")?.value;
		const scope = scopes.find((name) => name === chosen);
		if (scope === undefined) throw new Error(`${String(chosen)} isn't a scope this page offers`);
		this.#signing = true;
		this.#refusal = undefined;
		this.requestUpdate();
		try {
			await this.allow(steps, scope);
		} catch (err) {
			this.#refusal = refusalOf(err);
		}
		this.#signing = false;
		this.requestUpdate();
	}
}

/** The key that signs, as the record of its principal, by its name, with the control that opens what it holds. */
export function signerTpl(): TemplateResult {
	const key = pageKey();
	const named = key === undefined ? html`this page's key` : recordRef(principalAddress(key));
	return html`${named} (<button type="button" @click=${openAuthority}>what it holds</button>)`;
}

/** The grant `grant`, as the record that states its terms and withdraws it. */
export const grantRef = ({ id }: Pick<TStatedGrant, "id">, said: string): TemplateResult => recordRef({ persistedAs: CAPABILITY_LABEL, id }, said);

defineElement(SHU_TAG.PERMISSION_REQUEST, ShuPermissionRequest);
