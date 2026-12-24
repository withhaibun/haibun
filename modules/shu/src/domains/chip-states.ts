/**
 * The states a chip is in and the mark each reads by, declared once as data: the chip component (page/components/chip.ts) renders its symbols,
 * accessible state and styles from this table, so a change of a state's mark is an edit here rather than to a template.
 */
import type { TAriaPart } from "./aria.js";
import { SHU_SYMBOLS } from "./symbols.js";

/** The states a chip is in. A chip is drawn or hidden, and may also be selected, opened and narrowed. */
export const CHIP_STATE = { drawn: "drawn", hidden: "hidden", selected: "selected", opened: "opened", narrowed: "narrowed" } as const;
export type TChipState = (typeof CHIP_STATE)[keyof typeof CHIP_STATE];

/** How a state reads: the symbol the chip shows before its label, the word it states in its own text (a drawn chip needs none: its box is
 *  ticked), the style its border, weight and text take, the accessible part that states it on the chip's body (a drawn chip states it by its
 *  box, a native checkbox, and a narrowed one by the description of its count), and what the state means, which a reader reads as the symbol's title. */
export type TStateMark = { symbol?: string; word?: string; style: string; part?: TAriaPart; means: string };

/** Each state's mark. The style is a declaration list drawn on top of the chip's swatch; an opened chip draws as its panel's folder tab. A
 *  hidden chip is struck through rather than faded alone, so the state reads in monochrome and to a reader that ignores colour. */
export const CHIP_STATES: Record<TChipState, TStateMark> = {
	[CHIP_STATE.drawn]: { style: "", means: "shown: the box is ticked" },
	[CHIP_STATE.hidden]: { style: "opacity: 0.5; text-decoration: line-through;", means: "hidden: the box is clear and the label is struck through" },
	[CHIP_STATE.selected]: { symbol: SHU_SYMBOLS.selected.glyph, word: "current", style: "font-weight: 700;", part: "current", means: SHU_SYMBOLS.selected.title },
	[CHIP_STATE.opened]: { word: "open", style: "", part: "expanded", means: "opened: its panel is the folder its tab opens" },
	[CHIP_STATE.narrowed]: { symbol: SHU_SYMBOLS.narrowed.glyph, style: "", means: SHU_SYMBOLS.narrowed.title },
};

/** What a chip states as its count: how many of the records it stands for the host draws, or how many it stands for alone. */
export const CHIP_COUNT = { drawnOfTotal: "drawn-of-total", total: "total" } as const;
export type TChipCount = (typeof CHIP_COUNT)[keyof typeof CHIP_COUNT];
/** What a row's name column states its chips' count as, once for the row, so each chip states a bare count. */
export const CHIP_COUNT_HEAD: Record<TChipCount, string | undefined> = { [CHIP_COUNT.drawnOfTotal]: "shown/total", [CHIP_COUNT.total]: undefined };
