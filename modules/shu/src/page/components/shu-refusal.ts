/**
 * <shu-refusal>: a refusal's cause, a control that copies it, its remedy as a native control (CA4F4), and, for a step actuality
 * recorded, the control that opens why it was refused. A remedy is a link that signs in, a button that reloads or reads again,
 * the action to request with a control that copies it, or a link to what a reference names. The page performs a reload through
 * its remedies port.
 */
import { verdictStatusTpl } from "./verdict-status.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import type { TPageRefusal, TPageRemedy } from "../domains/refusal.js";
import type { TStatementRefusal } from "@haibun/core/lib/rpc-wire.js";
import { refLabel, refOf } from "../derivations/markdown.js";
import { defineElement } from "../controllers/element-controller.js";
import { reloadFor } from "../controllers/remedy-controller.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { refHref } from "./ref-navigation.js";
import { whyTpl } from "./why.js";
import { shuBaseStyles } from "./styles.js";
import { AnnounceController } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";

/** The text for a request remedy: names the action the call needs and how to obtain authorization. */
export const requestSaid = (action: string): string => `This call needs ${action}. Click to copy it, then request authorization from a key that delegates it.`;

/** What a reload reads again, as its control states it. */
const RELOAD_SAID = { client: "Reload the page", actuality: "Read actuality again", authority: "Read the authority again" } as const;

export class ShuRefusal extends ShuElement<typeof EmptyStateSchema> {
	/** A refusal is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; }
			.refusal { display: flex; flex-wrap: wrap; gap: var(--shu-space-3); align-items: baseline; color: var(--shu-error); }
		`,
	];

	/** The refusal the view shows. */
	@property({ attribute: false }) accessor refusal: TPageRefusal | undefined = undefined;
	/** Reads the refused read again, which a read-again remedy performs. */
	@property({ attribute: false }) accessor readAgain: (() => void) | undefined = undefined;
	/** A refusal is announced at once, as the page shows it. */
	readonly #said = new AnnounceController(this, POLITENESS.assertive);

	constructor() {
		super(EmptyStateSchema);
	}

	/** Returns the control that performs `remedy`. Throws for a read-again remedy that the view isn't given a read for, and
	 *  for a reference whose kind isn't a reference's. */
	private remedyControl(remedy: TPageRemedy): TemplateResult {
		const id = SHU_TEST_IDS.REFUSAL.REMEDY;
		if (remedy.do === "sign-in") return html`<a href=${remedy.at} data-testid=${id}>Sign in</a>`;
		if (remedy.do === "reload") return html`<button type="button" data-testid=${id} @click=${() => reloadFor(remedy.what)}>${RELOAD_SAID[remedy.what]}</button>`;
		if (remedy.do === "read-again") {
			const readAgain = this.readAgain;
			if (readAgain === undefined) throw new Error("<shu-refusal> offers a read again, and isn't given the read");
			return html`<button type="button" data-testid=${id} @click=${() => readAgain()}>Read again</button>`;
		}
		if (remedy.do === "request") return html`<span data-testid=${id} data-copy=${remedy.action}>${requestSaid(remedy.action)}</span>`;
		const ref = refOf(remedy.ref.kind, remedy.ref.target);
		if (ref === undefined) throw new Error(`<shu-refusal> opens a reference of the kind ${remedy.ref.kind}, which doesn't name its target`);
		return html`<a href=${refHref(ref) ?? nothing} data-testid=${id}>Open ${refLabel(ref)}</a>`;
	}

	/** The status of the statement that refused the call, as its word and its mark, described by the statement's sentence. */
	private statusTpl({ statement, verdict }: TStatementRefusal): TemplateResult {
		return verdictStatusTpl(SHU_TEST_IDS.REFUSAL.STATUS, statement, verdict);
	}

	render(): TemplateResult {
		const { refusal } = this;
		if (refusal === undefined) throw new Error("<shu-refusal> renders before it is given a refusal");
		return html`<div class="refusal" data-testid=${SHU_TEST_IDS.REFUSAL.ROOT}>
			${refusal.statement === undefined ? nothing : this.statusTpl(refusal.statement)}
			<span data-testid=${SHU_TEST_IDS.REFUSAL.CAUSE} data-copy=${refusal.error}>${this.#said.holds(refusal.error)}</span>
			${refusal.remedy === undefined ? nothing : this.remedyControl(refusal.remedy)}
			${refusal.step === undefined ? nothing : whyTpl(refusal.step)}
		</div>`;
	}
}

defineElement(SHU_TAG.REFUSAL, ShuRefusal);
