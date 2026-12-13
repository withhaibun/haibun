/**
 * <shu-refusal>: a refusal's cause, a control that copies it, its remedy as a native control (CA4F4), the remedy and the refusing
 * statement in words on demand, and, for a step actuality recorded, the control that opens why it was refused. A remedy is a link
 * that signs in, a button that reloads, a button that reads the failed read again, a link to the action to request, a control that
 * opens this page's key, a link to what a reference names, a link to the source of a refused declaration, or a link to each of the
 * page's own addresses that replaces what the page refused. The page performs a reload and opens its authority through its remedies,
 * and the load that made a refused read notes its refusal with the read its control re-calls.
 */
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { stateBadgeTpl } from "./state-badge.js";
import { BadgeDerivationSchema, stepDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { PAGE_KEY_CONTROL_LABEL, SHU_TAG } from "../../domains/elements.js";
import { failedReadSaid, FORGET_CACHED, OPEN_ADDRESS, READ_AGAIN_DO, readAgainFor, type TPageRefusal, type TPageRemedy, type TReadAgainRemedy } from "../domains/refusal.js";
import { APPROVE_CALL_LABEL, OPEN_DECLARATION, PROVE_KEY, REMEDY, remedySaid, type TStatementRefusal } from "@haibun/core/lib/rpc-wire.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { refLabel, refOf } from "../derivations/markdown.js";
import { defineElement } from "../controllers/element-controller.js";
import { forgetCached, openAuthority, reloadFor } from "../controllers/remedy-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { refTpl, sourceRef } from "./shu-ref.js";
import { linkTpl } from "./ref-navigation.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { whyTpl } from "./why.js";
import { disclosure, shuBaseStyles } from "./styles.js";
import { causeLineOf } from "../derivations/refusal.js";
import { decorative } from "./accessible-attributes.js";
import { VERDICT_MARK } from "@haibun/core/lib/domains/protocol.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";

/** What a reload reads again, as its control states it. */
const RELOAD_SAID = { client: "Reload the page", actuality: "Read actuality again", authority: "Read the authority again" } as const;

/** The control that opens the page's authority: the key the page signs with, the actions delegated to it and the principals. A
 *  holder delegates to that key, which resolves a refusal of a call that doesn't prove a key, or one that lacks an action. */
// U-DECISION: the authority is a panel of the page strip rather than an addressed pane, so its control is a button that opens
// the panel, and every refusal and holder statement that names the page's key reuses this one control.
export const pageKeyControl = (concern?: TPageConcern): TemplateResult =>
	html`<button type="button" data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing} @click=${openAuthority}>${PAGE_KEY_CONTROL_LABEL}</button>`;

export class ShuRefusal extends ShuElement<typeof EmptyStateSchema> {
	/** A refusal is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; }
			.refusal { display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-3); align-items: baseline; padding: var(--shu-space-2) var(--shu-space-3); background: var(--shu-bg-error-soft); border-radius: var(--shu-radius); color: var(--shu-fg); }
			.symbol { color: var(--shu-error); }
			.detail { flex-basis: 100%; color: var(--shu-fg-muted); }
		`,
	];

	/** The refusal the view shows. */
	@property({ attribute: false }) accessor refusal: TPageRefusal | undefined = undefined;
	/** The address of the approval page on the refused call, held under the challenge an approve remedy's step issued, which the view that
	 *  sent the call computes. Without it, an approve remedy opens its step. */
	@property({ attribute: false }) accessor approval: string | undefined = undefined;
	/** A refusal is announced at once, as the page shows it. */
	readonly #said = new AnnounceController(this, POLITENESS.assertive);

	constructor() {
		super(EmptyStateSchema);
	}

	/** Returns the control that performs `remedy`. Throws for a reference whose kind isn't a reference's. */
	// U-DECISION: a request remedy links the action through `<shu-ref>`, which opens the action's pane: the steps it allows,
	// who holds it, and the page's key to hand to a holder. An open remedy uses the same reference component, so every remedy
	// that names a system term renders the link the rest of the page renders for that term.
	// U-DECISION: a declaration's source is a remedy of its own, `open-declaration`, which holds the source link that sourceRef
	// renders, as the page's own addresses are a remedy of their own. A reference kind would add a target that `<shu-ref>` opens in a
	// pane, where a source link opens a file or a repository's page outside the page.
	private remedyControl(remedy: TPageRemedy, refusal: TPageRefusal): TemplateResult {
		const concern = pageConcern("refusal-remedy");
		if (remedy.do === OPEN_ADDRESS) return html`${remedy.addresses.map(({ label, href, concern }) => linkTpl(href, label, { concern, linkClass: "" }))}`;
		if (remedy.do === "sign-in") return linkTpl(remedy.at, "Sign in", { concern, linkClass: "" });
		if (remedy.do === "reload") return html`<button type="button" data-concern=${concern.concern} @click=${() => reloadFor(remedy.what)}>${RELOAD_SAID[remedy.what]}</button>`;
		if (remedy.do === FORGET_CACHED)
			return html`<button type="button" data-concern=${concern.concern} @click=${() => void forgetCached()}>Delete this device's cache of actuality</button>`;
		if (remedy.do === READ_AGAIN_DO) return this.readAgainControl(remedy, refusal, concern);
		if (remedy.do === "request") return refTpl({ kind: "action", target: { action: ActionSchema.parse(remedy.action) } }, `Request ${remedy.action}`, concern);
		if (remedy.do === PROVE_KEY.do) return pageKeyControl(concern);
		if (remedy.do === OPEN_DECLARATION) return sourceRef(remedy.source, concern);
		if (remedy.do === REMEDY.approve)
			return this.approval === undefined
				? refTpl({ kind: "step", target: { method: StepMethodSchema.parse(remedy.step) } }, `Call ${remedy.step}`, concern)
				: linkTpl(this.approval, APPROVE_CALL_LABEL, { concern, linkClass: "" });
		// A step form signs a delegate or sign remedy's document and calls its step itself, so a refusal that offers the remedy links its step.
		if (remedy.do === REMEDY.call || remedy.do === REMEDY.delegate || remedy.do === REMEDY.sign)
			return refTpl({ kind: "step", target: { method: StepMethodSchema.parse(remedy.step) } }, `Call ${remedy.step}`, concern);
		// U-DECISION: an edit remedy names the input field the person corrects, which the form that sent the call holds, so the
		// refusal states the field rather than a control of its own.
		if (remedy.do === REMEDY.edit) return html`<span data-concern=${concern.concern}>Correct ${remedy.field}</span>`;
		const ref = refOf(remedy.ref.kind, remedy.ref.target);
		if (ref === undefined) throw new Error(`<shu-refusal> opens a reference of the kind ${remedy.ref.kind}, which doesn't name its target`);
		return refTpl(ref, `Open ${refLabel(ref)}`, concern);
	}

	// U-DECISION: a read again performs the read it names, since a link to the failed call's own pane re-calls nothing and leaves the
	// refused view refused. The load that made the read notes its refusal with the read that starts it again, which this control
	// performs; a refusal whose read the page doesn't hold states the failed call as the reference that links it, and one that names a
	// read no link addresses states it in words, so a refusal's remedy is never a dead control and never a thrown error.
	/** The control that reads again the read `remedy` names, performed by the load that made it. */
	private readAgainControl(remedy: TReadAgainRemedy, refusal: TPageRefusal, concern: TPageConcern): TemplateResult {
		const again = readAgainFor(refusal);
		const said = `Read ${failedReadSaid(remedy)} again`;
		if (again !== undefined) return html`<button type="button" data-concern=${concern.concern} @click=${() => void again()}>${said}</button>`;
		return "ref" in remedy.reads ? refTpl({ kind: "step", target: remedy.reads.ref.target }, said, concern) : html`<span data-concern=${concern.concern}>${said}</span>`;
	}

	/** The remedy and the statement that refused the call, in words, which a reader opens on demand. A read again and the page's
	 *  addresses are the page's own remedies, which state themselves on their controls. */
	// U-DECISION: the detail reads core's `remedySaid`, the text a log states for the same remedy, so the page doesn't hold a
	// second wording of a remedy.
	private detailTpl({ remedy, statement }: TPageRefusal): TemplateResult | typeof nothing {
		const said = remedy === undefined || remedy.do === READ_AGAIN_DO || remedy.do === OPEN_ADDRESS || remedy.do === FORGET_CACHED ? undefined : remedySaid(remedy);
		if (said === undefined && statement === undefined) return nothing;
		return html`<div class="detail">${disclosure(
			"Detail",
			html`${said === undefined ? nothing : html`<p>Remedy: ${said}.</p>`}
				${statement === undefined ? nothing : html`<p>Refused by ${statement.statement}, determined by ${statement.decidedBy}: ${statement.remedy}</p>`}`,
			false,
		)}</div>`;
	}

	// X-DECISION: a read leaves no step record, so the badge of a read's refusing statement opens the refusal's remedy where the
	// remedy opens a reference, a declaration or a step, and the refusal shows the statement in its detail alone otherwise.
	/** The badge of the statement that refused the call, described by the statement's sentence, which opens the derivation of the
	 *  refused step, or the refusal's remedy where it doesn't name a step. */
	private statusTpl({ statement, verdict }: TStatementRefusal, { step, remedy }: TPageRefusal): TemplateResult | typeof nothing {
		const opened = BadgeDerivationSchema.safeParse(remedy);
		const derivation = step === undefined ? (opened.success ? opened.data : undefined) : stepDerivation(step);
		if (derivation === undefined) return nothing;
		return stateBadgeTpl({ badge: { state: verdict, derivation }, concern: pageConcern("refusal-status"), sentence: statement, about: null });
	}

	render(): TemplateResult {
		const { refusal } = this;
		if (refusal === undefined) throw new Error("<shu-refusal> renders before it is given a refusal");
		const cause = causeLineOf(refusal);
		return html`<div class="refusal">
			${refusal.statement === undefined ? nothing : this.statusTpl(refusal.statement, refusal)}
			<span class="symbol" ${decorative()}>${VERDICT_MARK.refuted}</span>
			<span data-concern=${SHU_CONCERNS["refusal-cause"]} data-copy=${cause}>${this.#said.holds(cause)}</span>
			${refusal.remedy === undefined ? nothing : this.remedyControl(refusal.remedy, refusal)}
			${refusal.step === undefined ? nothing : whyTpl(refusal.step)}
			${this.detailTpl(refusal)}
		</div>`;
	}
}

defineElement(SHU_TAG.REFUSAL, ShuRefusal);
