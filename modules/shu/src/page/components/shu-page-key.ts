/**
 * <shu-page-key>: the public key this page signs with, as the did:key a holder delegates to, what it is, and a way to
 * take it away. The private key stays in the browser's key store, so the public key shown here isn't a secret.
 *
 * A page holds only what was delegated to its key here, so the key is what a reader hands to whoever may delegate to
 * it: shown alone while the page doesn't hold a read, and in the permissions panel after.
 */
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { PageKeySchema } from "../../domains/schemas.js";
import { recordRef } from "./shu-ref.js";
import { principalAddress } from "@haibun/core/lib/domains/resources.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { copyText } from "../controllers/clipboard-controller.js";

export class ShuPageKey extends ShuElement<typeof PageKeySchema> {
	static attributeFields = { controller: "controller" };

	constructor() {
		super(PageKeySchema, { controller: "" });
	}

	/** A key names who the page is, not what it shows, so it doesn't add to a conversation's context. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; min-width: 0; }
			.key { display: flex; align-items: center; gap: var(--shu-space-2); }
			.key button { flex: none; }
			code { overflow-wrap: anywhere; user-select: all; }
		`,
	];

	render(): TemplateResult {
		const { controller } = this.state;
		// The key a delegation names is recorded as the Principal it is, so its name opens that record, where a person names it. A holder delegates to the DID, which is beside it whole.
		return html`${recordRef(principalAddress(controller))}<div class="key"><code data-concern=${SHU_CONCERNS["page-key-did"]} data-copy=${controller}>${controller}</code
				><button type="button" data-concern=${SHU_CONCERNS["page-key-copy"]} @click=${() => void copyText(controller)}>${SHU_SYMBOLS.copy.label}</button></div>`;
	}
}

defineElement(SHU_TAG.PAGE_KEY, ShuPageKey);
