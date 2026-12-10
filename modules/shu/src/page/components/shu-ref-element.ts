/**
 * <shu-ref>: the page's one link component: a link to the view of a structured identifier (a seqPath, a record, a domain, a step or an
 * action), to an address outside the store, which opens in a tab of its own, or a link that opens nothing, which states why. Each panel
 * that shows one uses this element, so the links read one way: a panel writes `<shu-ref kind="…">` markup and doesn't wire
 * its own click handler. The link's href is the address of the referenced pane, which the page follows (`followPaneLink`),
 * opening it beside the pane that holds the link.
 *
 * Attributes, which `renderRef` and `refTpl` write:
 *   kind: "seqPath" | "entity" | "domain" | "step" | "action" | "element" | "external" | "unresolved"
 *   linkTarget: JSON that names the target, by kind: `{ "seqPath": [0,1,2] }`, `{ "persistedAs": "Issuer", "id": "…" }`,
 *               `{ "domain": "…" }`, `{ "method": "…" }`, `{ "action": "…" }`, `{ "href": "…" }` or `{ "href": "…", "reason": "…" }`
 *   text: the words the link shows
 *   data-concern, data-concern-key: the page target the reference is, which the host keeps in place of its element's concern
 */
import { labelledAs } from "./accessible-attributes.js";
import { html, css, unsafeCSS, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { JsonObjectTextSchema } from "@haibun/core/lib/domains/json-text.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import type { TRecordStep } from "@haibun/core/lib/domains/hypermedia.js";
import { elementLinkTpl, externalLinkTpl, linkTpl, refHref } from "./ref-navigation.js";
import { elementOf, externalOf, refOf, unresolvedOf, type TRef } from "../derivations/markdown.js";
import { hasCatalog, nameMediaOf } from "../controllers/catalog-controller.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import "./shu-tooltip.js";
import { recordSteps } from "../controllers/registry-controller.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { SHU_LINK_CSS } from "./link-styles.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { loadedOnFirstUse } from "../controllers/element-controller.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";

/** The reads of a ref's file, which a page that shows no file ref doesn't load. */
const fileController = loadedOnFirstUse(() => import("../controllers/file-controller.js"));

export class ShuRef extends ShuElement<typeof EmptyStateSchema> {
	/** A reference is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = css`
		:host { display: inline; }
		:host([inline-image]) { display: inline-flex; flex-direction: column; align-items: flex-start; gap: var(--shu-space-2); margin: var(--shu-space-2) 0; }
		.ref-line { display: inline-flex; align-items: center; gap: var(--shu-space-2); }
		${unsafeCSS(SHU_LINK_CSS)}
		/* A view whose text a ref is part of states the ref's font through these, which cross the ref's shadow root. */
		.unresolved { text-decoration: underline dotted; cursor: help; }
		code { font-family: var(--shu-ref-font, var(--shu-font-family)); font-size: var(--shu-ref-font-size, var(--shu-font-sm)); }
		.ref-download {
			display: inline-flex; align-items: center; justify-content: center; padding: 0 var(--shu-space-2); font: inherit; font-size: var(--shu-font-sm);
			min-width: var(--shu-control-target); min-height: var(--shu-control-target);
			background: var(--shu-bg-input); color: var(--shu-fg); border: var(--shu-border-w) solid var(--shu-border-strong);
			border-radius: var(--shu-radius); cursor: pointer; line-height: 1.2;
		}
		.ref-download:hover { background: var(--shu-bg-hover); }
		.ref-inline-image { max-width: min(100%, 45ch); max-height: 20lh; border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); object-fit: contain; }
	`;

	@property() accessor kind = "";
	@property({ attribute: "linktarget" }) accessor linkTarget = "";
	@property() accessor text = "";
	@property({ type: Boolean, attribute: "inline-image" }) accessor inlineImage = false;
	@state() private accessor imageUrl: string | undefined = undefined;
	#loadedImageKey = "";
	#blobUrl: string | undefined = undefined;

	constructor() {
		super(EmptyStateSchema);
	}

	protected override onDisconnected(): void {
		if (this.#blobUrl !== undefined) {
			URL.revokeObjectURL(this.#blobUrl);
			this.#blobUrl = undefined;
		}
	}

	private parsedRef(): TRef | undefined {
		const target = JsonObjectTextSchema.safeParse(this.linkTarget);
		return target.success ? refOf(this.kind, target.data) : undefined;
	}

	/** The content read step of the referenced individual, where the catalog offers one. */
	#contentStep(ref: TRef | undefined): TRecordStep | undefined {
		if (ref?.kind !== REF_DENOTES.individual || !hasCatalog()) return undefined;
		return recordSteps(ref.target.persistedAs, ref.target.id).find((s) => s.rel === LinkRelations.CONTENT.rel && s.asks === "read" && s.unboundCount === 0);
	}

	protected override updated(): void {
		const key = `${this.kind}:${this.linkTarget}:${String(this.inlineImage)}`;
		if (!this.inlineImage || key === this.#loadedImageKey) return;
		this.#loadedImageKey = key;
		void this.#loadInlineImage();
	}

	async #loadInlineImage(): Promise<void> {
		const step = this.#contentStep(this.parsedRef());
		if (step === undefined) return;
		const { loadStepImage } = await fileController();
		// A ref whose image isn't read stays a link, and the page reports why.
		const url = await loadStepImage(step).catch((err: unknown) => {
			reportToRun("warn", "shu-ref", `the image of ${this.linkTarget} wasn't read: ${errorDetail(err)}`);
			return undefined;
		});
		if (url !== undefined) {
			if (this.#blobUrl !== undefined) URL.revokeObjectURL(this.#blobUrl);
			this.#blobUrl = url;
			this.imageUrl = url;
		}
	}

	#onDownload = async (e: Event): Promise<void> => {
		e.stopPropagation();
		e.preventDefault();
		const step = this.#contentStep(this.parsedRef());
		if (step === undefined) return;
		const { downloadStep } = await fileController();
		await downloadStep(step);
	};

	render(): TemplateResult {
		if (this.kind === "" || this.linkTarget === "") throw new Error("<shu-ref> renders without its kind and its linkTarget, which renderRef and refTpl write");
		const ref = this.parsedRef();
		const element = ref === undefined ? undefined : elementOf(ref);
		const external = ref === undefined ? undefined : externalOf(ref);
		const unresolved = ref === undefined ? undefined : unresolvedOf(ref);
		const words = html`<code>${this.text}</code>`;
		const link =
			element !== undefined
				? elementLinkTpl(element, words)
				: external !== undefined
					? externalLinkTpl(external, words)
					: unresolved !== undefined
						? html`<span class="unresolved" title=${unresolved} ${labelledAs(`${this.text}: ${unresolved}`)}>${words}</span>`
						: linkTpl(ref === undefined ? undefined : refHref(ref), words);
		// A type whose name declares markdown shows the name's markdown on a hover, beside the link, as its reading shows it.
		const named = ref !== undefined && ref.kind === REF_DENOTES.type && "domain" in ref.target && nameMediaOf(ref.target.domain) === MEDIA_TYPE.markdown;
		const shown = named ? html`<shu-tooltip .text=${this.text}>${link}</shu-tooltip>` : link;
		const downloadable = this.#contentStep(ref) !== undefined;
		const downloadBtn = downloadable
			? html`<button type="button" class="ref-download" title=${`Download ${this.text}`} ${labelledAs(`Download ${this.text}`)} @click=${this.#onDownload}>⬇</button>`
			: nothing;
		const image = this.inlineImage && this.imageUrl !== undefined ? html`<img class="ref-inline-image" src=${this.text} alt=${this.text} />` : nothing;
		return downloadable || image !== nothing ? html`${image}<span class="ref-line">${shown}${downloadBtn}</span>` : shown;
	}
}

defineElement(SHU_TAG.REF, ShuRef);
