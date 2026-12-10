import { describe, expect, it } from "vitest";
import { markColors, paletteOf, type TThemeToken } from "./scene-theme.js";
import { TYPE_PALETTE } from "../derivations/type-colors.js";
import { THEMES, contrastRatio, hexTokens, themeBlock, type TTheme } from "../../components/theme-tokens.test-fake.js";

/** WCAG 2.2's minimum contrast of text (1.4.3) and of a part of a graphic that shows its shape (1.4.11). */
const TEXT_CONTRAST = 4.5;
const SHAPE_CONTRAST = 3;
/** A type colour a palette in monochrome doesn't draw. */
const TYPE_COLOR = "#ffd6a5";

/** Reads `theme`'s tokens as the cascade applies them: the dark block over the light one, which states every token. */
const tokenOf = (theme: TTheme): TThemeToken => {
	const tokens = new Map([...hexTokens(themeBlock("light")), ...hexTokens(themeBlock(theme))]);
	return (token, fallback) => tokens.get(token.replace(/^--shu-/, "")) ?? fallback;
};

describe.each(THEMES)("the %s theme's palette in monochrome", (theme) => {
	const palette = paletteOf(tokenOf(theme), 13, true);
	const surface = palette.surfaceOf(TYPE_COLOR);

	it("draws a chip in the scene's background, and its border and text in the theme's foreground, whatever the type's colour", () => {
		expect(surface).toBe(palette.background);
		expect([palette.chipText, palette.nodeBorder]).toEqual([palette.sceneText, palette.sceneText]);
		expect(palette.strokeOf(TYPE_COLOR)).not.toBe(TYPE_COLOR);
	});

	it("keeps label text at 4.5:1 on its chip, its badge and the scene (WCAG 1.4.3)", () => {
		const pairs: [string, string][] = [
			[palette.chipText, surface],
			[palette.badge.text, palette.badge.surface],
			[palette.sceneText, palette.background],
			[palette.edgeLabel, palette.background],
		];
		for (const [text, on] of pairs) expect(contrastRatio(text, on), `${theme}: ${text} on ${on}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
	});

	it("shows a mark's border, a group's box, an edge and the glow of the active node at 3:1 against the scene (WCAG 1.4.11)", () => {
		for (const part of [palette.nodeBorder, palette.strokeOf(TYPE_COLOR), palette.edgeLine, ...palette.glowRamp])
			expect(contrastRatio(part, palette.background), `${theme}: ${part}`).toBeGreaterThanOrEqual(SHAPE_CONTRAST);
	});

	it("draws edges at less contrast than the foreground", () => {
		expect(contrastRatio(palette.edgeLine, palette.background)).toBeLessThan(contrastRatio(palette.sceneText, palette.background));
	});
});

describe("the palette in colour", () => {
	it("draws each mark in its type's colour", () => {
		const palette = paletteOf(tokenOf("light"), 13, false);
		expect([palette.surfaceOf(TYPE_COLOR), palette.strokeOf(TYPE_COLOR)]).toEqual([TYPE_COLOR, TYPE_COLOR]);
	});
});

/** The marks whose label text the contrast check reads: a chip writes on its fill, and a bar on a plate inside the bar, whole or cut to
 *  the bar with an ellipsis in the same colour. */
const LABELLED_KINDS = ["chip", "box"] as const;

describe.each(THEMES.flatMap((theme) => [false, true].flatMap((monochrome) => LABELLED_KINDS.map((kind) => ({ theme, monochrome, kind })))))(
	"the $theme theme's $kind marks, monochrome $monochrome",
	({ theme, monochrome, kind }) => {
		const palette = paletteOf(tokenOf(theme), 13, monochrome);

		it.each(TYPE_PALETTE)("keep label text at 4.5:1 on its plate in the type colour %s (WCAG 1.4.3)", (typeColor) => {
			const { text, plate } = markColors(palette, typeColor, kind);
			expect(contrastRatio(text, plate), `${text} on ${plate}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
		});
	},
);

describe("a bar's label", () => {
	it("stands on a plate in the scene's background, written in the scene's text colour, over a fill in its type's colour", () => {
		const palette = paletteOf(tokenOf("dark"), 13, false);
		expect(markColors(palette, TYPE_COLOR, "box")).toEqual({ fill: TYPE_COLOR, plate: palette.background, text: palette.sceneText, outline: palette.nodeBorder });
	});
});
