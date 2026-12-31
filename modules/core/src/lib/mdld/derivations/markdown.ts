/**
 * The mdld area's reading of a text through the one markdown parse (`markdown-parser.ts`): its tokens, whose blocks state their source
 * lines (markdown-it's `map`), and its links, each with where its source is in the block's text. The reading of a text's statements,
 * the render tree and the language server read a text through this parse, so a link means one thing wherever a text is read.
 */
import type MarkdownIt from "markdown-it";
import { markdownOf, type TMarkdownProfile } from "../../domains/markdown-parser.js";
import { itemAt } from "../../domains/item-at.js";

/** A token markdown-it reads a text as. */
export type TMdldToken = ReturnType<MarkdownIt["parse"]>[number];

/** Returns the tokens of a text in `profile`. markdown-it doesn't tokenize code fences or inline code as links. */
export const parsedText = (markdown: string, profile: TMarkdownProfile): TMdldToken[] => markdownOf(profile).parse(markdown, {});

/** Where a link is in its block's text: from its `[` to past its `)`, and its destination's source. */
export type TLinkSpan = { readonly start: number; readonly end: number; readonly destination: { readonly start: number; readonly end: number } };

/** An explicit link of a block, in document order: its text, its href, and where its source is in the block's text. */
export type TBlockLink = { readonly text: string; readonly href: string; readonly span: TLinkSpan };

const isBlank = (code: number): boolean => code === 0x20 || code === 0x09 || code === 0x0a;

/** Returns the span of the inline link `[label](destination "title")` whose `[` is at `start` of `src`, as markdown-it's link rule reads it,
 *  or undefined where no inline link starts there. */
function inlineLinkAt(md: MarkdownIt, src: string, start: number): TLinkSpan | undefined {
	const state = new md.inline.State(src, md, {}, []);
	const labelEnd = md.helpers.parseLinkLabel(state, start, true);
	if (labelEnd < 0 || src.charCodeAt(labelEnd + 1) !== 0x28) return undefined;
	let pos = labelEnd + 2;
	while (pos < src.length && isBlank(src.charCodeAt(pos))) pos++;
	const destination = md.helpers.parseLinkDestination(src, pos, src.length);
	if (!destination.ok) return undefined;
	const at = { start: pos, end: destination.pos };
	pos = destination.pos;
	while (pos < src.length && isBlank(src.charCodeAt(pos))) pos++;
	const title = md.helpers.parseLinkTitle(src, pos, src.length);
	if (title.ok && pos > at.end) pos = title.pos;
	while (pos < src.length && isBlank(src.charCodeAt(pos))) pos++;
	return src.charCodeAt(pos) === 0x29 ? { start, end: pos + 1, destination: at } : undefined;
}

/** Returns every explicit link of an inline token in document order, each with its span in the token's `content`. A link markdown-it
 *  writes for a bare address (`linkify`) or an autolink doesn't have a span of the inline form, and isn't an explicit link. */
export function blockLinks(block: TMdldToken, profile: TMarkdownProfile): TBlockLink[] {
	const md = markdownOf(profile);
	const children = block.children === null ? [] : block.children;
	const links: TBlockLink[] = [];
	let from = 0;
	for (let i = 0; i < children.length; i++) {
		const opened = itemAt(children, i);
		if (opened.type !== "link_open") continue;
		let text = "";
		let j = i + 1;
		for (; j < children.length && itemAt(children, j).type !== "link_close"; j++) {
			const child = itemAt(children, j);
			if (child.type === "text" || child.type === "code_inline") text += child.content;
		}
		const href = opened.attrGet("href");
		const written = opened.markup !== "linkify" && opened.info !== "auto";
		const span = written && href ? spanOf(md, block.content, from, href) : undefined;
		if (j < children.length && href && span !== undefined) {
			links.push({ text, href, span });
			from = span.end;
		}
		i = j;
	}
	return links;
}

/** Returns the span of the first inline link at or after `from` in `src` whose destination markdown-it reads as `href`. */
function spanOf(md: MarkdownIt, src: string, from: number, href: string): TLinkSpan | undefined {
	for (let at = src.indexOf("[", from); at !== -1; at = src.indexOf("[", at + 1)) {
		const span = inlineLinkAt(md, src, at);
		if (span !== undefined && md.normalizeLink(md.helpers.parseLinkDestination(src, span.destination.start, src.length).str) === href) return span;
	}
	return undefined;
}

/** Where each line of a block's text is: its line in the source and the column it starts at there, and where it starts in the block's text and
 *  in the source. A block's text holds each of its lines without the line's indentation and marker. */
function blockLines(markdown: string, block: TMdldToken): { line: number; column: number; at: number; source: number }[] {
	if (block.map === null) return [];
	const lines = markdown.split("\n");
	let at = 0;
	let line = block.map[0];
	let start = lines.slice(0, line).reduce((offset, text) => offset + text.length + 1, 0);
	return block.content.split("\n").map((written) => {
		const text = lines[line] ?? "";
		const column = text.indexOf(written);
		if (column === -1) throw new Error(`line ${line + 1} of the text doesn't hold what its block states`);
		const placed = { line, column, at, source: start + column };
		at += written.length + 1;
		start += text.length + 1;
		line++;
		return placed;
	});
}

/** Returns where the character `at` of a block's text is in the source that the block was parsed from. */
export function sourceOffset(markdown: string, block: TMdldToken, at: number): number {
	const line = blockLines(markdown, block).findLast((each) => each.at <= at);
	if (line === undefined) throw new Error("the block has no place in the text it was parsed from");
	return line.source + at - line.at;
}

/** Returns the explicit link at `line` and `character` of a text, both from zero, as an editor states a position, or undefined where none
 *  is there. */
export function linkAt(markdown: string, line: number, character: number): TBlockLink | undefined {
	const block = parsedText(markdown, "statements").find(({ type, map }) => type === "inline" && map !== null && line >= map[0] && line < map[1]);
	const placed = block === undefined ? undefined : blockLines(markdown, block).find((each) => each.line === line);
	if (block === undefined || placed === undefined) return undefined;
	const at = placed.at + character - placed.column;
	return blockLinks(block, "statements").find(({ span }) => at >= span.start && at < span.end);
}
