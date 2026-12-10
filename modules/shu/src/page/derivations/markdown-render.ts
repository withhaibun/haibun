/**
 * A text's markdown as the page renders it: the mdld area's render (`@haibun/core/lib/mdld/derivations/render-tree.js`) with each link
 * node rendered as the page's one link component, `<shu-ref>`, a body by its media type, and the sanitizing options of each sink. The
 * page loads it with the views that render a text's markdown, apart from the references and escaping every view reads (`markdown.ts`).
 */
import { isJsonMedia, MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { jsonCarried } from "@haibun/core/lib/domains/json-text.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { LINK_TARGET, typedText } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { relinkedText, renderedText, type TLinkNode } from "@haibun/core/lib/mdld/derivations/render-tree.js";
import { storedHref } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import type { TDocumentLocation } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import type { TMarkdownProfile } from "@haibun/core/lib/mdld/derivations/markdown.js";
import { externalOf, renderRef, textOf, type TRef, type TRefContext } from "./markdown.js";
import type { TCopied } from "../ports.js";
import { parsedHtml, type TSafeHtml } from "./safe-html.js";
import { sanitizedHtml, sanitizedInlineHtml } from "./sanitized-html.js";
import { FONT_STACK } from "../../domains/typography.js";

/** A typed link renders its link text. A typed link without link text (`[:cites](…)`) renders the relation's declared
 *  display name and icon. */
function displayForLinkText(text: string, refs: TRefContext): string {
	const typed = typedText(text);
	if (typed === undefined) return text;
	if (typed.linkText !== undefined) return typed.linkText;
	const { rel } = typed;
	const definition = refs.propertyDefinition(rel);
	if (!definition) return text;
	const named = definition.label ?? rel;
	return definition.icon ? `${definition.icon} ${named}` : named;
}

/** Returns the reference a link node opens: a record with its part, a type, an element of the text, an address outside the store, or a link that opens nothing. */
function refOfNode({ resolved }: TLinkNode): TRef {
	if (resolved.kind === LINK_TARGET.record)
		return { kind: REF_DENOTES.individual, target: { ...resolved.address, ...(resolved.anchor === undefined ? {} : { selector: resolved.anchor }) } };
	if (resolved.kind === LINK_TARGET.type) return { kind: REF_DENOTES.type, target: { domain: resolved.persistedAs } };
	if (resolved.kind === LINK_TARGET.element) return { kind: LINK_TARGET.element, target: { id: resolved.id } };
	if (resolved.kind === LINK_TARGET.external) return { kind: LINK_TARGET.external, target: { href: resolved.href } };
	return { kind: LINK_TARGET.unresolved, target: { href: resolved.href, reason: resolved.reason } };
}

/** Returns the `<shu-ref>` markup of a link node, its text as `displayForLinkText` reads it. */
const linkMarkup = (node: TLinkNode, refs: TRefContext): string => renderRef(refOfNode(node), node.text === "" ? undefined : displayForLinkText(node.text, refs), node.image);

/** Returns a text rendered in `profile` with each link as a `<shu-ref>`, read as the document at `document` where it is one. */
const renderedWithRefs = (markdown: string, profile: TMarkdownProfile, refs: TRefContext, document?: TDocumentLocation): string =>
	renderedText(markdown, profile, { vocab: refs, ...(document === undefined ? {} : { document }), link: (node) => linkMarkup(node, refs) });

/** What a sanitizer allows through for a rewritten reference: the element and its attributes. DOMPurify lowercases attribute
 *  names, so `linkTarget` is allowed as `linktarget`. */
export const refSanitizeOptions = { ADD_TAGS: ["shu-ref"], ADD_ATTR: ["kind", "linktarget", "text", "inline-image"] };

/** The ref sanitize allowlist plus inline style, which a body's HTML and the annotation gutter's highlight spans carry. */
const STYLED_REF_SANITIZE = { ...refSanitizeOptions, ADD_ATTR: ["style", ...refSanitizeOptions.ADD_ATTR] };

/** A body's inline HTML, sanitized with its references' attributes and without a remote load. */
export const sanitizeInlineBody = (dirty: string): TSafeHtml => sanitizedInlineHtml(dirty, STYLED_REF_SANITIZE);

/** Renders a whole markdown body, block markdown and the inline HTML its source carries, with each link a `<shu-ref>`, so a link opens
 *  its target in a column. A body read from a document resolves its paths from the document's path. Each body sink sanitizes with its own
 *  allowlist and `refSanitizeOptions`. Every heading carries its anchor, so a link reaches a heading of any record body (CA4D12). */
export const renderRefBody = (markdown: string, refs: TRefContext, document?: TDocumentLocation): string => renderedWithRefs(markdown, "document", refs, document);

/** Renders the text a model returns, with its links live: block markdown, without raw HTML, since a model and not actuality writes the
 *  text. Sanitized, as model output. */
export const renderRefAnswer = (markdown: string, refs: TRefContext): TSafeHtml => sanitizedHtml(renderedWithRefs(markdown, "answer", refs), refSanitizeOptions);

/** Renders a short text, a type's description or a step's, inline, with its links live, so a description names another type by a link.
 *  Sanitized, since a description travels from the served concern catalog. */
export const renderRefProse = (text: string, refs: TRefContext): TSafeHtml => sanitizedHtml(renderedWithRefs(text, "prose", refs), refSanitizeOptions);

/** Returns the words a short text reads as, each reference by the words that name it, for a surface that shows text alone. */
export function proseText(text: string, refs: TRefContext): string {
	return textOf(parsedHtml(renderRefProse(text, refs)).content);
}

const preBlock = (text: string): string => `<pre style="font-family:${FONT_STACK.identifier};white-space:pre-wrap;margin:0;">${esc(text)}</pre>`;

/** Returns a body's HTML by its media type: markdown with its links live, read as the document at `document` where the body is one,
 *  HTML as it reads, JSON indented, and any other text preformatted. Each surface that shows a `content` value renders it here. Callers
 *  sanitize with `refSanitizeOptions`. */
export function renderContentHtml(raw: string, mediaType: string, refs: TRefContext, document?: TDocumentLocation): string {
	if (mediaType === MEDIA_TYPE.markdown) return renderRefBody(raw, refs, document);
	if (mediaType === MEDIA_TYPE.html) return raw;
	if (isJsonMedia(mediaType)) {
		const carried = jsonCarried(raw);
		return preBlock(carried === undefined ? raw : JSON.stringify(carried, null, 2)); // a text that isn't JSON shows as it reads
	}
	return preBlock(raw);
}

/** A record as a copy states it: its name, the address that opens its view, and its fields, each with whether its declared media is markdown. */
export type TRecordCopy = {
	readonly name: string;
	readonly address: string;
	readonly fields: ReadonlyArray<{ readonly field: string; readonly value: string; readonly markdown: boolean }>;
};

/** Returns a copy of a record as markdown and as its HTML, both from the mdld render tree: its name linked to its address, each field, and
 *  each markdown field's text with each link to the address that opens what it denotes (`hrefOf`), so the copy reads as the view shows it
 *  and its links open where it is pasted, each written by the caller's link markup. A link that opens no view keeps the href the text stores. */
export function recordCopied(
	{ name, address, fields }: TRecordCopy,
	refs: TRefContext,
	hrefOf: (ref: TRef) => string | undefined,
	linkMarkup: (href: string | undefined, text: string) => string,
	document?: TDocumentLocation,
): TCopied {
	const addressOf = (resolved: TLinkNode["resolved"]): string => {
		const ref = refOfNode({ resolved, text: "" });
		return externalOf(ref) ?? hrefOf(ref) ?? storedHref(resolved);
	};
	const linked = (value: string): string => relinkedText(value, "document", { vocab: refs, ...(document === undefined ? {} : { document }) }, addressOf);
	const text = [`# [${name}](${address})`, ...fields.map(({ field, value, markdown }) => (markdown ? `## ${field}\n\n${linked(value)}` : `- ${field}: ${value}`))].join("\n\n");
	const html = renderedText(text, "document", { vocab: refs, link: ({ resolved, text: words }) => linkMarkup(externalOf(refOfNode({ resolved, text: words })), words) });
	return { text: `${text}\n`, html };
}
