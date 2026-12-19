/**
 * Locating a quoted passage in a text, as a Web Annotation TextQuoteSelector states it: its exact words, and the words
 * before and after it that pick one occurrence where the words repeat.
 */

/** A range of a text, from `start` up to `end`. */
export type TTextRange = { readonly start: number; readonly end: number };

/** The refusal of a quote whose exact text is empty, which `indexOf` locates at the text's start. */
const EMPTY_QUOTE = "a quote's exact text is empty, so it can't locate a passage. Quote the words of the passage";

/** Returns where each occurrence of `exact` is in `text`, in their order. */
export function quoteOccurrences(text: string, exact: string): TTextRange[] {
	if (exact === "") throw new Error(EMPTY_QUOTE);
	const found: TTextRange[] = [];
	for (let start = text.indexOf(exact); start >= 0; start = text.indexOf(exact, start + 1)) found.push({ start, end: start + exact.length });
	return found;
}

/** `words` as a pattern that matches each run of whitespace in them by any run of whitespace, so a quote matches a text that breaks
 *  or spaces its words otherwise, such as a heading an extraction wrote with two spaces after its number. */
const wordsPattern = (words: string): string => literally(words).replace(/\s+/g, "\\s+");

/** `characters` as a pattern that matches them literally. */
const literally = (characters: string): string => characters.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Locate a quote within a text, honouring an optional prefix/suffix to pick the right occurrence when the quote repeats. Each run of
 *  whitespace in the quote and its context matches any run of whitespace in the text, as a TextQuoteSelector matches rendered text.
 *  Null when the quote is not present: a reader anchors against the text it holds, so a quote that doesn't appear in it isn't located
 *  there. */
export function locateQuoteOffsets(text: string, exact: string, prefix?: string, suffix?: string): TTextRange | null {
	if (exact === "") throw new Error(EMPTY_QUOTE);
	const before = prefix ? `(?<=${wordsPattern(prefix)})` : "";
	const after = suffix ? `(?=${wordsPattern(suffix)})` : "";
	const found = new RegExp(`${before}${wordsPattern(exact)}${after}`).exec(text);
	return found === null ? null : { start: found.index, end: found.index + found[0].length };
}

/** Whether an anchor quotes its Body as the Body reads now: current where the digest it states is the Body's, and stale where the
 *  Body changed after the anchor quoted it. */
export const ANCHOR_STATE = { current: "current", stale: "stale" } as const;
export type TAnchorState = (typeof ANCHOR_STATE)[keyof typeof ANCHOR_STATE];

/** Returns the state of an anchor that states `stated` as its Body's digest, where the Body's digest is `held`. */
export const anchorStateOf = (stated: string, held: string): TAnchorState => (stated === held ? ANCHOR_STATE.current : ANCHOR_STATE.stale);
