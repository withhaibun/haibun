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

/** The delimiters of a text's quoted and backticked terms and of its JSON values, each opening one with its closing one. */
const DELIMITED: Readonly<Record<string, string>> = { '"': '"', "`": "`", "{": "}", "[": "]" };

// C-DECISION: the words of a connective are read without case and across any white space, as a step's words are read without case, and an opening bracket or backtick that nothing
// closes delimits nothing. A line would otherwise take the statement after ` AND `, or after the `[` of `serve [x and eat`, as the text of a term, and state nothing of it.
/** Whether `text` holds `words`, which are in lowercase, at the place `at`, without regard to case or to which white space separates them. */
const holdsAt = (text: string, words: string, at: number): boolean => asWords(text.slice(at, at + words.length)) === words;
const asWords = (text: string): string => text.toLowerCase().replace(/\s/g, " ");

/** Yields each place of `words` in `text` outside a quoted or a backticked term and a JSON value, reading the text no further than its caller asks. */
export function* placesOutside(text: string, words: string): Generator<number> {
	const unclosed = new Set<number>();
	let start = 0;
	for (;;) {
		const open: { closing: string; from: number }[] = [];
		for (let at = start; at < text.length; at++) {
			const char = text.charAt(at);
			const closing = open.at(-1)?.closing;
			if (closing === '"' && char === "\\") at++;
			else if (char === closing) open.pop();
			else if (closing === '"' || closing === "`") continue;
			else if (DELIMITED[char] !== undefined && !unclosed.has(at)) open.push({ closing: DELIMITED[char], from: at });
			else if (open.length === 0 && holdsAt(text, words, at)) yield at;
		}
		const opened = open.filter(({ closing }) => closing !== '"').map(({ from }) => from);
		const [first] = opened;
		if (first === undefined) return;
		for (const from of opened) unclosed.add(from);
		start = first;
	}
}

/** Whether `text` holds `words` outside a quoted or a backticked term and a JSON value. */
export const holdsOutside = (text: string, words: string): boolean => asWords(text).includes(words) && placesOutside(text, words).next().done !== true;

/** Returns the parts of `text` that each place of `words` outside a quoted or a backticked term and a JSON value separates. */
export function partsBetween(text: string, words: string): string[] {
	const places = [...placesOutside(text, words)];
	return [0, ...places.map((at) => at + words.length)].map((start, part) => text.slice(start, places[part]));
}

/** Whether the place `at` of `text` is within a quoted term. */
export const isWithinQuotes = (text: string, at: number): boolean =>
	[...text.matchAll(new RegExp(QUOTED_SPAN, "g"))].some(({ 0: span, index }) => index < at && at < index + span.length);
