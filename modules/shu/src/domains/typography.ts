/**
 * The type of shu's pages: the font stacks of its two roles and the sizes of its scale. The reading font sets prose, labels and
 * controls, and the identifier font sets raw identifiers, code and structured values. `SHU_TOKENS` states them as
 * `--shu-font-reading`, `--shu-font-family` and `--shu-font-xs` to `--shu-font-lg`, each size multiplied by `--shu-scale`. A document
 * outside the page, such as a record's body frame, states the tokens it reads from these values, since the page's tokens don't
 * reach it.
 */
export const FONT_STACK = {
	reading: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
	identifier: "ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

/** The font sizes of the scale, in CSS pixels at a scale of 1. */
export const FONT_PX = { xs: 10, sm: 11, md: 13, lg: 14 } as const;
