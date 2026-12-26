/**
 * The names a line states: each name a template holds in braces, such as `{who}`, which a run fills with the value it names, and a bare term that names a value: a
 * variable's name, a path into its value, or a CURIE. A brace after a backslash is text, so each text has a template that states it.
 */
import { holdsOutside, QUOTED_SPAN } from "./quoted-term.js";

/** The pattern of a text in braces. A JSON object isn't one, since it holds a quote or nothing. */
const IN_BRACES = String.raw`\{([^{}"]+)\}`;
/** A text in braces, after the backslash that states it as text where it has one. */
const BRACES = new RegExp(String.raw`(\\)?${IN_BRACES}`, "g");
/** The words that name the time a statement is proved at, written bare. */
export const VERIFICATION_TIME_TERM = "the time of verification";
/** Those words, after an ISO 8601 duration, or the name in braces of one, where the comparison allows for a period: `P14D before the time of verification`. */
export const VERIFICATION_TIME = new RegExp(`^(?:(\\S+) before )?${VERIFICATION_TIME_TERM}$`);

/** A part of a template: text as it stands, or a name a run fills, with the place of its brace. */
type TTemplatePart = { readonly text: string } | { readonly name: string; readonly at: number };

/** Whether a text in braces is a name, which a run fills: braces around any other text, such as the count of a regular expression's `\\d{3}`, are text. */
const isNameInBraces = (text: string): boolean => namesValue(text) && /[\p{L}_]/u.test(text);

/** The parts of a template, in order. */
export function templateParts(template: string): TTemplatePart[] {
	const parts: TTemplatePart[] = [];
	let read = 0;
	for (const { 0: written, 1: escaped, 2: name, index } of template.matchAll(BRACES)) {
		if (name === undefined || !isNameInBraces(name)) continue;
		parts.push({ text: template.slice(read, index) }, escaped === undefined ? { name, at: index } : { text: written.slice(1) });
		read = index + written.length;
	}
	return [...parts, { text: template.slice(read) }];
}

/** Each name in braces a run fills in a template, in order. */
export const namesInBraces = (template: string): string[] => templateParts(template).flatMap((part) => ("name" in part ? [part.name] : []));

/** The name of the variable a term references in braces, or undefined where the term isn't one name in braces. */
export const bracedName = (term: string): string | undefined => namesInBraces(term).find((name) => term === `{${name}}`);

/** The template that states `text` as it stands, with a backslash before each name in braces it holds. */
export const templateOf = (text: string): string => text.replace(new RegExp(IN_BRACES, "g"), (written, name: string) => (isNameInBraces(name) ? `\\${written}` : written));

/** The text that a template states where no run fills it: each name in braces stays, and a brace after a backslash is text. */
export const unfilledText = (template: string): string =>
	templateParts(template)
		.map((part) => ("text" in part ? part.text : `{${part.name}}`))
		.join("");

// C-DECISION: a name doesn't hold a word that the grammar reads between two parts of a line, so `variable {what} is {value}` and `given {what} as {value}` end a name at
// one place.
/** The words that end a name: those of a binding, a comparison and the connectives. */
const NOT_IN_NAMES = ["as", "is", "and", "or", "then"];
/** The pattern of a word of a name: letters, digits and underscores, with a hyphen or an apostrophe after the first, and a name in braces for any of them. */
const WORD = String.raw`(?:[\p{L}\p{N}_]|${IN_BRACES})(?:[\p{L}\p{N}_'-]|${IN_BRACES})*`;
/** The pattern of a variable's name: one word or several. */
const WORDS = `${WORD}(?: ${WORD})*`;
/** The pattern of a segment of a path, or of a CURIE's identifier that a line doesn't quote. */
const SEGMENT = String.raw`(?:[^\s.{}"]|${IN_BRACES})+`;
const NAME = new RegExp(`^${WORDS}$`, "u");
const VALUE_NAME = new RegExp(String.raw`^(?:[A-Za-z][\w-]*:(?!//)(?:${QUOTED_SPAN}|${SEGMENT})|${WORDS})(?:\.${SEGMENT})*$`, "u");

/** Whether `text` holds a word that ends a name, outside a quoted term. */
const holdsEndingWord = (text: string): boolean => NOT_IN_NAMES.some((word) => holdsOutside(` ${text} `, ` ${word} `));

/** Whether `text` is a variable's name, as a line binds one. */
export const isName = (text: string): boolean => NAME.test(text) && !holdsEndingWord(text);

/** Whether a term that isn't quoted names a value: a variable's name, a path into a value, such as `reply.author.name`, or a CURIE with the path after it. */
export const namesValue = (term: string): boolean => VALUE_NAME.test(term) && !holdsEndingWord(term);
