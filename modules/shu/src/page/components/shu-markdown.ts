/**
 * A record's markdown text where a view shows it in a line, such as a card's excerpt, a table's cell or a record's own literal body: the
 * mdld render tree rendered inline (the `prose` profile), so its code spans show as code and each of its links is the page's link
 * component, `<shu-ref>`, which opens what it names. An image whose source names a record is that same component showing the record's
 * image, so an Action's description shows the image it names, read by the file's own access rules. The text shows as it reads until the
 * renderer loads. A view shows a field whose declared media is markdown only through this element (`markdownTpl`).
 */
import { html, css, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { defineElement } from "../controllers/element-controller.js";
import { MarkdownRendererController } from "../controllers/markdown-renderer-controller.js";
import { refContext } from "../controllers/catalog-controller.js";
import { safeHTML } from "../derivations/safe-html.js";
import { saidTpl } from "./phrase.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import "./shu-ref-element.js";
import { shuBaseStyles } from "./styles.js";

export class ShuMarkdown extends ShuElement<typeof EmptyStateSchema> {
	static styles = [shuBaseStyles, css`:host { display: inline; } code { font-size: 0.95em; padding: 0; }`];

	/** The markdown text the element renders. */
	@property({ attribute: false }) accessor text = "";
	readonly #markdown = new MarkdownRendererController(this);

	constructor() {
		super(EmptyStateSchema);
	}

	/** The text is part of the view that shows it, which summarizes it. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	render(): TemplateResult {
		const renderer = this.#markdown.renderer;
		// A code span carries no padding of its own, so the punctuation around it stays as the source writes it.
		return renderer === undefined ? html`${this.text}` : html`${safeHTML(renderer.renderRefProse(this.text, refContext))}`;
	}
}

defineElement(SHU_TAG.MARKDOWN, ShuMarkdown);

/** A record's markdown text, rendered inline through `<shu-markdown>`. */
export const markdownTpl = (text: string): TemplateResult => html`<shu-markdown .text=${text}></shu-markdown>`;

/** A declared description in the media its declaration states: through `<shu-markdown>` where it is markdown, else as its text. */
export const describedTpl = ({ description, descriptionMedia }: { description: string; descriptionMedia?: string }): TemplateResult =>
	descriptionMedia === MEDIA_TYPE.markdown ? markdownTpl(description) : saidTpl(description);
