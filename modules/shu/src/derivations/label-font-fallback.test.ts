import { describe, expect, it } from "vitest";
import { REFERENCE_MARK_STYLE, REVOKED_SYMBOL, TASK_STATE_MARKS } from "../page/derivations/status-mark.js";
import { FALLBACK_FONT, MATH_CODE_POINTS, labelFontFallback } from "./label-font-fallback.js";

/** Whether a resolver's coverage names `point`, as troika's resolver reads it: a character for each six code points of the
 *  index, above "0", each bit a code point. */
const covers = (coverage: string, point: number): boolean => {
	const offset = point & 0xff;
	const cell = coverage.codePointAt(Math.floor(offset / 6));
	return cell !== undefined && ((cell - 48) & (1 << (offset % 6))) !== 0;
};

/** The code points of the label font as these tests state them: printable ASCII and Latin-1, and the arrow ↑. */
const LABEL_RANGES = "U+0020-00FF,U+2191";

/** Whether the index that holds `point` names `font` for it. */
const names = (font: string, point: number): boolean => {
	const start = point & ~0xff;
	const answer = labelFontFallback(`codepoint-index/plane${point >> 16}/${start.toString(16)}-${(start + 0xff).toString(16)}.json`, LABEL_RANGES);
	if (answer?.kind !== "json") throw new Error(`the resolver doesn't return the index of U+${point.toString(16)}`);
	const [, languages] = answer.body as [number, Record<string, Record<string, string>>];
	const coverage = languages[""]?.[font];
	return coverage !== undefined && covers(coverage, point);
};

describe("labelFontFallback", () => {
	it("names the math font for each symbol of DL notation and of a label's marks, and for no other code point", () => {
		expect(MATH_CODE_POINTS.filter((point) => !names(FALLBACK_FONT.math, point))).toEqual([]);
		const marks = [...Object.values(TASK_STATE_MARKS).map(({ symbol }) => symbol.glyph), REFERENCE_MARK_STYLE.symbol.glyph, REVOKED_SYMBOL.glyph].map(
			(glyph) => glyph.codePointAt(0) ?? -1,
		);
		expect(marks.filter((point) => !names(FALLBACK_FONT.math, point))).toEqual([]);
		expect(names(FALLBACK_FONT.math, 0x2260), "≠ isn't a symbol a label draws").toBe(false);
	});
	it("names the label font for the characters it covers, so the resolver writes no console line for the space after a symbol", () => {
		expect([0x20, 0x41, 0xff, 0x2191].filter((point) => !names(FALLBACK_FONT.label, point))).toEqual([]);
		expect([0x1f, 0x2192, 0x2260, 0x1f600].filter((point) => names(FALLBACK_FONT.label, point))).toEqual([]);
		expect(
			MATH_CODE_POINTS.filter((point) => names(FALLBACK_FONT.label, point)),
			"a symbol the math font draws",
		).toEqual([]);
	});
	it("returns an index without a font where neither covers a character of it, which the resolver reads as the label font", () => {
		expect(labelFontFallback("codepoint-index/plane0/4e00-4eff.json", LABEL_RANGES)).toEqual({ kind: "json", body: [1, {}] });
	});
	it("names each fallback font's one typeform, the math font with the symbols it covers, and serves each font's file", () => {
		expect(labelFontFallback("font-meta/latin.json", LABEL_RANGES)).toEqual({
			kind: "json",
			body: [1, { id: "latin", typeforms: { "sans-serif": { normal: [400] } }, ranges: "" }],
		});
		expect(labelFontFallback("font-meta/math.json", LABEL_RANGES)).toMatchObject({ kind: "json", body: [1, { id: "math", ranges: expect.stringContaining("U+2291") }] });
		expect(labelFontFallback("font-files/latin/sans-serif.normal.400.woff", LABEL_RANGES)).toEqual({ kind: "font", font: FALLBACK_FONT.label });
		expect(labelFontFallback("font-files/math/sans-serif.normal.400.woff", LABEL_RANGES)).toEqual({ kind: "font", font: FALLBACK_FONT.math });
	});
	it("returns undefined for a path the resolver doesn't request", () => {
		expect(labelFontFallback("font-meta/other.json", LABEL_RANGES)).toBeUndefined();
		expect(labelFontFallback("font-files/math/serif.normal.400.woff", LABEL_RANGES)).toBeUndefined();
		expect(labelFontFallback("../ns/context.jsonld", LABEL_RANGES)).toBeUndefined();
	});
});
