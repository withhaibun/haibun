/**
 * A text's markdown as the page renders it: the mdld area's render (`@haibun/core/lib/mdld/derivations/render-tree.js`) with each link
 * node rendered as the page's one link component, `<shu-ref>`, and a body by its media type. Each returns safe HTML, sanitized or escaped
 * here, so a surface shows it as it is. The page loads it with the views that render a text's markdown, apart from the references and
 * escaping every view reads (`markdown.ts`).
 */
import { isJsonMedia, MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { termPage } from "@haibun/core/lib/domains/vocabularies.js";
import { jsonCarried } from "@haibun/core/lib/domains/json-text.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { LINK_TARGET, typedText } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { relinkedText, renderedText, type TLinkNode } from "@haibun/core/lib/mdld/derivations/render-tree.js";
import { storedHref } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import type { TDocumentLocation } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import type { TMarkdownProfile } from "@haibun/core/lib/domains/markdown-parser.js";
import { externalOf, renderRef, textOf, type TRef, type TRefContext } from "./markdown.js";
import type { TCopied } from "../ports.js";
import { parsedHtml, safeMarkup, type TSafeHtml } from "./safe-html.js";
import { sanitizedHtml } from "./sanitized-html.js";
import { FONT_STACK } from "../../domains/typography.js";

/** Returns the words a link node shows, or undefined for a node without text, which shows the reference's own. A typed link shows its link
 *  text, and one without link text (`[:cites](…)`) the relation's declared display name and icon. */
function displayOf({ text, bracketed }: TLinkNode, refs: TRefContext): string | undefined {
	if (text === "") return undefined;
	const typed = bracketed ? undefined : typedText(text);
	if (typed === undefined) return text;
	if (typed.linkText !== undefined) return typed.linkText;
	const { rel } = typed;
	const definition = refs.propertyDefinition(rel);
	if (!definition) return text;
	const named = definition.label ?? rel;
	return definition.icon ? `${definition.icon} ${named}` : named;
}

/** Returns the reference a link node opens: a record with its part, a type, an element of the text, an address outside the store, which for a vocabulary's term is the page that explains it, or a link that opens nothing. */
function refOfNode({ resolved }: TLinkNode): TRef {
	if (resolved.kind === LINK_TARGET.record)
		return { kind: REF_DENOTES.individual, target: { ...resolved.address, ...(resolved.anchor === undefined ? {} : { selector: resolved.anchor }) } };
	if (resolved.kind === LINK_TARGET.type) return { kind: REF_DENOTES.type, target: { domain: resolved.persistedAs } };
	if (resolved.kind === LINK_TARGET.element) return { kind: LINK_TARGET.element, target: { id: resolved.id } };
	if (resolved.kind === LINK_TARGET.external) return { kind: LINK_TARGET.external, target: { href: termPage(resolved.href) } };
	return { kind: LINK_TARGET.unresolved, target: { href: resolved.href, reason: resolved.reason } };
}

/** Returns the `<shu-ref>` markup of a link node, its text as `displayOf` reads it. */
const linkMarkup = (node: TLinkNode, refs: TRefContext): string => renderRef(refOfNode(node), displayOf(node, refs), node.image);

/** Returns a text rendered in `profile` with each link as a `<shu-ref>`, read as the document at `document` where it is one, and sanitized. */
const renderedWithRefs = (markdown: string, profile: TMarkdownProfile, refs: TRefContext, document?: TDocumentLocation): TSafeHtml =>
	sanitizedHtml(renderedText(markdown, profile, { vocab: refs, ...(document === undefined ? {} : { document }), link: (node) => linkMarkup(node, refs) }));

/** Renders a whole markdown body, block markdown and the inline HTML its source carries, with each link a `<shu-ref>`, so a link opens
 *  its target in a column. A body read from a document resolves its paths from the document's path. Every heading carries its anchor, so a
 *  link reaches a heading of any record body (CA4D12). */
export const renderRefBody = (markdown: string, refs: TRefContext, document?: TDocumentLocation): TSafeHtml => renderedWithRefs(markdown, "document", refs, document);

/** Renders the text a model returns, with its links live: block markdown, without raw HTML, since a model and not actuality writes the text. */
export const renderRefAnswer = (markdown: string, refs: TRefContext): TSafeHtml => renderedWithRefs(markdown, "answer", refs);

/** Renders a short text, a type's description or a step's, inline, with its links live, so a description names another type by a link. */
export const renderRefProse = (text: string, refs: TRefContext): TSafeHtml => renderedWithRefs(text, "prose", refs);

/** Returns the words a short text reads as, each reference by the words that name it, for a surface that shows text alone. */
export function proseText(text: string, refs: TRefContext): string {
	return textOf(parsedHtml(renderRefProse(text, refs)).content);
}

const preBlock = (text: string): TSafeHtml => safeMarkup`<pre style="font-family:${FONT_STACK.identifier};white-space:pre-wrap;margin:0;">${text}</pre>`;

/** Returns a body's HTML by its media type: markdown with its links live, read as the document at `document` where the body is one,
 *  HTML sanitized, JSON indented, and any other text preformatted. Each surface that shows a `content` value renders it here. */
export function renderContentHtml(raw: string, mediaType: string, refs: TRefContext, document?: TDocumentLocation): TSafeHtml {
	if (mediaType === MEDIA_TYPE.markdown) return renderRefBody(raw, refs, document);
	if (mediaType === MEDIA_TYPE.html) return sanitizedHtml(raw);
	if (isJsonMedia(mediaType)) {
		const carried = jsonCarried(raw);
		return preBlock(carried === undefined ? raw : JSON.stringify(carried, null, 2)); // a text that isn't JSON shows as it reads
	}
	return preBlock(raw);
}

/** Returns text as a fenced code block, whose fence is longer than each run of backticks the text holds (CommonMark 0.31.2 §4.5). */
function fencedText(text: string): string {
	const longest = (text.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 2);
	const fence = "`".repeat(longest + 1);
	return `${fence}\n${text.trimEnd()}\n${fence}`;
}

/** A record as a copy states it: its name, the address that opens its view, its fields, each with whether its declared media is markdown, and its
 *  text in the format its `alternate` link reads, where it states one. */
export type TRecordCopy = {
	readonly name: string;
	readonly address: string;
	readonly fields: ReadonlyArray<{ readonly field: string; readonly value: string; readonly markdown: boolean }>;
	readonly alternate?: { readonly mediaType: string; readonly text: string };
};

/** Returns a copy of a record as markdown and as its HTML, both from the mdld render tree: its name linked to its address, each field, and
 *  each markdown field's text with each link to the address that opens what it denotes (`hrefOf`), so the copy reads as the view shows it
 *  and its links open where it is pasted, each written by the caller's link markup. A link that opens no view keeps the href the text stores. */
export function recordCopied(
	{ name, address, fields, alternate }: TRecordCopy,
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
	const written = alternate === undefined ? [] : [`## ${alternate.mediaType}\n\n${fencedText(alternate.text)}`];
	const text = [`# [${name}](${address})`, ...fields.map(({ field, value, markdown }) => (markdown ? `## ${field}\n\n${linked(value)}` : `- ${field}: ${value}`)), ...written].join(
		"\n\n",
	);
	const html = renderedText(text, "document", { vocab: refs, link: ({ resolved, text: words }) => linkMarkup(externalOf(refOfNode({ resolved, text: words })), words) });
	return { text: `${text}\n`, html };
}
