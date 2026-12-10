/**
 * A text's markdown and HTML as the page renders them: the markdown renderers with their in-app references, a body's HTML
 * by its media type, and the sanitizing options of each sink. The page loads them with the views that render a text's
 * markdown, apart from the references and escaping every view reads (`markdown.ts`).
 */
import { isJsonMedia, MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import MarkdownIt from "markdown-it";
import { esc, headingAnchor } from "@haibun/core/lib/domains/document-content.js";
import { jsonCarried } from "@haibun/core/lib/domains/json-text.js";
import { parseRefHref } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { renderRef, textOf, type TRef, type TRefContext } from "./markdown.js";
import { parsedHtml, type TSafeHtml } from "./safe-html.js";
import { sanitizedHtml } from "./sanitized-html.js";
import { FONT_STACK } from "../../domains/typography.js";

/** A typed link renders its link text. A typed link without link text (`[:cites](…)`) renders the relation's declared
 *  display name and icon. */
function displayForLinkText(text: string, refs: TRefContext): string {
	const colon = text.lastIndexOf(":");
	if (colon === -1) return text;
	const words = text.slice(0, colon).trim();
	if (words) return words;
	const rel = text.slice(colon + 1).trim();
	const definition = refs.propertyDefinition(rel);
	if (!definition) return text;
	const named = definition.label ?? rel;
	return definition.icon ? `${definition.icon} ${named}` : named;
}

/** The markdown-it token types the reference rule reads and writes. */
const TOKEN = { inline: "inline", text: "text", html: "html_inline", image: "image", linkOpen: "link_open", linkClose: "link_close", code: "code_inline" } as const;

/** A record named in brackets, `[Type:id]`, without a link target: the shortcut form of a reference that a model writes in
 *  place of `[words](#Type:id)`. */
const BRACKETED = /\[([^[\]\s]+:[^[\]\s]+)\]/g;

/** Returns the parts of a text, each a run of its words or a record it names in brackets where `refs` declares the record's
 *  type, or undefined where the text doesn't name such a record. */
export function bracketedRefs(text: string, refs: TRefContext): Array<string | TRef> | undefined {
	const parts: Array<string | TRef> = [];
	let from = 0;
	for (const match of text.matchAll(BRACKETED)) {
		const ref = parseRefHref(`#${itemAt(match, 1)}`, refs.isType);
		if (ref?.kind !== REF_DENOTES.individual) continue;
		if (match.index > from) parts.push(text.slice(from, match.index));
		parts.push(ref);
		from = match.index + match[0].length;
	}
	if (parts.length === 0) return undefined;
	if (from < text.length) parts.push(text.slice(from));
	return parts;
}

/** Installs the reference-link rule: a reference link's `link_open … link_close` tokens, an image token whose src names a
 *  reference, or a record a text names in brackets, become one `<shu-ref>` each. A record named in brackets within another
 *  link stays as its text, so a link's text doesn't show a record's reference that opens the link's own target. */
export function refLinksPlugin(md: MarkdownIt, refs: TRefContext): void {
	md.core.ruler.push("shu_ref_links", (state) => {
		const tokenOf = (type: string, content: string) => {
			const tok = new state.Token(type, "", 0);
			tok.content = content;
			return tok;
		};
		for (const block of state.tokens) {
			if (block.type !== TOKEN.inline || !block.children) continue;
			const children = block.children;
			let withinLink = 0;
			for (let i = 0; i < children.length; i++) {
				const token = itemAt(children, i);
				if (token.type === TOKEN.linkClose) withinLink--;
				if (token.type === TOKEN.text && withinLink === 0) {
					const parts = bracketedRefs(token.content, refs);
					if (parts === undefined) continue;
					const made = parts.map((part) => (typeof part === "string" ? tokenOf(TOKEN.text, part) : tokenOf(TOKEN.html, renderRef(part))));
					children.splice(i, 1, ...made);
					i += made.length - 1;
					continue;
				}
				if (token.type === TOKEN.image) {
					const ref = parseRefHref(token.attrGet("src"), refs.isType);
					if (!ref) continue;
					const alt = token.children?.map((child) => child.content).join("") || token.content;
					children.splice(i, 1, tokenOf(TOKEN.html, renderRef(ref, alt ? displayForLinkText(alt, refs) : undefined, true)));
					continue;
				}
				if (token.type !== TOKEN.linkOpen) continue;
				const ref = parseRefHref(token.attrGet("href"), refs.isType);
				if (!ref) {
					withinLink++;
					continue;
				}
				let j = i + 1;
				let text = "";
				for (; j < children.length; j++) {
					const child = itemAt(children, j);
					if (child.type === TOKEN.linkClose) break;
					if (child.type === TOKEN.text || child.type === TOKEN.code) text += child.content;
				}
				if (j >= children.length) continue; // an unbalanced link stays as it is
				children.splice(i, j - i + 1, tokenOf(TOKEN.html, renderRef(ref, text ? displayForLinkText(text, refs) : undefined)));
			}
		}
	});
}

/** Returns the renderer `make` builds for `refs`, built at the first call for that context. */
function rendererFor(held: WeakMap<TRefContext, MarkdownIt>, refs: TRefContext, make: () => MarkdownIt): MarkdownIt {
	const found = held.get(refs);
	if (found !== undefined) return found;
	const made = make();
	refLinksPlugin(made, refs);
	held.set(refs, made);
	return made;
}

/** Stamps every markdown heading the renderer produces with its name as a link anchor in `data-heading`. Core's
 *  headingAnchor computes the anchor from the heading text, as it does for actuality's scenario headings. A prose
 *  block's "## Contents" is then reachable as `#contents`. */
export function withHeadingAnchors(md: { renderer: { rules: Record<string, unknown>; renderToken(tokens: unknown[], idx: number, options: unknown): string } }): void {
	md.renderer.rules.heading_open = (tokens: Array<{ attrSet(name: string, value: string): void }>, idx: number, options: unknown) => {
		const inline = (tokens as Array<{ type?: string; content?: string }>)[idx + 1];
		if (inline?.type === "inline" && inline.content) itemAt(tokens, idx).attrSet("data-heading", headingAnchor(inline.content));
		return md.renderer.renderToken(tokens, idx, options);
	};
}

const bodyRenderers = new WeakMap<TRefContext, MarkdownIt>();
const answerRenderers = new WeakMap<TRefContext, MarkdownIt>();
const proseRenderers = new WeakMap<TRefContext, MarkdownIt>();

/** What a sanitizer allows through for a rewritten reference: the element and its attributes. DOMPurify lowercases attribute
 *  names, so `linkTarget` is allowed as `linktarget`. */
export const refSanitizeOptions = { ADD_TAGS: ["shu-ref"], ADD_ATTR: ["kind", "linktarget", "text", "inline-image"] };

/** Renders a whole markdown body, block markdown and the inline HTML its source carries, with its references live, so a
 *  reference opens its target in a column and doesn't navigate the page to a hash the page doesn't read. Each body sink
 *  sanitizes with its own allowlist and `refSanitizeOptions`. Every heading carries its anchor, so a link reaches a
 *  heading of any record body (CA4D12). */
export const renderRefBody = (markdown: string, refs: TRefContext): string =>
	rendererFor(bodyRenderers, refs, () => {
		const md = new MarkdownIt({ html: true, linkify: true, typographer: true });
		withHeadingAnchors(md);
		return md;
	}).render(markdown);

/** Renders the text a model returns, with its references live: block markdown, without raw HTML, since a model and not
 *  actuality writes the text. Sanitized, as model output. */
export const renderRefAnswer = (markdown: string, refs: TRefContext): TSafeHtml =>
	sanitizedHtml(rendererFor(answerRenderers, refs, () => new MarkdownIt({ html: false, linkify: false, typographer: false })).render(markdown), refSanitizeOptions);

/** Renders a short text, a type's description or a step's, inline, with its references live, so a description names another
 *  type by a link. A description is a sentence, so it renders without paragraphs, headings, lists and raw HTML. Sanitized,
 *  since a description travels from the served concern catalog. */
export const renderRefProse = (text: string, refs: TRefContext): TSafeHtml =>
	sanitizedHtml(rendererFor(proseRenderers, refs, () => new MarkdownIt({ html: false, linkify: false, typographer: true })).renderInline(text), refSanitizeOptions);

/** Returns the words a short text reads as, each reference by the words that name it, for a surface that shows text alone. */
export function proseText(text: string, refs: TRefContext): string {
	return textOf(parsedHtml(renderRefProse(text, refs)).content);
}

const preBlock = (text: string): string => `<pre style="font-family:${FONT_STACK.identifier};white-space:pre-wrap;margin:0;">${esc(text)}</pre>`;

/** Returns a body's HTML by its media type: markdown with its references live, HTML as it reads, JSON indented, and any
 *  other text preformatted. Each surface that shows a `content` value renders it here. Callers sanitize with
 *  `refSanitizeOptions`. */
export function renderContentHtml(raw: string, mediaType: string, refs: TRefContext): string {
	if (mediaType === MEDIA_TYPE.markdown) return renderRefBody(raw, refs);
	if (mediaType === MEDIA_TYPE.html) return raw;
	if (isJsonMedia(mediaType)) {
		const carried = jsonCarried(raw);
		return preBlock(carried === undefined ? raw : JSON.stringify(carried, null, 2)); // a text that isn't JSON shows as it reads
	}
	return preBlock(raw);
}
