/**
 * The theme sheet's colour tokens as a test reads them: each theme's block of SHU_TOKENS, its hex colours by name, and the
 * contrast ratio of two colours as WCAG 2.2 defines it (https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio).
 */
import { SHU_TOKENS } from "./styles.js";

/** The themes the sheet states, light first, as the page takes it by default. */
export const THEMES = ["light", "dark"] as const;
export type TTheme = (typeof THEMES)[number];

/** Where each theme's block of tokens stands in the sheet. */
const THEME_BLOCK: Record<TTheme, RegExp> = { light: /:host, :root\s*\{([^}]+)\}/, dark: /:root\[data-theme="dark"\]\s*\{([^}]+)\}/ };

/** Returns the text of `theme`'s block of tokens. */
export function themeBlock(theme: TTheme): string {
	const block = SHU_TOKENS.match(THEME_BLOCK[theme])?.[1];
	if (block === undefined) throw new Error(`The token sheet doesn't declare the ${theme} palette`);
	return block;
}

/** Returns the hex colour tokens `block` states, by name without the `--shu-` prefix. */
export const hexTokens = (block: string): Map<string, string> =>
	new Map([...block.matchAll(/--shu-([\w-]+):\s*(#[\da-f]{6});/gi)].map(([, name, value]) => [String(name), String(value)]));

/** Returns the relative luminance of a `#rrggbb` colour. */
const luminance = (hex: string): number =>
	[0.2126, 0.7152, 0.0722].reduce((total, weight, index) => {
		const channel = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
		return total + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
	}, 0);

/** Returns the contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(one: string, other: string): number {
	const [a, b] = [luminance(one), luminance(other)];
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
