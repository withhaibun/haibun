/**
 * The responses to troika's lookup of fallback fonts, for a label character the label font lacks. troika requests from a
 * resolver the font that covers each such character: an index of a range of code points, the metadata of the font the
 * index names, and that font's file. shu's index names its math font for the symbols of DL notation and of a label's marks, which
 * the label font lacks, and its label font, which the resolver names `latin`, for the characters that font covers: troika also looks
 * up the white space that follows a symbol, and the resolver writes a line to the console for each character no font covers. It reads
 * a character that neither covers as `latin` too, so that character draws as the label font's missing glyph. The page doesn't read a
 * font service (CA3D10), and doesn't read the math font before a label holds one of its symbols.
 */
import { DL_SYMBOL } from "@haibun/core/lib/records/domains/axioms.js";
import { codePointRanges } from "./carried-label-font.js";
import { LABEL_MARK_GLYPHS } from "../page/derivations/status-mark.js";

/** The fonts the resolver names: the label font, where an index leaves a character uncovered, and the math font. */
export const FALLBACK_FONT = { label: "latin", math: "math" } as const;
type TFallbackFont = (typeof FALLBACK_FONT)[keyof typeof FALLBACK_FONT];

/** The resolver's data schema version, which it checks on every response. */
const SCHEMA_VERSION = 1;

/** The category, style and weight of each served fallback font. */
const TYPEFORM = { category: "sans-serif", style: "normal", weight: 400 } as const;

/** The code points of an index: a range of 256, which the resolver names by its first and last, in hex. */
const INDEX_SIZE = 256;
/** The bits each character of an index's coverage holds, above its base. */
const COVERAGE = { bits: 6, base: 48 } as const;

/** The symbols the math font draws in the labels: those of DL notation and of the marks a label leads with. The label font lacks them. */
const MATH_SYMBOLS: readonly string[] = [...Object.values(DL_SYMBOL), ...LABEL_MARK_GLYPHS];

/** The code points the math font covers for the labels. */
export const MATH_CODE_POINTS: readonly number[] = [...new Set(MATH_SYMBOLS)].map((symbol) => {
	const point = symbol.codePointAt(0);
	if (point === undefined) throw new Error("a label symbol is empty");
	return point;
});

/** The coverage of the code points `covers` accepts within the index that starts at `start`, as the resolver reads it: a character for
 *  each six code points, each bit a code point. Undefined where the index doesn't hold one of them. */
function indexCoverage(covers: (point: number) => boolean, start: number): string | undefined {
	const offsets = Array.from({ length: INDEX_SIZE }, (_, offset) => offset).filter((offset) => covers(start + offset));
	if (offsets.length === 0) return undefined;
	const cells = Array.from({ length: Math.ceil(INDEX_SIZE / COVERAGE.bits) }, (_, cell) =>
		offsets.filter((offset) => Math.floor(offset / COVERAGE.bits) === cell).reduce((bits, offset) => bits | (1 << (offset % COVERAGE.bits)), 0),
	);
	return String.fromCharCode(...cells.map((cell) => cell + COVERAGE.base));
}

/** The code points a font covers as a CSS `unicode-range`, which the resolver reads to keep a run of characters in one font. */
const unicodeRange = (points: readonly number[]): string => points.map((point) => `U+${point.toString(16).toUpperCase()}`).join(",");

/** What a request under the fallback address is: a code point index, a fallback font's metadata, or its file. */
type TLabelFontFallback = { kind: "json"; body: unknown } | { kind: "font"; font: TFallbackFont };

const INDEX = /^codepoint-index\/plane(\d+)\/([0-9a-f]+)-[0-9a-f]+\.json$/;
const META = /^font-meta\/(\w+)\.json$/;
const FILE = /^font-files\/(\w+)\/([\w-]+)\.(\w+)\.(\d+)\.woff$/;
const isFallbackFont = (id: string | undefined): id is TFallbackFont => Object.values(FALLBACK_FONT).some((font) => font === id);

/** Returns the response to `path`, the request's path below the fallback address, where `labelRanges`, a CSS `unicode-range`, names the
 *  code points the label font covers. Returns undefined for a path the resolver doesn't request. */
export function labelFontFallback(path: string, labelRanges: string): TLabelFontFallback | undefined {
	const index = INDEX.exec(path);
	if (index !== null) {
		const start = index[2];
		if (start === undefined) throw new Error(`the index ${path} doesn't state its first code point`);
		const ranges = codePointRanges(labelRanges);
		const covers: Record<TFallbackFont, (point: number) => boolean> = {
			math: (point) => MATH_CODE_POINTS.includes(point),
			latin: (point) => !MATH_CODE_POINTS.includes(point) && ranges.some(([first, last]) => point >= first && point <= last),
		};
		const fonts = Object.values(FALLBACK_FONT).flatMap((font) => {
			const coverage = indexCoverage(covers[font], Number.parseInt(start, 16));
			return coverage === undefined ? [] : [[font, coverage]];
		});
		// The resolver tests each language key as a pattern against the label's language; an empty pattern holds for every one.
		return { kind: "json", body: [SCHEMA_VERSION, fonts.length === 0 ? {} : { "": Object.fromEntries(fonts) }] };
	}
	const meta = META.exec(path)?.[1];
	if (isFallbackFont(meta)) {
		const typeforms = { [TYPEFORM.category]: { [TYPEFORM.style]: [TYPEFORM.weight] } };
		return { kind: "json", body: [SCHEMA_VERSION, { id: meta, typeforms, ranges: meta === FALLBACK_FONT.math ? unicodeRange(MATH_CODE_POINTS) : "" }] };
	}
	const file = FILE.exec(path);
	const font = file?.[1];
	if (file !== null && isFallbackFont(font) && file[2] === TYPEFORM.category && file[3] === TYPEFORM.style && Number(file[4]) === TYPEFORM.weight) return { kind: "font", font };
	return undefined;
}
