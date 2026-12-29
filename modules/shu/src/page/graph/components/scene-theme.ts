/** The colours and the focus text size a graph scene draws with, read from the page's theme tokens where the scene renders. */
import { GLOW_RAMP } from "../derivations/highlight.js";
import { NODE_TEXT_COLOR } from "../derivations/layout-forces.js";
import type { TCompassColors } from "./compass.js";

/** What the scene draws with: edge labels and lines, text on a chip and on the scene, a mark's border, a type badge's surface and
 *  text, the typeface a painted mark writes in, the ramp a glow burns through, a focused node's edges, a disjointness, a
 *  particle, the focus text size, the compass, the scene's background, a map's water, and the colours a type's marks are drawn in. */
export type TScenePalette = {
	edgeLabel: string;
	edgeLine: string;
	chipText: string;
	sceneText: string;
	nodeBorder: string;
	badge: { surface: string; text: string };
	glowRamp: readonly string[];
	focusEdge: string;
	disjointEdge: string;
	particle: string;
	focusTextPx: number;
	compass: TCompassColors;
	background: string;
	water: string;
	/** The fill of a mark, a chip, a bar or a lozenge, given its type's colour. */
	surfaceOf: (typeColor: string) => string;
	/** The border/outline colour of a mark, given its type's colour. */
	borderOf: (typeColor: string) => string;
	/** The surface and text colours of a mark's type badge, given its type's colour. */
	badgeOf: (typeColor: string) => { surface: string; text: string };
	/** The colour of a type's area, a group's box, given its type's colour. */
	strokeOf: (typeColor: string) => string;
	/** The colours a highlighted mark (the active one, a newcomer, a search's found one) is drawn in where every mark has the same colours,
	 *  so its glow alone doesn't set it apart; undefined where marks are drawn in their types' colours. */
	highlighted: TMarkColors | undefined;
};

/** A type's own colour, which a palette in colour draws its marks in. */
const typeColored = (typeColor: string): string => typeColor;

/** The palette before the scene reads its theme. */
export const INITIAL_PALETTE: TScenePalette = {
	edgeLabel: "#555555",
	edgeLine: "#888888",
	chipText: NODE_TEXT_COLOR,
	sceneText: "#e6e6e6",
	nodeBorder: "#cccccc",
	badge: { surface: "#ffffff", text: NODE_TEXT_COLOR },
	glowRamp: GLOW_RAMP.dark,
	focusEdge: "#222222",
	disjointEdge: "#c00000",
	particle: "#1a6b3c",
	focusTextPx: 13,
	compass: { fg: "#e0e0e0", accent: "#4ac080", dim: "#666" },
	background: "#ffffff",
	water: "#2848a8",
	surfaceOf: () => "#ffffff",
	borderOf: typeColored,
	badgeOf: (typeColor) => ({ surface: typeColor, text: NODE_TEXT_COLOR }),
	strokeOf: typeColored,
	highlighted: undefined,
};

/** A theme colour token as the theme states it, or `fallback` where it doesn't. The document's root declares each token and no component declares one again, so a
 *  scene reads the theme there: an element its host doesn't show, such as one whose slot is gone while the host reads, has no computed style of its own. */
const themeColor = (token: string, fallback: string): string => {
	const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
	return value === "" ? fallback : value;
};

/** A theme length token in px. A custom property holds the token's text (`calc(13px * var(--shu-scale))`), which only a property
 *  that takes a length resolves, so a probe's computed font-size reads it as the page draws it. */
function themeLengthPx(token: string): number {
	const probe = document.createElement("span");
	probe.style.fontSize = `var(${token})`;
	document.documentElement.append(probe);
	const px = Number.parseFloat(getComputedStyle(probe).fontSize);
	probe.remove();
	if (Number.isNaN(px)) throw new Error(`the theme token ${token} doesn't resolve to a length. The shu theme styles must define it.`);
	return px;
}

/** A theme colour token's value, or `fallback` where the theme doesn't state it. */
export type TThemeToken = (token: string, fallback: string) => string;

/** Returns the palette a theme's tokens state, in colour or in monochrome. Both modes draw a mark's interior in the theme's own
 *  background with the theme's foreground for text (black on white in light mode, white on black in dark mode) so labels read clearly.
 *  In colour, the node's type colour moves to its border and its type badge (with dark `--shu-fg-on-swatch` text); `--shu-invert` is
 *  the theme's own dark signal (1 in dark). In monochrome, the border is the theme's foreground, the badge uses the page's elevated
 *  surface, a group's area is the strong border colour, and a glow breathes from the faded foreground to the foreground, so a type is
 *  distinguished by its badge's text and its group, not by hue (WCAG 1.4.1). */
export const paletteOf = (token: TThemeToken, focusTextPx: number, monochrome: boolean): TScenePalette => {
	const foreground = token("--shu-fg", INITIAL_PALETTE.sceneText);
	const faded = token("--shu-fg-faded", INITIAL_PALETTE.edgeLine);
	const border = token("--shu-border-strong", INITIAL_PALETTE.nodeBorder);
	const background = token("--shu-bg", INITIAL_PALETTE.background);
	const swatchText = token("--shu-fg-on-swatch", NODE_TEXT_COLOR);
	const badgeSurface = token("--shu-bg-elevated", INITIAL_PALETTE.badge.surface);
	const neutralBadge = { surface: badgeSurface, text: foreground };
	return {
		edgeLabel: token("--shu-fg-muted", INITIAL_PALETTE.edgeLabel),
		edgeLine: faded,
		chipText: foreground,
		sceneText: foreground,
		nodeBorder: monochrome ? foreground : border,
		// Neutral badge surface and text for virtual chips (search node, count chip) that don't belong to a record type.
		badge: neutralBadge,
		glowRamp: monochrome ? [faded, foreground] : token("--shu-invert", "0") === "1" ? GLOW_RAMP.dark : GLOW_RAMP.light,
		focusEdge: foreground,
		disjointEdge: token("--shu-error", INITIAL_PALETTE.disjointEdge),
		particle: token("--shu-accent", INITIAL_PALETTE.particle),
		focusTextPx,
		compass: { fg: foreground, accent: token("--shu-accent", INITIAL_PALETTE.compass.accent), dim: faded },
		background,
		water: monochrome ? faded : token("--shu-info", INITIAL_PALETTE.water),
		surfaceOf: () => background,
		borderOf: monochrome ? () => foreground : typeColored,
		badgeOf: monochrome ? () => neutralBadge : (typeColor) => ({ surface: typeColor, text: swatchText }),
		strokeOf: monochrome ? () => border : typeColored,
		// U-DECISION: in monochrome a highlighted mark is drawn inverted, the foreground its fill and the background its text, the way a
		// selected row reads without hue (WCAG 1.4.1); its glow still breathes behind it.
		highlighted: monochrome ? { fill: foreground, text: background, outline: foreground } : undefined,
	};
};

/** Returns the palette the live theme states, in colour or in monochrome. */
export const scenePalette = (monochrome: boolean): TScenePalette => paletteOf(themeColor, themeLengthPx("--shu-font-md"), monochrome);

/** The colours a mark is drawn in: its fill, its label's text, and its outline. */
export type TMarkColors = { fill: string; text: string; outline: string };

/** Returns the colours `palette` draws a mark in, given its type's colour: the neutral theme interior for label contrast and the
 *  type's colour (or foreground in monochrome) for the border. A bar's label that runs past a short bar is outlined in the fill's
 *  colour, so it reads against the scene. */
export const markColors = (palette: TScenePalette, typeColor: string): TMarkColors => ({
	fill: palette.surfaceOf(typeColor),
	text: palette.chipText,
	outline: palette.borderOf(typeColor),
});

/** Returns the call that draws a mark in `highlighted` while it is highlighted and in `base` otherwise, recolouring only as that changes; a
 *  call that changes nothing where the palette states no highlighted colours. Every kind of mark highlights through it. */
export function highlightRecolor(base: TMarkColors, highlighted: TMarkColors | undefined, recolor: (colors: TMarkColors) => void): (on: boolean) => void {
	if (highlighted === undefined) return () => undefined;
	let lit = false;
	return (on) => {
		if (on === lit) return;
		lit = on;
		recolor(on ? highlighted : base);
	};
}
