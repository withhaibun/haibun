/**
 * <shu-chip-group>: one row of a chip legend: a name column of one width in every row, then the row's chips, which wrap, then the panel of
 * the opened chip, which spans the row beneath them. The graph filter renders each of its rows through this, so every row starts its content
 * at the same column: the classes, the type groups and the properties as chips, and the rows of other controls, such as the search and the
 * settings, as content the host places in the row's slot. A chip renders through `renderChip`, whose declared states each read without colour.
 *
 * It does NOT own state. The host supplies the chips and receives intent back through `onToggle`/`onPreview`/`onOpen`; what a chip's visibility
 * means (a hidden type, a hidden predicate, a hidden axis value) and what the chip's panel holds are the host's business.
 *
 * Every chip's whole body is a disclosure, since the chips of one row are one kind of thing: a press opens the chip's panel in the row's ONE
 * sub-row beneath the chips, one chip's at a time, and a second press closes it. The panel is joined to the chip, and is headed by the chip's
 * label and its counts (`Action: 20 of 523 drawn`), which is why the controls it holds name their field alone.
 */
import { descriptionOf } from "./accessible-attributes.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { nothing } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { statedTotal } from "@haibun/core/lib/domains/hypermedia.js";
import { chipStateStyles, chipStyles, renderChip, type TChip } from "./chip.js";
import { CHIP_COUNT, type TChipCount } from "../../domains/chip-states.js";

export { CHIP_CARET, type TChip, type TChipControls, type TChipConcern } from "./chip.js";

/** The panel's heading: the chip's label and how many it stands for, with how many the host draws where it states them. Each chip's panel is
 *  headed by its own label, so the controls inside never name the chip again. */
const headingOf = ({ label, count, drawn }: TChip): string =>
	count === undefined ? label : drawn === undefined ? `${label}: ${statedTotal(count)}` : `${label}: ${drawn} of ${statedTotal(count)} drawn`;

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
		monochrome: { attribute: false },
		countShows: { attribute: false },
	};

	/** The row's name, shown in the name column ("classes", "properties"), empty for a row whose content names itself, or undefined for a
	 *  host that labels its chips itself, whose row doesn't take a name column. */
	declare name: string | undefined;
	/** What the name states, as a tooltip and an accessible description: the IRI of the term the group is named by. */
	declare description: string | undefined;
	/** The row's chips, or undefined for a row of other controls, which the host places in the row's slot. */
	declare chips: TChip[] | undefined;
	/** Whether the chips are drawn without their swatches, as a graph drawn in monochrome draws its marks. */
	declare monochrome: boolean;
	/** Which count each chip states. */
	declare countShows: TChipCount;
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

	/** The name column takes one width in every row, so each row's content starts at the same column; the panel spans the content column. */
	static styles = [
		shuBaseStyles,
		chipStyles,
		chipStateStyles(),
		css`
			:host { display: grid; grid-template-columns: var(--shu-chip-name-width, 9em) 1fr; column-gap: var(--shu-space-3); row-gap: var(--shu-space-1); align-items: center; font-size: var(--shu-font-md); }
			.name { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			.content { display: flex; align-items: center; gap: var(--shu-space-2); flex-wrap: wrap; min-width: 0; }
			:host([data-unnamed]) { grid-template-columns: 1fr; }
			.panel { grid-column: -2 / -1; display: flex; align-items: center; gap: var(--shu-space-3); flex-wrap: wrap; margin-top: calc(-1 * var(--shu-space-1) - var(--shu-border-w)); border: var(--shu-border-w) solid var(--chip-color, var(--shu-fg-muted)); border-radius: 0 var(--shu-radius) var(--shu-radius) var(--shu-radius); padding: var(--shu-space-2) var(--shu-space-1); }
			.panel[hidden] { display: none; }
			.heading { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			.empty { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
		this.name = undefined;
		this.chips = undefined;
		this.open = null;
		this.monochrome = false;
		this.countShows = CHIP_COUNT.total;
		this.onToggle = () => {
			throw new Error("shu-chip-group reports intent to its host: set .onToggle");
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

	/** A host that labels its chips itself takes no name column. */
	protected override willUpdate(): void {
		this.toggleAttribute("data-unnamed", this.name === undefined);
	}

	render(): TemplateResult {
		const chips = this.chips ?? [];
		const open = chips.find((c) => c.id === this.open);
		const panelId = open === undefined ? "" : panelIdOf(this.name ?? "", open.id);
		const look = { monochrome: this.monochrome, shows: this.countShows };
		return html`${this.name === undefined ? nothing : html`<span class="name" title=${ifDefined(this.description)} ${descriptionOf(this.description)}>${this.name}</span>`}
			<div class="content">
				${this.chips !== undefined && this.chips.length === 0 ? html`<span class="empty">none</span>` : nothing}
				${chips.map((c) => renderChip(c, { open: c.id === this.open, panelId, ...look }, this.events))}
				<slot></slot>
			</div>
			<div class="panel" id=${ifDefined(panelId === "" ? undefined : panelId)} data-chip-panel=${ifDefined(open?.id)} style=${open?.color === undefined || this.monochrome ? "" : `--chip-color:${open.color}`} ?hidden=${open === undefined}>
				${
					open === undefined
						? nothing
						: html`<span class="heading" data-concern=${SHU_CONCERNS["chip-group-panel"]} data-concern-key=${open.id}>${headingOf(open)}</span>${this.renderPanel?.(open) ?? nothing}`
				}
			</div>`;
	}
}

defineElement(SHU_TAG.CHIP_GROUP, ShuChipGroup);
