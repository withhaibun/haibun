/**
 * The sanitizer of a text's HTML (review G6), which returns `TSafeHtml`. A person, a model or the sender of a message wrote the text, so
 * the page shows its words and what it carries itself. DOMPurify removes a script and an event handler, and the rules here remove what
 * requests an address, sends what a reader types, or styles the page around the text. Every surface that shows a text renders it through
 * this one function. It is apart from `safe-html.ts`, so a view that renders the page's own markup doesn't load DOMPurify.
 */
import DOMPurify, { type Config } from "dompurify";
import { SHU_TAG } from "../../domains/elements.js";
import { markSanitized, type TSafeHtml } from "./safe-html.js";

/** The markup of a text: HTML's elements without a style sheet or a form, and the page's link component with the attributes `renderRef`
 *  writes, in lower case as DOMPurify reads them. A drawing (SVG) names addresses in many of its attributes, so it isn't part of a text. */
const TEXT_MARKUP: Config = {
	USE_PROFILES: { html: true },
	ADD_TAGS: [SHU_TAG.REF],
	ADD_ATTR: ["kind", "linktarget", "text", "inline-image"],
	// C-DECISION: the link component shows `text` as words and follows no address in it, so words such as "Re: the roof" aren't read as an address.
	ADD_URI_SAFE_ATTR: ["text"],
	FORBID_TAGS: ["style", "form"],
	FORBID_ATTR: ["action", "background", "poster", "srcset"],
	RETURN_TRUSTED_TYPE: false,
};

/** How each attribute that requests an address starts where the text carries what it names: an image as its bytes, and an anchor of the text. */
const CARRIED = { src: "data:", href: "#" } as const;

/** The properties an inline style may state, which set how the text's own words look. None requests an address or places a box over the page. */
const WORD_STYLE: ReadonlySet<string> = new Set([
	"background-color",
	"color",
	"font-family",
	"font-size",
	"font-style",
	"font-weight",
	"text-align",
	"text-decoration",
	"white-space",
]);

/** Returns the declarations of an inline style that `WORD_STYLE` lists. A browser reads a declaration's name only at the start or after a
 *  `;`, and each `;` ends a part here, so a declaration that a string, a comment or an escape hides isn't kept. */
const wordStyle = (style: string): string =>
	style
		.split(";")
		.filter((declaration) =>
			WORD_STYLE.has(
				declaration
					.slice(0, Math.max(0, declaration.indexOf(":")))
					.trim()
					.toLowerCase(),
			),
		)
		.join(";");

/** Removes from an element each address the text doesn't carry, and each part of its inline style that isn't about its words. */
function keepCarried(element: Element): void {
	for (const [name, start] of Object.entries(CARRIED)) if (element.getAttribute(name)?.startsWith(start) === false) element.removeAttribute(name);
	const style = element.getAttribute("style");
	if (style === null) return;
	const kept = wordStyle(style);
	if (kept === "") element.removeAttribute("style");
	else element.setAttribute("style", kept);
}

/** The DOMPurify of a page's texts, whose rule applies to no other use of the library. */
const texts = DOMPurify(window);
texts.addHook("afterSanitizeAttributes", keepCarried);

/** Returns a text's HTML without what `TEXT_MARKUP` and `keepCarried` remove. */
export const sanitizedHtml = (dirty: string): TSafeHtml => markSanitized(texts.sanitize(dirty, TEXT_MARKUP));
