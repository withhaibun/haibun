/**
 * A text rendered through the area's one parse, with each link a typed link node: what its href denotes (`resolvedLink`) and its text. The area doesn't write a link's markup: the caller's one link component renders each node, so
 * every link of every text a surface renders opens what it denotes the same way, and no rendered text carries an href the area wrote.
 * A link written `[text](href)`, an address markdown-it links (`linkify`), an image and a record a text names in brackets (`[Type:id]`, the
 * form a model writes) are each one node. An image renders as an image where the text carries its bytes or its source names a record or a
 * type. Any other image is a link to its source, so showing a text requests no address the text names.
 */
import { itemAt } from "../../domains/item-at.js";
import { LINK_TARGET, type TResolvedLink } from "../domains/typed-links.js";
import { blockLinks, parsedText, type TMdldToken } from "./markdown.js";
import { markdownOf, type TMarkdownProfile } from "../../domains/markdown-parser.js";
import { resolvedLink, type TDocumentLocation, type TLinkLocator } from "./link-resolution.js";

/** A link of a rendered text: what it denotes, its text as written, which a typed text writes as words, a colon and a rel, whether
 *  it is an image whose source names a record, and whether its text is a record's name in brackets, which isn't a typed text. */
export type TLinkNode = { readonly resolved: TResolvedLink; readonly text: string; readonly image?: true; readonly bracketed?: true };

/** The markup the caller's link component writes for a node. */
export type TLinkRender = (node: TLinkNode) => string;

/** What a render reads: the vocabulary a link resolves against, the document the text was read from where it is one, and the caller's
 *  link component. */
export type TRenderContext = { readonly vocab: TLinkLocator; readonly document?: TDocumentLocation; readonly link: TLinkRender };

/** The token a link becomes, which the link rule renders through the context's link component. */
const LINK_NODE = "mdld_link";
/** How the source of an image starts where the text carries the image's bytes (RFC 2397). */
const CARRIED_IMAGE = "data:";
/** A record named in brackets, `[Type:id]`, without a link target. A type holds no colon, so a bracket is read once, whatever it holds. */
const BRACKETED = /\[(([^[\]\s:]+):[^[\]\s]+)\]/g;

/** The environment a render passes to markdown-it's rules. */
type TRenderEnv = { readonly mdld: TRenderContext };
const isRenderEnv = (env: unknown): env is TRenderEnv => typeof env === "object" && env !== null && "mdld" in env;

/** What a rule reads of a parse: the token it makes, and how the parser writes a link's destination. */
type TParse = { Token: new (type: string, tag: string, nesting: -1 | 0 | 1) => TMdldToken; md: { normalizeLink(destination: string): string } };

/** Returns a node token for `node`. */
function nodeToken(state: TParse, node: TLinkNode): TMdldToken {
	const token = new state.Token(LINK_NODE, "", 0);
	token.meta = node;
	return token;
}

// C-DECISION: a name in brackets is read as the destination of a markdown link is, which writes a lone % as %25, so `[Note:50%]` and
// `[a note](#Note:50%)` name the same record.
/** Returns the parts of a text, each a run of its words or a node for a record it names in brackets, or undefined where it names none. A
 *  name of a type's record that can't be read is a node of a link that opens nothing. */
function bracketed(state: TParse, text: string, context: TRenderContext): Array<string | TLinkNode> | undefined {
	const parts: Array<string | TLinkNode> = [];
	let from = 0;
	for (const match of text.matchAll(BRACKETED)) {
		if (!context.vocab.isType(itemAt(match, 2))) continue;
		const resolved = resolvedLink(state.md.normalizeLink(`#${itemAt(match, 1)}`), context.vocab);
		if (resolved.kind === LINK_TARGET.element) continue;
		if (match.index > from) parts.push(text.slice(from, match.index));
		parts.push({ resolved, text: itemAt(match, 1), bracketed: true });
		from = match.index + match[0].length;
	}
	if (parts.length === 0) return undefined;
	if (from < text.length) parts.push(text.slice(from));
	return parts;
}

/** Replaces each link of an inline token's children with a node token. */
function nodesOf(state: TParse, children: TMdldToken[], context: TRenderContext): void {
	for (let i = 0; i < children.length; i++) {
		const token = itemAt(children, i);
		if (token.type === "text") {
			const parts = bracketed(state, token.content, context);
			if (parts === undefined) continue;
			const made = parts.map((part) => {
				if (typeof part !== "string") return nodeToken(state, part);
				const text = new state.Token("text", "", 0);
				text.content = part;
				return text;
			});
			children.splice(i, 1, ...made);
			i += made.length - 1;
		} else if (token.type === "image") {
			const source = token.attrGet("src") ?? "";
			if (source.startsWith(CARRIED_IMAGE)) continue;
			const resolved = resolvedLink(source, context.vocab, context.document);
			const text = token.children?.map((child) => child.content).join("") || token.content;
			const held = resolved.kind === LINK_TARGET.record || resolved.kind === LINK_TARGET.type;
			children.splice(i, 1, nodeToken(state, { resolved, text, ...(held ? { image: true } : {}) }));
		} else if (token.type === "link_open") {
			let j = i + 1;
			let text = "";
			for (; j < children.length && itemAt(children, j).type !== "link_close"; j++) {
				const child = itemAt(children, j);
				if (child.type === "text" || child.type === "code_inline") text += child.content;
			}
			if (j >= children.length) continue;
			const href = token.attrGet("href") ?? "";
			children.splice(i, j - i + 1, nodeToken(state, { resolved: resolvedLink(href, context.vocab, context.document), text }));
		}
	}
}

/** The profiles whose instance holds the link rule, which is installed once each. */
const withLinkRule = new Set<TMarkdownProfile>();

/** Returns the instance of `profile` with the rule that makes each link a node and the renderer rule that renders a node through the
 *  render's link component. A parse without a render's environment, as the statements' is, keeps its links. */
function rendererOf(profile: TMarkdownProfile) {
	const md = markdownOf(profile);
	if (withLinkRule.has(profile)) return md;
	md.core.ruler.push("mdld_link_nodes", (state) => {
		if (!isRenderEnv(state.env)) return;
		for (const block of state.tokens) if (block.type === "inline" && block.children !== null) nodesOf(state, block.children, state.env.mdld);
	});
	md.renderer.rules[LINK_NODE] = (tokens, at, _options, env: unknown) => {
		if (!isRenderEnv(env)) throw new Error("a link node can be rendered only when the render is given a link component");
		return env.mdld.link(itemAt(tokens, at).meta as TLinkNode);
	};
	withLinkRule.add(profile);
	return md;
}

/** Returns a text rendered in `profile`, each link through the context's link component. A `prose` text renders inline. The caller
 *  sanitizes the result by its sink. */
export function renderedText(markdown: string, profile: TMarkdownProfile, context: TRenderContext): string {
	const md = rendererOf(profile);
	const env: TRenderEnv = { mdld: context };
	return profile === "prose" ? md.renderInline(markdown, env) : md.render(markdown, env);
}

/** Returns `markdown` with each explicit link's destination replaced by the href `hrefOf` gives for what the link denotes, as the area's
 *  one parse and resolver read it, so a copy of a stored text links what the text names where the copy is read. The rest of the text,
 *  each link's words among it, stays as written. */
export function relinkedText(markdown: string, profile: TMarkdownProfile, context: Omit<TRenderContext, "link">, hrefOf: (resolved: TResolvedLink) => string): string {
	let relinked = "";
	let from = 0;
	for (const block of parsedText(markdown, profile)) {
		const links = block.type === "inline" ? blockLinks(block, profile) : [];
		const at = links.length === 0 ? -1 : markdown.indexOf(block.content, from);
		if (at === -1) continue;
		const content = links.reduceRight(
			(text, { href, span }) => `${text.slice(0, span.destination.start)}${hrefOf(resolvedLink(href, context.vocab, context.document))}${text.slice(span.destination.end)}`,
			block.content,
		);
		relinked += `${markdown.slice(from, at)}${content}`;
		from = at + block.content.length;
	}
	return `${relinked}${markdown.slice(from)}`;
}
