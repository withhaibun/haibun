/**
 * The fonts a report carries for its labels: the label font and the font of the symbols it lacks, as data URLs, with patterns of the
 * characters each draws. A report opens from a file, where the address a site serves the fonts at doesn't resolve and troika's lookup of a
 * character the label font lacks has only its font service to read, so the report carries both fonts, draws each symbol from the symbols'
 * font, and draws any other character the label font lacks as the replacement character.
 */
import type { TCarriedLabelFont } from "../domains/hydration.js";

/** The media type of the label font, a WOFF. */
const WOFF = "font/woff";

/** One range of a CSS `unicode-range`: a code point, or a first and last code point, in hexadecimal after `U+`. */
const RANGE = /^U\+([0-9A-F]+)(?:-([0-9A-F]+))?$/i;

/** The refusal of a range of a label font's `unicode-range` that isn't a code point or a first and last code point. */
export const rangeNotCodePointRefusal = (range: string): string => `"${range}" in the label font's unicode-range isn't U+ and a code point or a first and last code point`;

/** Returns each range of `unicodeRange`, a CSS `unicode-range`, from its first code point to its last. Throws for a range that
 *  isn't a code point or a first and last code point. */
export function codePointRanges(unicodeRange: string): [number, number][] {
	return unicodeRange.split(",").map((range) => {
		const matched = RANGE.exec(range.trim());
		const first = matched?.[1];
		if (first === undefined) throw new Error(rangeNotCodePointRefusal(range));
		// A range of one code point states it alone.
		const last = matched?.[2] === undefined ? first : matched[2];
		return [Number.parseInt(first, 16), Number.parseInt(last, 16)];
	});
}

/** The flags of the pattern of the characters a carried font lacks: every match, by code point. */
export const UNCOVERED_FLAGS = "gu";

/** The replacement character, which the label font covers, for a character it lacks. */
const REPLACEMENT = "\uFFFD";

/** Returns `content` with each character `uncovered` matches as the replacement character. troika then finds every
 *  character of the text in the carried font, and doesn't read its font service for a character the font lacks. */
export const coveredText = (content: string, uncovered: RegExp): string => content.replace(uncovered, REPLACEMENT);

/** The font of the symbols a label draws that the label font lacks, as a report carries it: its bytes and the code points it draws. */
type TSymbolsFont = { font: ArrayBuffer; points: readonly number[] };

/** Returns `font` as a WOFF data URL. */
const woffDataUrl = (font: ArrayBuffer): string => `data:${WOFF};base64,${Buffer.from(font).toString("base64")}`;

/** Returns `point` as a pattern's code point escape. */
const escaped = (point: number): string => `\\u{${point.toString(16)}}`;

/** Returns the fonts a report carries: `font`, the label font, as a data URL, and the source of a pattern that matches each character
 *  outside the code points `unicodeRange` names and the points `symbols` draws, with the symbols' font as a data URL and the source of a
 *  pattern that matches each character it draws. */
export function carriedLabelFont(font: ArrayBuffer, unicodeRange: string, symbols: TSymbolsFont): TCarriedLabelFont {
	const covered = codePointRanges(unicodeRange).map(([first, last]) => `${escaped(first)}-${escaped(last)}`);
	const drawn = symbols.points.map(escaped).join("");
	return { font: woffDataUrl(font), uncovered: `[^${covered.join("")}${drawn}]`, symbols: { font: woffDataUrl(symbols.font), drawn: `[${drawn}]` } };
}

/** Returns the font of each character of `drawn` that `symbols.drawn` matches, by its index, as troika's `styleRanges` reads it, so a
 *  label draws each symbol the label font lacks from the font that holds it. */
export const symbolFonts = (drawn: string, symbols: { font: string; drawn: RegExp }): Record<number, { font: string }> =>
	Object.fromEntries([...drawn.matchAll(symbols.drawn)].map((match) => [match.index, { font: symbols.font }]));
