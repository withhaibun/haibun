/**
 * The states a chip is in and the mark each reads by, declared once as data: the chip component (page/components/chip.ts) renders its symbols,
 * accessible state and styles from this table, so a change of a state's mark is an edit here rather than to a template.
 */
import type { TAriaPart } from "./aria.js";

/** The states a chip is in. A chip is drawn or hidden, and may also be selected, opened and narrowed. */
export const CHIP_STATE = { drawn: "drawn", hidden: "hidden", selected: "selected", opened: "opened", narrowed: "narrowed" } as const;
export type TChipState = (typeof CHIP_STATE)[keyof typeof CHIP_STATE];

/** How a state reads: the symbol the chip shows before its label, the style its border, weight and text take, the accessible part that
 *  states it on the chip's body (a drawn chip states it by its box, a native checkbox, and a narrowed one by the description of its count),
 *  and what the state means, which a reader reads as the symbol's title. */
export type TStateMark = { symbol?: string; style: string; part?: TAriaPart; means: string };

/** Each state's mark. The style is a declaration list: a swatch fills a chip in colour, and every mark is drawn on top of the fill. */
export const CHIP_STATES: Record<TChipState, TStateMark> = {
	[CHIP_STATE.drawn]: { style: "", means: "drawn: the box is ticked" },
	[CHIP_STATE.hidden]: { style: "text-decoration: line-through; opacity: 0.75;", means: "not drawn: the box is clear and the label is struck through" },
	[CHIP_STATE.selected]: {
		symbol: "●",
		style: "font-weight: 700; border-width: calc(2 * var(--shu-border-w)); border-color: var(--shu-fg);",
		part: "current",
		means: "selected: the type of the record the page is on",
	},
	[CHIP_STATE.opened]: {
		style: "border-color: var(--chip-color, var(--shu-fg-muted)); border-bottom-color: transparent; border-bottom-left-radius: 0; border-bottom-right-radius: 0;",
		part: "expanded",
		means: "opened: its panel shows beneath the row",
	},
	[CHIP_STATE.narrowed]: { symbol: "⌕", style: "", means: "narrowed: fields of its panel narrow what it draws" },
};

/** What a chip states as its count: how many of the records it stands for the host draws, or how many it stands for alone. */
export const CHIP_COUNT = { drawnOfTotal: "drawn-of-total", total: "total" } as const;
export type TChipCount = (typeof CHIP_COUNT)[keyof typeof CHIP_COUNT];
