/**
 * <shu-chip-group>: one row of the filter's design: a name column of one width in every row, then the row's content in a second column of one
 * width, then the row's trailing controls pushed to the right end. The name column states the row's name and, once for the row, what each chip's
 * bare count counts. The row's chips wrap in the content column; a row of other controls, such as a search, places them in the same column, and
 * what the host marks `slot="trailing"` stands at the row's right end. An opened chip is its panel's folder tab, and the panel is a band on a
 * grid row of its own below the chips, linked to the tab by its border, so opening a chip moves no chip. A chip renders through `renderChip`,
 * whose declared states each read without colour.
 *
 * It does NOT own state. The host supplies the chips and receives intent back through `onToggle`/`onPreview`/`onOpen`; what a chip's visibility
 * means (a hidden type, a hidden predicate, a hidden axis value) and what the chip's panel holds are the host's business. A press on a chip's
 * body opens its panel, one chip's at a time, and a second press closes it. Only a chip that holds controls opens one: a chip of counts alone
 * states no expanded state and draws no band.
 */
import { roleOf, descriptionOf } from "./accessible-attributes.js";
import { nothing } from "lit";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles, shuFieldRowStyles, FIELD_ROW_CLASS, SHU_NARROW_CONTAINER } from "./styles.js";
import { chipStateStyles, chipStyles, chipStatesOf, renderChip, type TChip } from "./chip.js";
import { CHIP_COUNT, CHIP_COUNT_HEAD, CHIP_STATES, type TChipCount } from "../../domains/chip-states.js";
import { FOLDER_TAB, shuFolderTabStyles } from "./folder-tab-styles.js";

export { type TChip, type TChipControls, type TChipConcern } from "./chip.js";

/** The id of the chip's panel, which the chip's body names as its control: an id holds no space, comma or quote, so a label's stands as a hyphen. */
const panelIdOf = (group: string, chip: string): string => `${group}-${chip}`.replace(/[^\w.:-]+/g, "-");

class ShuChipGroup extends ShuElement<z.ZodObject> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static properties = {
		name: { attribute: true },
		description: { attribute: true },
		chips: { attribute: false },
		onToggle: { attribute: false },
		onPreview: { attribute: false },
		open: { attribute: false },
		onOpen: { attribute: false },
		renderPanel: { attribute: false },
		countShows: { attribute: false },
		hideName: { attribute: false },
	};

	/** The row's name, shown in the name column ("classes", "properties"), empty for a row whose content names itself, or undefined for a
	 *  host that labels its chips itself, whose row doesn't take a name column. */
	declare name: string | undefined;
	/** What the name and the count mean, with a link to the term's declaration, as markdown the name shows on hover and focus. */
	declare description: string | undefined;
	/** The row's chips, or undefined for a row of other controls, which the host places in the row's slots. */
	declare chips: TChip[] | undefined;
	/** Which count each chip states. */
	declare countShows: TChipCount;
	/** The host names the group outside the row, such as in a disclosure's summary. */
	declare hideName: boolean;
	/** Reports a chip ticked or unticked. The host defines what visibility means. */
	declare onToggle: (id: string, checked: boolean) => void;
	/** Reports a chip hovered or its box focused (id), or the hover or the focus ending (null), so a reader on the keyboard previews
	 *  as one with a pointer does. Optional: a group without a preview doesn't pass one. */
	declare onPreview?: (id: string | null) => void;

	/** The chip whose panel is open in the group's sub-row, or none. The host holds it, so one chip's panel is open across the page's groups. */
	declare open: string | null;
	/** Reports a chip's body pressed: the chip to open, or null where the pressed chip was the open one. */
	declare onOpen?: (id: string | null) => void;
	/** The controls the open chip's panel holds, as the host offers them. Optional: a group whose chips state counts alone renders no controls. */
	declare renderPanel?: (chip: TChip) => TemplateResult | typeof nothing;

	/** The one design every chip row of the filter takes: a name column of one width, a content column that holds the chips (or the row's other
	 *  controls) and wraps them, and the open chip's panel as a band on the next grid row, under the content column alone. A host that names no
	 *  row keeps the content column alone, so its chips start at the page's edge. */
	static styles = [
		shuBaseStyles,
		chipStyles,
		shuFolderTabStyles,
		chipStateStyles(),
		css`
			:host { --folder-gap: var(--shu-space-2); display: grid; grid-template-columns: var(--shu-chip-name-width, 12em) minmax(0, 1fr); column-gap: var(--shu-space-3); row-gap: var(--folder-gap); align-items: center; font-size: var(--shu-font-md); }
			:host([data-unnamed]) { grid-template-columns: minmax(0, 1fr); }
			/* A row whose chips state a word reserves the state slot for every chip of the row, so no chip changes width as the state moves. */
			:host([data-stated]) { --shu-chip-state-width: 7ch; }
			.name { grid-column: 1; grid-row: 1; color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			.content { grid-column: 2; grid-row: 1; display: flex; align-items: center; gap: var(--shu-chip-gap, var(--folder-gap)); flex-wrap: wrap; min-width: 0; }
			.${unsafeCSS(FOLDER_TAB.body)} { grid-column: 2 / -1; grid-row: 2; }
			:host([data-unnamed]) .content, :host([data-unnamed]) .${unsafeCSS(FOLDER_TAB.body)} { grid-column: 1; }
			/* A host that states its width as a container, as the graph's filter does, gives a narrow row its name above its content. */
			@container ${unsafeCSS(SHU_NARROW_CONTAINER)} {
				:host(:not([data-unnamed])) :is(.name, .content, .${unsafeCSS(FOLDER_TAB.body)}) { grid-column: 1 / -1; }
				:host(:not([data-unnamed])) .content { grid-row: 2; }
				:host(:not([data-unnamed])) .${unsafeCSS(FOLDER_TAB.body)} { grid-row: 3; }
			}
			.trailing { margin-left: auto; display: flex; align-items: center; gap: var(--shu-chip-gap, var(--folder-gap)); flex-wrap: wrap; }
			::slotted(button), ::slotted(shu-field), ::slotted(select), ::slotted(input) { min-height: var(--shu-control-target); }
			.empty { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); }
		`,
		shuFieldRowStyles,
	];

	constructor() {
		super(EmptyStateSchema);
		this.name = undefined;
		this.chips = undefined;
		this.open = null;
		this.countShows = CHIP_COUNT.total;
		this.hideName = false;
		this.onToggle = () => {
			throw new Error("<shu-chip-group> has no handler to report a toggled chip to. Set its onToggle property.");
		};
	}

	/** The host owns what a chip's state means, so the box is put back to what the host had before the report and only a
	 *  host state change moves it. A host that intercepts the toggle (the graph filter's solo tool handles a tick by
	 *  showing that type ALONE) would otherwise leave the box showing a state the host didn't set: the browser has already
	 *  flipped it, and the binding sees its value unchanged and doesn't write to the box. */
	private readonly events = {
		toggle: (chip: TChip, e: Event): void => {
			const input = e.target as HTMLInputElement;
			const reported = input.checked;
			input.checked = chip.checked;
			this.onToggle(chip.id, reported);
		},
		open: (chip: TChip): void => this.onOpen?.(chip.id === this.open ? null : chip.id),
		preview: (id: string | null): void => this.onPreview?.(id),
	};

	/** A host that labels its chips itself takes no name column; a row whose chips state a word reserves the state slot for all of them. */
	protected override willUpdate(): void {
		this.toggleAttribute("data-unnamed", this.name === undefined || this.hideName);
		const chips = this.chips ?? [];
		this.toggleAttribute(
			"data-stated",
			chips.some((chip) => chipStatesOf(chip, chip.id === this.open).some((state) => CHIP_STATES[state].word !== undefined)),
		);
	}

	render(): TemplateResult {
		const chips = this.chips ?? [];
		// Only a chip that holds controls opens a panel: a chip of counts alone opens nothing, so it draws no tab and no band.
		const open = chips.find((c) => c.id === this.open && c.controls !== undefined);
		const panelId = open === undefined ? "" : panelIdOf(this.name ?? "", open.id);
		const head = this.chips === undefined ? undefined : CHIP_COUNT_HEAD[this.countShows];
		const name = html`<span class="name" title=${this.description ?? nothing} ${descriptionOf(this.description)}>${this.name}${head === undefined ? nothing : ` \u00B7 ${head}`}</span>`;
		return html`${this.name === undefined || this.hideName ? nothing : name}
			<div class=${this.chips === undefined ? `content ${FIELD_ROW_CLASS}` : "content"}>
				${this.chips !== undefined && this.chips.length === 0 ? html`<span class="empty">none</span>` : nothing}
				${chips.map((c) => renderChip(c, { open: c.id === open?.id, panelId, shows: this.countShows }, this.events))}
				<slot></slot>
				<span class="trailing"><slot name="trailing"></slot></span>
			</div>
			${
				open === undefined
					? nothing
					: html`<div class=${FOLDER_TAB.body} id=${panelId} data-chip-panel=${open.id} ${roleOf("region", open.label)} style=${open.color === undefined ? nothing : `--folder-color:${open.color}`}>${this.renderPanel?.(open) ?? nothing}</div>`
			}`;
	}
}

defineElement(SHU_TAG.CHIP_GROUP, ShuChipGroup);
