/**
 * A quoted term: the text a line states between double quotes. A quote within the text is written after a backslash, and each backslash right before a quote, the
 * closing one among them, is written twice, so each text without a line break has a term that reads back as the text, whatever words or quotes the text holds. A
 * backslash before any other character stands for itself, as in "\d+". A reader also takes a quote written without a backslash where the rest of the line reads after
 * a later quote, as a line that quotes JSON states one.
 */

/** Each character that ends a line, with the escape a line writes in its place. No character of a quoted term is one, so a text that holds one has no term. */
const LINE_BREAKS = { "\n": "\\n", "\r": "\\r", "\u2028": "\\u2028", "\u2029": "\\u2029" };

/** Returns `text` with each line break as its escape, which JSON reads back as the break. A text it returns unchanged holds none. */
export const onOneLine = (text: string): string => Object.entries(LINE_BREAKS).reduce((line, [end, escaped]) => line.replaceAll(end, escaped), text);

/** The pattern of one character of a quoted term as a line writes it: a backslash with the character after it, or any other character. */
export const QUOTED_CHARACTER = String.raw`(?:\\.|(?!\\).)`;

/** The pattern of a quoted term within other text, such as a statement or JSON, which ends at the first quote that isn't written after a backslash. */
export const QUOTED_SPAN = String.raw`"(?:[^"\\]|\\.)*"`;

const QUOTED_TERM = new RegExp(`^"(${QUOTED_CHARACTER}*)"$`);
const ONE_QUOTED_TERM = new RegExp(`^${QUOTED_SPAN}$`);

/** Whether `written` is one quoted term, in which each quote within the text is written after a backslash. */
export const isQuotedTerm = (written: string): boolean => ONE_QUOTED_TERM.test(written);

/** Returns the quoted term that states `text`. */
export const quotedTerm = (text: string): string =>
	`"${text.replace(/(?<!\\)(\\*)("|$)/g, (_, backslashes: string, quote: string) => `${backslashes}${backslashes}${quote === "" ? "" : '\\"'}`)}"`;

/** Returns the text a quoted term states, from what its line writes between the quotes. */
export const quotedText = (written: string): string => written.replace(/(?<!\\)\\+(?="|$)/g, (backslashes) => backslashes.slice(Math.ceil(backslashes.length / 2)));

/** Returns the text `term` states where it is one quoted term, and undefined otherwise. */
export function textOfQuotedTerm(term: string): string | undefined {
	const written = QUOTED_TERM.exec(term)?.[1];
	return written === undefined ? undefined : quotedText(written);
}
