import { describe, expect, it } from "vitest";
import { highlightRecolor, markColors, paletteOf, type TThemeToken } from "./scene-theme.js";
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
	const surface = palette.surfaceOf();

	it("draws a chip in the scene's background, and its border and text in the theme's foreground, whatever the type's colour", () => {
		expect(surface).toBe(palette.background);
		expect([palette.sceneText, palette.borderOf(TYPE_COLOR)]).toEqual([markColors(palette, TYPE_COLOR).text, palette.sceneText]);
		expect(palette.strokeOf(TYPE_COLOR)).not.toBe(TYPE_COLOR);
	});

	it("keeps label text at 4.5:1 on its chip, its badge and the scene (WCAG 1.4.3)", () => {
		const pairs: [string, string][] = [
			[palette.sceneText, surface],
			[palette.badge.text, palette.badge.surface],
			[palette.sceneText, palette.background],
			[palette.edgeLabel, palette.background],
		];
		for (const [text, on] of pairs) expect(contrastRatio(text, on), `${theme}: ${text} on ${on}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
	});

	it("shows a mark's border, a group's box, an edge and the glow of the active node at 3:1 against the scene (WCAG 1.4.11)", () => {
		for (const part of [palette.borderOf(TYPE_COLOR), palette.strokeOf(TYPE_COLOR), palette.edgeLine, ...palette.glowRamp])
			expect(contrastRatio(part, palette.background), `${theme}: ${part}`).toBeGreaterThanOrEqual(SHAPE_CONTRAST);
	});

	it("draws edges at less contrast than the foreground", () => {
		expect(contrastRatio(palette.edgeLine, palette.background)).toBeLessThan(contrastRatio(palette.sceneText, palette.background));
	});

	it("draws a highlighted mark inverted, its fill set apart from every other mark's at 3:1 and its text at 4.5:1 on it (WCAG 1.4.1)", () => {
		const highlighted = palette.highlighted;
		if (highlighted === undefined) throw new Error(`${theme}: the monochrome palette doesn't state a highlighted mark's colours`);
		expect(contrastRatio(highlighted.fill, surface), `${theme}: a highlighted fill beside a mark's`).toBeGreaterThanOrEqual(SHAPE_CONTRAST);
		expect(contrastRatio(highlighted.text, highlighted.fill), `${theme}: a highlighted mark's text`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
	});
});

describe("a highlight's recolouring", () => {
	const base = { fill: "base", text: "base-text", outline: "base-line" };
	const lit = { fill: "lit", text: "lit-text", outline: "lit-line" };

	it("draws a mark in the highlighted colours while it is highlighted and in its own after, once for each change", () => {
		const drawn: string[] = [];
		const set = highlightRecolor(base, lit, ({ fill }) => drawn.push(fill));
		for (const on of [false, true, true, false]) set(on);
		expect(drawn).toEqual(["lit", "base"]);
	});

	it("doesn't recolour where the palette states no highlighted colours, as one in colour doesn't", () => {
		const drawn: string[] = [];
		highlightRecolor(base, paletteOf(tokenOf("light"), 13, false).highlighted, ({ fill }) => drawn.push(fill))(true);
		expect(drawn).toEqual([]);
	});
});

describe("the palette in colour", () => {
	it("draws each mark with a neutral theme interior, its type's colour on the border and badge, and group stroke in the type's colour", () => {
		const palette = paletteOf(tokenOf("light"), 13, false);
		expect([palette.surfaceOf(), palette.borderOf(TYPE_COLOR), palette.strokeOf(TYPE_COLOR)]).toEqual([palette.background, TYPE_COLOR, TYPE_COLOR]);
		expect(palette.badgeOf(TYPE_COLOR).surface).toBe(TYPE_COLOR);
	});
});

describe.each(THEMES.flatMap((theme) => [false, true].map((monochrome) => ({ theme, monochrome }))))(
	"the $theme theme's marks, monochrome $monochrome",
	({ theme, monochrome }) => {
		const palette = paletteOf(tokenOf(theme), 13, monochrome);

		it.each(TYPE_PALETTE)("keep label and badge text at 4.5:1 on their fills in the type colour %s (WCAG 1.4.3)", (typeColor) => {
			const { text, fill } = markColors(palette, typeColor);
			expect(contrastRatio(text, fill), `${text} on ${fill}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
			const badge = palette.badgeOf(typeColor);
			expect(contrastRatio(badge.text, badge.surface), `${badge.text} on ${badge.surface}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
		});
	},
);

describe("a mark's label", () => {
	it("is written in the theme's foreground on the theme's background, with the type colour on its border and badge", () => {
		const palette = paletteOf(tokenOf("dark"), 13, false);
		expect(markColors(palette, TYPE_COLOR)).toEqual({ fill: palette.background, text: palette.sceneText, outline: TYPE_COLOR });
		expect(palette.badgeOf(TYPE_COLOR).surface).toBe(TYPE_COLOR);
	});
});
