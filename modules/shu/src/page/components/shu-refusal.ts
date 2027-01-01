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
import { html, css, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { PHRASE } from "../../domains/guide.js";
import { PAGE_KEY_CONTROL_LABEL, SHU_TAG } from "../../domains/elements.js";
import { FORGET_CACHED, needsSite, OPEN_ADDRESS, READ_AGAIN_DO, READ_PAGE, readAgainOf, type TPageRefusal, type TPageRemedy, type TReadAgainRemedy } from "../domains/refusal.js";
import { ACTION_BEGIN, APPROVE_CALL_LABEL, OPEN_DECLARATION, PROVE_KEY, REMEDY, remedySaid, type TStatementRefusal } from "@haibun/core/lib/rpc-wire.js";
import { chooseRemedyCall } from "../controllers/step-choice.js";
import { isOffline } from "../controllers/hydration-controller.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { formatInstant, readerZone } from "../derivations/time-format.js";
import { refLabel, refOf } from "../derivations/markdown.js";
import { defineElement } from "../controllers/element-controller.js";
import { forgetCached, openAuthority } from "../controllers/remedy-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { principalAddress } from "@haibun/core/lib/domains/resources.js";
import { linkTextOf } from "../controllers/record-titles-controller.js";
import { authorityLinkTpl } from "./authority-link.js";
import { refTpl, requestRef, sourceRef } from "./shu-ref.js";
import { linkTpl } from "./ref-navigation.js";
import { reloadTpl } from "./reload-control.js";
import { ActionSchema, type TAction } from "@haibun/core/lib/domains/actions.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { OPEN_REF } from "@haibun/core/lib/domains/references.js";
import { whyTpl } from "./why.js";
import { disclosure, shuBaseStyles } from "./styles.js";
import { pageMay } from "../controllers/authority-controller.js";
import { causeLineOf, delegatorNamed, unrunSaid } from "../derivations/refusal.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** The label of the control that opens the access of the pane that shows a refusal. */
export const SHOW_ACCESS_LABEL = "Show this pane's access";
/** The label of the link that signs the person in at a site that refused the read. */
export const SIGN_IN_LABEL = PHRASE.signIn.said;
/** The label of the control that deletes this device's cache of actuality, the remedy for a record the cache can't read. */
export const FORGET_CACHED_LABEL = "Delete this device's cache of actuality";
/** The label of a remedy that opens the form of the step `method`. */
export const callStepSaid = (method: string): string => `Call ${method}`;
/** The label of the control that makes a failed call of the step `method` again. */
export const callAgainSaid = (method: string): string => `${callStepSaid(method)} again`;
/** The label of the control that reads again the page's own read `said` names. */
export const readAgainSaid = (said: string): string => `Read ${said} again`;
/** The label of the control that makes the read, or does the work, `reads` names again. */
const againSaid = (reads: TReadAgainRemedy["reads"]): string =>
	"ref" in reads ? callAgainSaid(reads.ref.target.method) : "said" in reads ? readAgainSaid(reads.said) : reads.does;
/** The refusal of a remedy that does the page's own read or work again, whose control reads `label`, without the function that does it, since no link opens it. */
export const unnotedReadRefusal = (label: string): string => `<shu-refusal> can't offer "${label}": no function that does it was given`;
/** An instruction as a sentence of its own, which a remedy states from its verb. */
export const instructionSaid = (instruction: string): string => `${instruction.charAt(0).toUpperCase()}${instruction.slice(1)}.`;
/** The detail that names the statement which refused a call, the party that decided it, and the remedy it gives. */
export const refusedByStatement = (statement: string, decidedBy: string, remedy: string): string => `Refused by ${statement}, determined by ${decidedBy}: ${remedy}`;

/** The control that opens the page's authority: the key the page signs with, the actions delegated to it and the principals. A
 *  holder delegates to that key, which resolves a refusal of a call that doesn't prove a key, or one that lacks an action. */
// U-DECISION: the authority is a panel of the page strip rather than an addressed pane, so its control is a button that opens
// the panel, and every refusal and holder statement that names the page's key reuses this one control.
export const pageKeyControl = (concern?: TPageConcern): TemplateResult =>
	html`<button type="button" data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing} @click=${openAuthority}>${PAGE_KEY_CONTROL_LABEL}</button>`;

/** The key a reader requests an action from, by its name where the page reads one, and whole, so the reader selects or copies it to find its holder, and the graph of what that key could give. */
// U-DECISION: the key is text rather than a link to its principal, since the reader may not read that principal's record. The key is one the reader's own delegations state, and the graph
// reads its delegations under the page's key, so neither names a holder that the reader may not read of.
export function delegatorTpl(key: string): TemplateResult {
	const name = linkTextOf(principalAddress(key), key);
	return html`<span data-concern=${SHU_CONCERNS["refusal-delegator"]} data-copy=${key}>from ${name === key ? nothing : html`${name}, `}the key <code>${key}</code>.</span> ${authorityLinkTpl("delegator", principalAddress(key))}`;
}

export class ShuRefusal extends ShuElement<typeof EmptyStateSchema> {
	/** A refusal is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; overflow-wrap: anywhere; }
			.refusal { display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-3); align-items: baseline; padding: var(--shu-space-2) var(--shu-space-3); background: var(--shu-bg-error-soft); border-radius: var(--shu-radius); color: var(--shu-fg); }
			.symbol { color: var(--shu-error); }
			.refusal[data-state="unknown"] { background: var(--shu-bg-soft); }
			.refusal[data-state="unknown"] .symbol { color: var(--shu-fg-muted); }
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

	/** The pane that shows the refusal states the action it names, until the refusal leaves it. */
	protected override updated(changed: PropertyValues): void {
		super.updated(changed);
		if (changed.has("refusal") && this.refusal !== undefined) this.pane?.access.refused(this, this.refusal);
	}

	protected override onConnected(): void {
		if (this.hasUpdated) this.requestUpdate("refusal");
	}

	protected override onDisconnected(): void {
		this.pane?.access.withdraws(this);
	}

	/** Returns the control that performs `remedy`. Throws for a reference whose kind isn't a reference's. */
	// U-DECISION: a request remedy links the action through `<shu-ref>`, which opens the action's pane: the steps it allows,
	// who holds it, and the page's key to hand to a holder. An open remedy uses the same reference component, so every remedy
	// that names a system term renders the link the rest of the page renders for that term.
	// U-DECISION: a declaration's source is a remedy of its own, `open-declaration`, which holds the source link that sourceRef
	// renders, as the page's own addresses are a remedy of their own. A reference kind would add a target that `<shu-ref>` opens in a
	// pane, where a source link opens a file or a repository's page outside the page.
	private remedyControl(remedy: TPageRemedy): TemplateResult {
		const concern = pageConcern("refusal-remedy");
		if (remedy.do === OPEN_ADDRESS) return html`${remedy.addresses.map(({ label, href, concern }) => linkTpl(href, label, { concern, linkClass: "" }))}`;
		if (remedy.do === "sign-in") return linkTpl(remedy.at, SIGN_IN_LABEL, { concern, linkClass: "" });
		if (remedy.do === "reload") return reloadTpl(remedy.what);
		if (remedy.do === READ_PAGE) return reloadTpl();
		if (remedy.do === FORGET_CACHED) return html`<button type="button" data-concern=${concern.concern} @click=${() => void forgetCached()}>${FORGET_CACHED_LABEL}</button>`;
		if (remedy.do === READ_AGAIN_DO) return this.readAgainControl(remedy, concern);
		if (remedy.do === "request") return requestRef(ActionSchema.parse(remedy.action), concern);
		if (remedy.do === PROVE_KEY.do) return pageKeyControl(concern);
		if (remedy.do === OPEN_DECLARATION) return sourceRef(remedy.source, concern);
		if (remedy.do === REMEDY.approve)
			return this.approval === undefined
				? refTpl({ kind: "step", target: { method: StepMethodSchema.parse(remedy.step) } }, callStepSaid(remedy.step), concern)
				: linkTpl(this.approval, APPROVE_CALL_LABEL, { concern, linkClass: "" });
		// C-DECISION: a call the remedy states values of opens the step's form with them, so a reader doesn't write again what the refusal states.
		if (remedy.do === REMEDY.call && remedy.params !== undefined)
			return html`<button type="button" data-concern=${concern.concern} @click=${(e: Event) => chooseRemedyCall(e.currentTarget ?? this, remedy)}>${callStepSaid(remedy.step)}</button>`;
		// A step form signs a delegate or sign remedy's document and calls its step itself, so a refusal that offers the remedy links its step.
		if (remedy.do === REMEDY.call || remedy.do === REMEDY.delegate || remedy.do === REMEDY.sign)
			return refTpl({ kind: "step", target: { method: StepMethodSchema.parse(remedy.step) } }, callStepSaid(remedy.step), concern);
		// The handshake is a call of no step, which the page's start makes.
		if (remedy.do === REMEDY.again)
			return remedy.step === ACTION_BEGIN ? reloadTpl() : refTpl({ kind: "step", target: { method: StepMethodSchema.parse(remedy.step) } }, callAgainSaid(remedy.step), concern);
		if (remedy.do === REMEDY.instruct) return html`<span data-concern=${concern.concern}>${instructionSaid(remedy.instruction)}</span>`;
		// U-DECISION: an edit remedy names the input field the person corrects, which the form that sent the call holds, so the
		// refusal states the field rather than a control of its own.
		if (remedy.do === REMEDY.edit) return html`<span data-concern=${concern.concern}>Correct ${remedy.field}</span>`;
		if (remedy.do === REMEDY.wait)
			return html`<span data-concern=${concern.concern}>Prove it again after <time datetime=${remedy.until} title=${remedy.until}>${formatInstant(remedy.until, new Date(), readerZone())}</time></span>`;
		const ref = refOf(remedy.ref.kind, remedy.ref.target);
		if (ref === undefined)
			throw new Error(`<shu-refusal> can't open its remedy's reference: the target it was given isn't a valid target for a reference of the kind ${remedy.ref.kind}`);
		return refTpl(ref, `Open ${refLabel(ref)}`, concern);
	}

	// U-DECISION: a read again performs the read it names where the view noted the function that makes it, since a link to the failed call's own
	// pane leaves the refused view refused. A refusal that no view noted one for links the failed call, whose form holds the call's values.
	/** The control that makes the call or the read `remedy` names again. Throws where the page's own read has no function that reads it. */
	private readAgainControl(remedy: TReadAgainRemedy, concern: TPageConcern): TemplateResult {
		const { reads } = remedy;
		const again = readAgainOf(remedy);
		if (again !== undefined) return html`<button type="button" data-concern=${concern.concern} @click=${() => void again()}>${againSaid(reads)}</button>`;
		if (!("ref" in reads)) throw new Error(unnotedReadRefusal(againSaid(reads)));
		return refTpl(reads.ref, callStepSaid(reads.ref.target.method), concern);
	}

	/** What leads on from an act refused before its step ran: the action `lacked`, where the remedy doesn't link it, and the access of the pane that shows the refusal. */
	private unrunTpl(lacked: TAction | undefined, remedy: TPageRemedy | undefined): TemplateResult {
		const pane = this.pane;
		return html`${lacked === undefined || remedy?.do === "request" ? nothing : requestRef(lacked, pageConcern("refusal-action"))}
			${pane === undefined ? nothing : html`<button type="button" data-concern=${SHU_CONCERNS["refusal-access"]} @click=${pane.access.open}>${SHOW_ACCESS_LABEL}</button>`}`;
	}

	/** The remedy and the statement that refused the call, in words, which a reader opens on demand. A read again and the page's
	 *  addresses are the page's own remedies, which state themselves on their controls, as an instruction does. */
	// U-DECISION: the detail reads core's `remedySaid`, the text a log states for the same remedy, so the page doesn't hold a
	// second wording of a remedy.
	private detailTpl({ remedy, statement }: TPageRefusal): TemplateResult | typeof nothing {
		const said =
			remedy.do === READ_AGAIN_DO || remedy.do === OPEN_ADDRESS || remedy.do === FORGET_CACHED || remedy.do === READ_PAGE || remedy.do === REMEDY.instruct
				? undefined
				: remedySaid(remedy);
		if (said === undefined && statement === undefined) return nothing;
		return html`<div class="detail">${disclosure(
			"Detail",
			html`${said === undefined ? nothing : html`<p>Remedy: ${said}.</p>`}
				${statement === undefined ? nothing : html`<p>${refusedByStatement(statement.statement, statement.decidedBy, statement.remedy)}</p>`}`,
			false,
		)}</div>`;
	}

	// X-DECISION: a read leaves no step record, so the badge of a read's refusing statement opens the refusal's remedy where the
	// remedy opens a reference, a declaration or a step, and the refusal shows the statement in its detail alone otherwise.
	/** The badge of the statement that refused the call, described by the statement's sentence, which opens the derivation of the
	 *  refused step, or the refusal's remedy where it doesn't name a step. */
	private statusTpl({ statement, verdict }: TStatementRefusal, step: string | undefined, remedy: TPageRemedy | undefined): TemplateResult | typeof nothing {
		const opened = BadgeDerivationSchema.safeParse(remedy);
		const derivation = step === undefined ? (opened.success ? opened.data : undefined) : stepDerivation(step);
		if (derivation === undefined) return nothing;
		return stateBadgeTpl({ badge: { state: verdict, derivation }, concern: pageConcern("refusal-status"), sentence: statement, about: null });
	}

	render(): TemplateResult {
		const { refusal } = this;
		if (refusal === undefined) throw new Error("<shu-refusal> has no refusal to render. Set its refusal property.");
		// C-DECISION: a saved report has no site to call, so it draws no control for a remedy that needs one. The remedy stays in the refusal's detail, in words.
		// A failure whose remedy opens the record of its own step is led on from by the control that opens why the step was refused.
		const opensItsStep = refusal.remedy.do === OPEN_REF && "id" in refusal.remedy.ref.target && refusal.remedy.ref.target.id === refusal.step;
		const offered = (needsSite(refusal.remedy) && isOffline()) || opensItsStep ? undefined : refusal.remedy;
		// A call its caller isn't allowed was judged by no check, so its refusal states what the caller lacks and no verdict. An act refused before its step ran states
		// that it changed nothing, so a person doesn't read its unknown verdict as doubt over whether the act happened.
		const { unrun } = refusal;
		const lacksAction = "refused" in refusal && refusal.refused.cause === REFUSAL_CAUSE.lacksAction;
		// The site states the action a key lacks. Where it refuses the proof of a call, the page may still hold each action the call requires.
		const lacked = unrun?.find((action) => lacksAction || !pageMay(action));
		const verdict = unrun !== undefined || lacksAction ? undefined : refusal.verdict;
		// A refusal that carries a verdict states it by its mark and its word, and one that judged no statement has the mark of a refusal, so a refused call isn't read as a refuted statement.
		const [mark, cause] =
			verdict === undefined
				? [SHU_SYMBOLS.refused, unrun === undefined ? causeLineOf(refusal) : unrunSaid(refusal, lacked)]
				: [SYMBOLS[verdict], `${verdict}: ${causeLineOf(refusal)}`];
		const delegator = delegatorNamed(refusal);
		// The mark is part of the line, so a reader hears it and a copy of the cause takes it with the cause.
		const line = `${mark.glyph} ${cause}`;
		return html`<div class="refusal" data-state=${verdict ?? nothing}>
			${refusal.statement === undefined ? nothing : this.statusTpl(refusal.statement, refusal.step, offered)}
			<span data-concern=${SHU_CONCERNS["refusal-cause"]} data-copy=${line}><span class="symbol" title=${mark.title}>${mark.glyph}</span> ${this.#said.holds(cause)}</span>
			${offered === undefined ? nothing : this.remedyControl(offered)}
			${delegator === undefined ? nothing : delegatorTpl(delegator)}
			${unrun === undefined || isOffline() ? nothing : this.unrunTpl(lacked, offered)}
			${refusal.step === undefined ? nothing : whyTpl(refusal.step)}
			${this.detailTpl(refusal)}
		</div>`;
	}
}

defineElement(SHU_TAG.REFUSAL, ShuRefusal);
