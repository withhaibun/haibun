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
 *   inline-file: show the bytes the record carries, as an image or an audio player by their media type, which is how a markdown image link and a record's attached file read
 *   data-concern, data-concern-key: the page target the reference is, which the host keeps in place of its element's concern
 *
 * A reference to a record that the view's record names and the store holds only as a reference is an absent target (`linkTpl`), still a link. A
 * reference to a record that changed after the view's record was written is marked, so a reader sees which sentence rests on it.
 *
 * A reference to a record whose type declares a `content` call (a File's record) links the record's view, which saves the file, and
 * where it shows the record's file it reads the bytes by the file's own access rules, showing them or the refusal that kept them.
 */
import { labelledAs } from "./accessible-attributes.js";
import { html, css, unsafeCSS, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { JsonObjectTextSchema } from "@haibun/core/lib/domains/json-text.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { elementLinkTpl, externalLinkTpl, linkTpl, refHref } from "./ref-navigation.js";
import { elementOf, externalOf, refIdentifier, refOf, unresolvedOf, type TRef } from "../derivations/markdown.js";
import { fileCallOf, hasCatalog, type TFileCall } from "../controllers/catalog-controller.js";
import { loadRefusalTpl } from "./load-renders.js";
import { isRasterImage } from "@haibun/core/lib/domains/media-types.js";
import { playableAudio } from "../derivations/playable-audio.js";
import { LoadController } from "../controllers/load-controller.js";
import { linkTextOf } from "../controllers/record-titles-controller.js";
import { readOutcome } from "../controllers/read-controller.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { MARKED_LINK_STYLES, SHU_LINK_CSS } from "./link-styles.js";
import { loadedOnFirstUse } from "../controllers/element-controller.js";
import { changedMark } from "./link-changed-mark.js";
import { consumeRecord } from "../controllers/record-context.js";
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";

/** The reads of a ref's file, which a page that shows no file ref doesn't load. */
const fileController = loadedOnFirstUse(() => import("../controllers/file-controller.js"));

/** What a reference shows of a file's bytes, by their media type: a raster image as an image, and audio as a player the reader starts. */
type TShownMedia = { readonly as: "image" | "audio"; readonly url: string };

// C-DECISION: a reference draws the raster types alone, as the picture store does, so an SVG File a record links shows as its link.
async function mediaShown(blob: Blob): Promise<TShownMedia | undefined> {
	if (isRasterImage(blob.type)) return { as: "image", url: URL.createObjectURL(blob) };
	const playable = await playableAudio(blob);
	return playable && { as: "audio", url: URL.createObjectURL(playable) };
}

const mediaTpl = ({ as, url }: TShownMedia, text: string): TemplateResult =>
	as === "image" ? html`<img class="ref-inline-image" src=${url} alt=${text} />` : html`<audio class="ref-inline-audio" controls src=${url} title=${text}></audio>`;

export class ShuRef extends ShuElement<typeof EmptyStateSchema> {
	/** A reference is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		MARKED_LINK_STYLES,
		css`
		:host { display: inline; }
		:host([inline-file]) { display: inline-flex; flex-direction: column; align-items: flex-start; gap: var(--shu-space-2); margin: var(--shu-space-2) 0; }
		.ref-line { display: inline-flex; align-items: center; gap: var(--shu-space-2); }
		${unsafeCSS(SHU_LINK_CSS)}
		/* A view whose text a ref is part of states the ref's font through these, which cross the ref's shadow root. */
		.unresolved { text-decoration: underline dotted; cursor: help; }
		code { font-family: var(--shu-ref-font, var(--shu-font-family)); font-size: var(--shu-ref-font-size, var(--shu-font-sm)); }
		.ref-inline-audio { display: block; max-width: min(100%, 45ch); }
		.ref-inline-image { max-width: min(100%, 45ch); max-height: 20lh; border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); object-fit: contain; }
	`,
	];

	@property() accessor kind = "";
	@property({ attribute: "linktarget" }) accessor linkTarget = "";
	@property() accessor text = "";
	@property({ type: Boolean, attribute: "inline-file" }) accessor inlineFile = false;
	/** The read of the file's bytes, made where the reference first shows them, since a page holds many references and few of them show a file. */
	#media: LoadController<TShownMedia | undefined> | undefined;
	#loadedMediaKey = "";
	/** What the reference shows of the bytes, which the page holds until it lets go of them. */
	#shown: TShownMedia | undefined = undefined;

	/** The record of the view that holds the reference, which states the records it names that the store doesn't hold or that changed since. */
	readonly #record = consumeRecord(this);

	constructor() {
		super(EmptyStateSchema);
	}

	/** Whether the store holds the record `ref` names only as a reference, by the read of the record whose view holds the reference. */
	#unheld(ref: TRef | undefined): boolean {
		return ref?.kind === REF_DENOTES.individual && this.#record.value?.unheld.has(recordKey({ label: ref.target.persistedAs, id: ref.target.id })) === true;
	}

	/** The mark of a reference to a record that changed after the view's record was written. */
	#changed(ref: TRef | undefined): TemplateResult | undefined {
		if (ref?.kind !== REF_DENOTES.individual) return undefined;
		const { persistedAs, id } = ref.target;
		const change = this.#record.value?.changed.get(recordKey({ label: persistedAs, id }));
		return change === undefined ? undefined : changedMark(change, id);
	}

	/** The identifier of what the reference names, where the words it shows don't state it. */
	#title(ref: TRef | undefined, shown: string): string | undefined {
		const identifier = ref === undefined ? undefined : refIdentifier(ref);
		return identifier === shown ? undefined : identifier;
	}

	/** Shows `media`, and lets go of the bytes of what it replaces. */
	#show(media: TShownMedia | undefined): void {
		if (this.#shown !== undefined) URL.revokeObjectURL(this.#shown.url);
		this.#shown = media;
	}

	/** A reference that returns to the page renders again, which reads the file it let go of. */
	protected override onConnected(): void {
		this.requestUpdate();
	}

	/** Lets go of the file. */
	protected override onDisconnected(): void {
		this.#show(undefined);
		this.#loadedMediaKey = "";
	}

	private parsedRef(): TRef | undefined {
		const target = JsonObjectTextSchema.safeParse(this.linkTarget);
		return target.success ? refOf(this.kind, target.data) : undefined;
	}

	/** The call that reads the bytes the referenced record carries, where its type declares one: a File's content call. */
	#fileCall(ref: TRef | undefined): TFileCall | undefined {
		if (ref?.kind !== REF_DENOTES.individual || !hasCatalog()) return undefined;
		return fileCallOf(ref.target.persistedAs, ref.target.id);
	}

	protected override updated(): void {
		const key = `${this.kind}:${this.linkTarget}:${String(this.inlineFile)}`;
		if (!this.isConnected || !this.inlineFile || key === this.#loadedMediaKey || this.#unheld(this.parsedRef())) return;
		this.#loadedMediaKey = key;
		this.#show(undefined);
		this.#media ??= new LoadController(
			this,
			(signal) => readOutcome(() => this.#readMedia(signal)),
			(read) => {
				if (read.ok) this.#show(read.value);
			},
		);
		void this.#media.run();
	}

	/** Reads the file the reference names, and returns what the page shows of it by its media type, or undefined where it shows neither. A
	 *  stopped read, since the reference left the page or names another record, lets go of what it returns. */
	async #readMedia(signal: AbortSignal): Promise<TShownMedia | undefined> {
		const call = this.#fileCall(this.parsedRef());
		if (call === undefined) return undefined;
		const media = await mediaShown(await (await fileController()).readFile(call));
		if (signal.aborted && media !== undefined) URL.revokeObjectURL(media.url);
		return media;
	}

	render(): TemplateResult {
		if (this.kind === "" || this.linkTarget === "") throw new Error("<shu-ref> has no kind or no linkTarget. Create it with renderRef or refTpl, which set both.");
		const ref = this.parsedRef();
		const element = ref === undefined ? undefined : elementOf(ref);
		const external = ref === undefined ? undefined : externalOf(ref);
		const unresolved = ref === undefined ? undefined : unresolvedOf(ref);
		const shown = ref?.kind === REF_DENOTES.individual ? linkTextOf(ref.target, this.text) : this.text;
		const mark = this.#changed(ref);
		const words = mark === undefined ? html`<code>${shown}</code>` : html`${mark} <code>${shown}</code>`;
		const link =
			element !== undefined
				? elementLinkTpl(element, words)
				: external !== undefined
					? externalLinkTpl(external, words)
					: unresolved !== undefined
						? html`<span class="unresolved" title=${unresolved} ${labelledAs(`${this.text}: ${unresolved}`)}>${words}</span>`
						: linkTpl(ref === undefined ? undefined : refHref(ref), words, { title: this.#title(ref, shown), unheld: this.#unheld(ref) });
		if (!this.inlineFile || this.#media === undefined) return link;
		const file = this.#shown === undefined ? nothing : mediaTpl(this.#shown, this.text);
		const refusal = loadRefusalTpl(this.#media);
		return file !== nothing || refusal !== nothing ? html`${refusal}${file}<span class="ref-line">${link}</span>` : link;
	}
}

defineElement(SHU_TAG.REF, ShuRef);
