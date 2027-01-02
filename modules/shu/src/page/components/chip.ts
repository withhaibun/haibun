/**
 * A chip: one member of a chip row. A chip has a box, which shows or hides what it stands for, and a body, which opens its panel. Each state a
 * chip is in reads by a mark in text, a symbol, its border or its weight, and by its accessible state, so a state never reads by colour alone,
 * and a graph drawn in monochrome states the same as one drawn in colour. `CHIP_STATES` declares each state's mark once: the chip renders its
 * symbols and accessible state from that table, and `chipStateStyles` builds the styles from it, so a change of a state's mark is an edit to
 * the table rather than to the template.
 */
import { html, nothing, unsafeCSS, type CSSResult, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { css } from "lit";
import { statedTotal, type TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import { ARIA_PART } from "../../domains/aria.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { FOLDER_TAB } from "./folder-tab-styles.js";
import { CHIP_COUNT, CHIP_STATE, CHIP_STATES, type TChipCount, type TChipState, type TStateMark } from "../../domains/chip-states.js";
import { accessibleAttributes, decorative, descriptionOf, labelledAs } from "./accessible-attributes.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import { RELATION_LINE } from "./declaration-styles.js";
import { pointedAt } from "./pointed.js";

/** One chip: its identity, what it shows, whether it is drawn, and (optionally) how many it stands for, how many of those the host draws, its
 *  swatch, whether it stands for a relation, which draws in the relation colour over its line and not as a record, the controls its panel holds, its description, the page target its box is, and whether it is the page's selected one. A count that
 *  stopped at its ceiling renders as a floor. The chip's box is named by its label alone, so a reader finds a chip by the name of what it
 *  shows, whatever its count. */
export type TChip = {
	id: string;
	label: string;
	checked: boolean;
	count?: TCounted;
	drawn?: number;
	color?: string;
	relation?: boolean;
	controls?: TChipControls;
	description?: string;
	concern?: TChipConcern;
	selected?: boolean;
};

/** The controls a chip's panel holds: the fields among them that narrow what the chip stands for, which the chip states as a number beside its
 *  caret, named by each field and the value that narrows it. */
export type TChipControls = { narrowedBy: readonly { field: string; value: string }[] };
/** The page target a host keeps for its chip, which its box carries: the concern and the host's own key of it. */
export type TChipConcern = { concern: string; key: string };

/** The styles of each state's mark, built from `CHIP_STATES`, each matching the chips whose `data-states` holds the state. */
export const chipStateStyles = (): CSSResult =>
	unsafeCSS(
		Object.entries(CHIP_STATES)
			.filter(([, mark]) => mark.style !== "")
			.map(([state, mark]) => `.chip[data-states~="${state}"] { ${mark.style} }`)
			.join("\n"),
	);

/** The class each state draws a chip with, where it draws as more than its mark: an opened chip is its panel's folder tab. */
const STATE_CLASS: Partial<Record<TChipState, string>> = { [CHIP_STATE.opened]: FOLDER_TAB.tab };

/** The styles a chip takes apart from its states: its swatch fill, and the box and the body as one control. */
export const chipStyles = css`
	.chip { --folder-color: var(--chip-color); display: inline-flex; align-items: center; gap: var(--shu-space-1); cursor: pointer; font-size: var(--shu-font-sm); min-height: var(--shu-control-target); padding: var(--shu-space-1) var(--shu-space-2); border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); color: var(--shu-fg); }
	.chip[data-swatch] { color: var(--shu-fg-on-swatch); background: var(--chip-color); }
	.chip[data-relation] { color: var(--shu-pred); background: var(--shu-control-fill, transparent); border-color: transparent; border-bottom: ${unsafeCSS(RELATION_LINE)}; border-radius: 0; }
	.chip:hover { filter: brightness(0.95); }
	.chip input[type="checkbox"] { margin: 0; flex-shrink: 0; }
	.chip button.body { --shu-link: currentColor; display: inline-flex; align-items: center; gap: var(--shu-space-1); min-width: 0; min-height: 0; }
	.mark, .caret, .narrowed, .count, .state { font-size: var(--shu-font-xs); }
	/* The count and the words of a chip's states stand in slots of a fixed width, so a chip keeps its width as its state changes; the row
	   reserves the state slot (data-stated) only where one of its chips states a word. */
	.count { min-width: var(--shu-chip-count-width, 6ch); text-align: right; }
	.state { min-width: var(--shu-chip-state-width, 0); color: var(--shu-fg-muted); white-space: nowrap; }
`;

/** Returns the states `chip` is in, where `open` states whether its panel is open, in the order `CHIP_STATES` declares them. */
export function chipStatesOf(chip: TChip, open: boolean): TChipState[] {
	const held = new Set<TChipState>([chip.checked ? CHIP_STATE.drawn : CHIP_STATE.hidden]);
	if (chip.selected === true) held.add(CHIP_STATE.selected);
	if (open) held.add(CHIP_STATE.opened);
	if ((chip.controls?.narrowedBy.length ?? 0) > 0) held.add(CHIP_STATE.narrowed);
	return (Object.keys(CHIP_STATES) as TChipState[]).filter((state) => held.has(state));
}

/** Returns the bare count `chip` states as `shows` declares it, which its row's name column names: how many it draws of how many it stands for, or
 *  how many it stands for. */
export const chipCountText = (chip: TChip, shows: TChipCount): string | undefined => {
	if (chip.count === undefined) return undefined;
	const total = statedTotal(chip.count);
	// A hidden chip draws none of its records, whatever the host sampled for it.
	const drawn = chip.checked ? (chip.drawn ?? total) : 0;
	return shows === CHIP_COUNT.drawnOfTotal ? `${drawn}/${total}` : total;
};

/** What a chip reports to its row: its box ticked or cleared, its body pressed, and the pointer or the focus on it or leaving it. */
export type TChipEvents = { toggle: (chip: TChip, e: Event) => void; open: (chip: TChip) => void; preview?: (id: string | null) => void };

/** Renders `chip` with the states it is in: its box, which toggles it, and its body, which opens its panel, whose id `panelId` names while it
 *  is open. Its body is named by its own text, which holds its states' words, so a reader reads the states with the name. `shows` states which
 *  count it reads. A chip that states a description shows it on hover and focus. */
export function renderChip(chip: TChip, { open, panelId, shows }: { open: boolean; panelId: string; shows: TChipCount }, on: TChipEvents): TemplateResult {
	const states = chipStatesOf(chip, open);
	// A chip states expanded only where it can open a panel: a chip whose panel states its counts alone opens nothing.
	const parts = Object.fromEntries(
		(Object.entries(CHIP_STATES) as [TChipState, TStateMark][]).flatMap(([state, mark]) =>
			mark.part === undefined || (state === CHIP_STATE.opened && chip.controls === undefined) ? [] : [[ARIA_PART[mark.part], String(states.includes(state))]],
		),
	);
	// The marks are not decorative: their symbols are part of the name the chip is read by, beside the words of the state slot.
	const symbols = states.flatMap((state) => {
		const { symbol, means } = CHIP_STATES[state];
		return symbol === undefined || state === CHIP_STATE.narrowed ? [] : [html`<span class="mark" title=${means}>${symbol}</span>`];
	});
	const words = states
		.map((state) => CHIP_STATES[state].word)
		.filter((word) => word !== undefined)
		.map((word) => `\u00B7 ${word}`)
		.join(" ");
	const count = chipCountText(chip, shows);
	const classes = ["chip", ...states.flatMap((state) => STATE_CLASS[state] ?? [])].join(" ");
	return html`<span
		class=${classes}
		data-states=${states.join(" ")}
		?data-swatch=${chip.color !== undefined}
		?data-relation=${chip.relation === true}
		data-chip=${chip.id}
		title=${chip.description ?? nothing}
		style=${chip.color === undefined ? nothing : `--chip-color:${chip.color}`}
		${pointedAt(chip.id, (pointed) => on.preview?.(pointed ? chip.id : null))}
		><input
			type="checkbox"
			${labelledAs(chip.label)}
			${descriptionOf(chip.description)}
			data-concern=${ifDefined(chip.concern?.concern)}
			data-concern-key=${ifDefined(chip.concern?.key)}
			.checked=${chip.checked}
			@change=${(e: Event) => on.toggle(chip, e)}
		/><button
			type="button"
			class="link body"
			data-concern=${SHU_CONCERNS["chip-group-body"]}
			data-concern-key=${chip.label}
			${accessibleAttributes({ ...parts, ...(open ? { "aria-controls": panelId } : {}) })}
			@click=${() => on.open(chip)}
		>
			${symbols}${chip.label}${count === undefined ? nothing : html` <span class="count" data-concern=${SHU_CONCERNS["chip-group-count"]} data-concern-key=${chip.id}>${count}</span>`}
			<span class="state"> ${words}</span>
			${disclosure(chip, open)}
		</button></span
	>`;
}

/** The caret of a chip whose panel holds controls, pointing at the panel, and the narrowed mark with the number of the fields among those
 *  controls that narrow the chip, each field and its value as the number's description. Nothing for a chip whose panel states its counts alone. */
function disclosure(chip: TChip, open: boolean): TemplateResult | typeof nothing {
	if (chip.controls === undefined) return nothing;
	const { narrowedBy } = chip.controls;
	const description = narrowedBy.length === 0 ? undefined : narrowedBy.map(({ field, value }) => `${field} ${value}`).join(", ");
	const narrowed = CHIP_STATES[CHIP_STATE.narrowed];
	return html`<span class="caret" ${decorative()}>${(open ? SHU_SYMBOLS.expanded : SHU_SYMBOLS.collapsed).glyph}</span>${
		description === undefined ? nothing : html`<span class="narrowed" title=${description} ${descriptionOf(description)}>${narrowed.symbol}${narrowedBy.length}</span>`
	}`;
}
