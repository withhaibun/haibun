import { describe, expect, it } from "vitest";
import { UNCOVERED_FLAGS, carriedLabelFont, codePointRanges, coveredText, rangeNotCodePointRefusal, symbolFonts } from "./carried-label-font.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** Four bytes of a WOFF's signature, as the label font starts. */
const WOFF_SIGNATURE = new Uint8Array([0x77, 0x4f, 0x46, 0x46]).buffer;
/** A font of symbols that draws ▶ and ✓, which the label font lacks. */
const SYMBOL_FONT = { font: new Uint8Array([0x77, 0x4f, 0x46, 0x32]).buffer, points: [0x25b6, 0x2713] };

describe("the font a report carries for its labels", () => {
	it("reads each range of a unicode-range, a single code point as a range of one", () => {
		expect(codePointRanges("U+0000-00FF, U+0131,U+FFFD")).toEqual([
			[0, 0xff],
			[0x131, 0x131],
			[0xfffd, 0xfffd],
		]);
	});

	it("refuses a range that isn't U+ and a code point", () => {
		expect(() => codePointRanges("U+0000-00FF,latin")).toThrow(rangeNotCodePointRefusal("latin"));
	});

	it("carries the font as a WOFF data URL", () => {
		expect(carriedLabelFont(WOFF_SIGNATURE, "U+0041", SYMBOL_FONT).font).toBe("data:font/woff;base64,d09GRg==");
	});

	it("replaces each character outside the ranges, a character beyond the first plane included, and keeps the rest", () => {
		const { uncovered } = carriedLabelFont(WOFF_SIGNATURE, "U+0000-00FF,U+0131,U+FFFD", SYMBOL_FONT);
		expect(coveredText("Zoë ı → 東京 😀", new RegExp(uncovered, UNCOVERED_FLAGS))).toBe("Zoë ı � �� �");
	});

	it("keeps each symbol the symbols' font draws, and draws it from that font by its index", () => {
		const { uncovered, symbols } = carriedLabelFont(WOFF_SIGNATURE, "U+0000-00FF", SYMBOL_FONT);
		const drawn = coveredText(`▶ open → ${SYMBOLS.proved.glyph}`, new RegExp(uncovered, UNCOVERED_FLAGS));
		expect(drawn).toBe(`▶ open � ${SYMBOLS.proved.glyph}`);
		expect(symbols.font).toBe("data:font/woff;base64,d09GMg==");
		expect(symbolFonts(drawn, { font: symbols.font, drawn: new RegExp(symbols.drawn, UNCOVERED_FLAGS) })).toEqual({ 0: { font: symbols.font }, 9: { font: symbols.font } });
	});
});
