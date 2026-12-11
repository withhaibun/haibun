/**
 * <shu-chip-group>: one row of a chip legend: a name column of one width in every row, then the row's chips, which wrap. The name column states
 * the row's name and, once for the row, what each chip's bare count counts. An opened chip is its panel's folder tab, and the panel follows the
 * line its tab is on, so the panel's controls read as the chip's. A row of other controls, such as a search, places them in the row's slot.
 * A chip renders through `renderChip`, whose declared states each read without colour.
 *
 * It does NOT own state. The host supplies the chips and receives intent back through `onToggle`/`onPreview`/`onOpen`; what a chip's visibility
 * means (a hidden type, a hidden predicate, a hidden axis value) and what the chip's panel holds are the host's business. A press on a chip's
 * body opens its panel, one chip's at a time, and a second press closes it.
 */
import { roleOf } from "./accessible-attributes.js";
import { nothing } from "lit";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ObserverController } from "../controllers/observer-controller.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { chipStateStyles, chipStyles, renderChip, type TChip } from "./chip.js";
import { CHIP_COUNT, CHIP_COUNT_HEAD, type TChipCount } from "../../domains/chip-states.js";
import { FOLDER_TAB, shuFolderTabStyles } from "./folder-tab-styles.js";
import "./shu-tooltip.js";

export { CHIP_CARET, type TChip, type TChipControls, type TChipConcern } from "./chip.js";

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
		panelOrder: { state: true },
		countShows: { attribute: false },
	};

	/** The row's name, shown in the name column ("classes", "properties"), empty for a row whose content names itself, or undefined for a
	 *  host that labels its chips itself, whose row doesn't take a name column. */
	declare name: string | undefined;
	/** What the name and the count mean, with a link to the term's declaration, as markdown the name shows on hover and focus. */
	declare description: string | undefined;
	/** The row's chips, or undefined for a row of other controls, which the host places in the row's slot. */
	declare chips: TChip[] | undefined;
	/** The place of the open chip's panel among the chips: after the last chip on its tab's line. */
	declare panelOrder: number;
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
		shuFolderTabStyles,
		chipStateStyles(),
		css`
			:host { --folder-gap: var(--shu-space-2); display: grid; grid-template-columns: var(--shu-chip-name-width, 12em) 1fr; column-gap: var(--shu-space-3); align-items: center; font-size: var(--shu-font-md); }
			:host([data-unnamed]) { grid-template-columns: 1fr; }
			.name { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			.content { display: flex; align-items: center; gap: var(--folder-gap); flex-wrap: wrap; min-width: 0; }
			.empty { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
		this.name = undefined;
		this.chips = undefined;
		this.open = null;
		this.panelOrder = Number.MAX_SAFE_INTEGER;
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

	/** Places the open chip's panel after the last chip on its tab's line, again whenever the row's width moves its chips to other lines. */
	readonly #observers = new ObserverController(this);
	protected override onConnected(): void {
		// A host without a ResizeObserver (a jsdom unit test, where lit-virtualizer can't run with one) places the panel on each update alone.
		if (typeof ResizeObserver === "function") this.#observers.resizes(this, () => this.placePanel());
	}
	protected override updated(): void {
		this.placePanel();
	}
	private placePanel(): void {
		const items = Array.from(this.renderRoot.querySelectorAll<HTMLElement>(`.content > [style*="order"]:not(.${FOLDER_TAB.body})`));
		const tab = items.findIndex((item) => (item.matches("[data-chip]") ? item : item.querySelector("[data-chip]"))?.getAttribute("data-chip") === this.open);
		let last = tab;
		while (tab >= 0 && last + 1 < items.length && items[last + 1]?.offsetTop === items[tab]?.offsetTop) last++;
		this.panelOrder = tab < 0 ? Number.MAX_SAFE_INTEGER : 2 * last + 1;
	}

	render(): TemplateResult {
		const chips = this.chips ?? [];
		const open = chips.find((c) => c.id === this.open);
		const panelId = open === undefined ? "" : panelIdOf(this.name ?? "", open.id);
		const head = this.chips === undefined ? undefined : CHIP_COUNT_HEAD[this.countShows];
		const name = html`<span class="name" tabindex=${this.description === undefined ? -1 : 0}>${this.name}${head === undefined ? nothing : ` \u00B7 ${head}`}</span>`;
		return html`${this.name === undefined ? nothing : this.description === undefined ? name : html`<shu-tooltip .text=${this.description}>${name}</shu-tooltip>`}
			<div class="content">
				${this.chips !== undefined && this.chips.length === 0 ? html`<span class="empty">none</span>` : nothing}
				${chips.map((c, i) => renderChip(c, { open: c.id === this.open, panelId, shows: this.countShows, order: 2 * i }, this.events))}
				<slot></slot>
				${
					open === undefined
						? nothing
						: html`<div class=${FOLDER_TAB.body} id=${panelId} data-chip-panel=${open.id} ${roleOf("region", open.label)} style="order:${this.panelOrder};${open.color === undefined ? "" : `--folder-color:${open.color}`}">${this.renderPanel?.(open) ?? nothing}</div>`
				}
			</div>`;
	}
}

defineElement(SHU_TAG.CHIP_GROUP, ShuChipGroup);
