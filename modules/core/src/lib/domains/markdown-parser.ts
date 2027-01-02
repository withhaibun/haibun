/**
 * The one markdown parse: a text read by markdown-it in one of the profiles below. A title is read as plain text through it, so every
 * label shows the words a markdown source writes and not its markup.
 */
import MarkdownIt from "markdown-it";

/**
 * The profiles a text is read in, each a sink of its own: `statements` reads the facts a text states, so a bare URL stays prose and
 * only a written link is data; `document` renders a record's body, with the HTML its source carries and bare URLs as links; `answer`
 * renders a model's text without raw HTML, since a model writes it; `prose` renders a short description inline.
 */
export const MARKDOWN_PROFILE = {
	statements: { html: false, linkify: false, typographer: false },
	document: { html: true, linkify: true, typographer: true },
	answer: { html: false, linkify: false, typographer: false },
	// A short text keeps each line break its source writes, since a row or a description breaks a line where it means one.
	prose: { html: false, linkify: false, typographer: true, breaks: true },
} as const;
export type TMarkdownProfile = keyof typeof MARKDOWN_PROFILE;

/** The attribute a heading carries its anchor in, which a link to the heading's element reads. */
export const HEADING_ANCHOR_ATTRIBUTE = "data-heading";

/** Returns a heading's anchor for a link: lower case, with each sequence of characters other than a-z and 0-9 replaced by
 *  one hyphen, and without leading or trailing hyphens. A feature that lists its own scenarios links to them by anchor.
 *  An author writes an anchor before actuality exists. Actuality assigns block ids as its steps run, so an author can't
 *  write them in advance. */
export function headingAnchor(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

const parsers = new Map<TMarkdownProfile, MarkdownIt>();

/** Returns the markdown-it instance of `profile`, built once, with the mdld rule that stamps each heading with its anchor
 *  (`headingAnchor`), so a link reaches a heading of any text. */
export function markdownOf(profile: TMarkdownProfile): MarkdownIt {
	const held = parsers.get(profile);
	if (held !== undefined) return held;
	const md = new MarkdownIt(MARKDOWN_PROFILE[profile]);
	md.core.ruler.push("mdld_heading_anchors", (state) => {
		state.tokens.forEach((token, at) => {
			const inline = state.tokens[at + 1];
			if (token.type === "heading_open" && inline?.type === "inline" && inline.content) token.attrSet(HEADING_ANCHOR_ATTRIBUTE, headingAnchor(inline.content));
		});
	});
	parsers.set(profile, md);
	return md;
}

/** The text a parsed token writes: its own where it is text or code, a space where it breaks a line, else what its children write. */
const writtenBy = (token: ReturnType<MarkdownIt["parse"]>[number]): string => {
	if (token.type === "text" || token.type === "code_inline" || token.type === "fence" || token.type === "code_block") return token.content;
	if (token.type === "softbreak" || token.type === "hardbreak") return " ";
	return token.children === null ? "" : token.children.map(writtenBy).join("");
};

/** Returns the words that `tokens` write, with `between` between two of them. */
const wordsOf = (tokens: ReturnType<MarkdownIt["parse"]>, between: string): string => tokens.map(writtenBy).join(between).replace(/\s+/g, " ").trim();

/** Returns the words `markdown` writes, without its markup: a link reads as its text, code and emphasis as what they hold, an image as
 *  its alternative text, and each run of white space as one space. */
export const plainText = (markdown: string): string => wordsOf(markdownOf("statements").parseInline(markdown, {}), "");

/** Returns the words that a whole document writes, as `plainText` reads a line: its headings, list items and paragraphs follow each other without the marks that start them. */
export const documentText = (markdown: string): string => wordsOf(markdownOf("statements").parse(markdown, {}), " ");
