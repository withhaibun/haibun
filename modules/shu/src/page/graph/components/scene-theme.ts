/** The colours and the focus text size a graph scene draws with, read from the page's theme tokens where the scene renders. */
import { GLOW_RAMP } from "../derivations/highlight.js";
import { NODE_TEXT_COLOR } from "../derivations/layout-forces.js";
import type { TCompassColors } from "./compass.js";

/** What the scene draws with: edge labels and lines, text on a chip and on the scene, a mark's border, a type badge's surface and
 *  text, the typeface a painted mark writes in, the warm ramp a glow burns through, a focused node's edges, a disjointness, a
 *  particle, the focus text size, the compass and the scene's background. */
export type TScenePalette = {
	edgeLabel: string;
	edgeLine: string;
	chipText: string;
	sceneText: string;
	nodeBorder: string;
	badge: { surface: string; text: string };
	fontFamily: string;
	glowRamp: readonly string[];
	focusEdge: string;
	disjointEdge: string;
	particle: string;
	focusTextPx: number;
	compass: TCompassColors;
	background: string;
};

/** The palette before the scene reads its theme. */
export const INITIAL_PALETTE: TScenePalette = {
	edgeLabel: "#555555",
	edgeLine: "#888888",
	chipText: NODE_TEXT_COLOR,
	sceneText: "#e6e6e6",
	nodeBorder: "#cccccc",
	badge: { surface: "#ffffff", text: NODE_TEXT_COLOR },
	fontFamily: "sans-serif",
	glowRamp: GLOW_RAMP.dark,
	focusEdge: "#222222",
	disjointEdge: "#c00000",
	particle: "#1a6b3c",
	focusTextPx: 13,
	compass: { fg: "#e0e0e0", accent: "#4ac080", dim: "#666" },
	background: "#ffffff",
};

/** A theme colour token as `element` reads it, or `fallback` where the theme doesn't state it. */
const themeColor = (element: HTMLElement, token: string, fallback: string): string => {
	const value = getComputedStyle(element).getPropertyValue(token).trim();
	return value === "" ? fallback : value;
};

/** A theme length token in px. A custom property holds the token's text (`calc(13px * var(--shu-scale))`), which only a property
 *  that takes a length resolves, so a probe's computed font-size reads it as the page draws it. */
function themeLengthPx(element: HTMLElement, token: string): number {
	const probe = element.ownerDocument.createElement("span");
	probe.style.fontSize = `var(${token})`;
	element.append(probe);
	const px = Number.parseFloat(getComputedStyle(probe).fontSize);
	probe.remove();
	if (Number.isNaN(px)) throw new Error(`theme token ${token} doesn't resolve to a length; the shu theme styles supply it`);
	return px;
}

/** Returns the palette the live theme states where `element` renders. Text on a chip is dark on the light type colour in either
 *  theme, and a glow burns through the ramp of its surface: `--shu-invert` is the theme's own dark signal (1 in dark). */
export const scenePalette = (element: HTMLElement): TScenePalette => ({
	edgeLabel: themeColor(element, "--shu-fg-muted", INITIAL_PALETTE.edgeLabel),
	edgeLine: themeColor(element, "--shu-fg-faded", INITIAL_PALETTE.edgeLine),
	chipText: themeColor(element, "--shu-fg-on-swatch", INITIAL_PALETTE.chipText),
	sceneText: themeColor(element, "--shu-fg", INITIAL_PALETTE.sceneText),
	nodeBorder: themeColor(element, "--shu-border-strong", INITIAL_PALETTE.nodeBorder),
	// A type badge is a surface of the page beside the type-coloured chip, with the page's own text on it, so the pair contrasts in
	// either theme.
	badge: { surface: themeColor(element, "--shu-bg-elevated", INITIAL_PALETTE.badge.surface), text: themeColor(element, "--shu-fg", INITIAL_PALETTE.badge.text) },
	fontFamily: themeColor(element, "--shu-font-family", INITIAL_PALETTE.fontFamily),
	glowRamp: themeColor(element, "--shu-invert", "0") === "1" ? GLOW_RAMP.dark : GLOW_RAMP.light,
	focusEdge: themeColor(element, "--shu-fg", INITIAL_PALETTE.focusEdge),
	disjointEdge: themeColor(element, "--shu-error", INITIAL_PALETTE.disjointEdge),
	particle: themeColor(element, "--shu-accent", INITIAL_PALETTE.particle),
	focusTextPx: themeLengthPx(element, "--shu-font-md"),
	compass: {
		fg: themeColor(element, "--shu-fg", INITIAL_PALETTE.compass.fg),
		accent: themeColor(element, "--shu-accent", INITIAL_PALETTE.compass.accent),
		dim: themeColor(element, "--shu-fg-faded", INITIAL_PALETTE.compass.dim),
	},
	background: themeColor(element, "--shu-bg", INITIAL_PALETTE.background),
});
