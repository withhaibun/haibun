/**
 * <shu-chip-group>: one labelled row of toggle chips: a name, then a chip per member, each counted and swatch-coloured. The graph filter
 * renders every one of its groups through this: the data types, the edge properties, and each group-by-reference axis, so a chip behaves the
 * same wherever it appears: tick its box to show, untick to hide, hover to preview, press its body to open it.
 *
 * It does NOT own state. The host supplies the chips and receives intent back through `onToggle`/`onPreview`/`onOpen`; what a chip's visibility
 * means (a hidden type, a hidden predicate, a hidden axis value) and what the chip's panel holds are the host's business.
 *
 * Every chip's whole body is a disclosure, since the chips of one group are one kind of thing: a press opens the chip's panel in the group's ONE
 * sub-row beneath the chips, one chip's at a time, and a second press closes it. That sub-row is the only element a group adds, so opening
 * another chip never pushes a second row of controls into a legend. The panel is bordered in the chip's colour and joined to the chip, and is
 * headed by the chip's label and its counts (`Action: 20 of 523 drawn`), which is why the controls it holds name their field alone. Only a chip
 * whose panel holds controls shows a caret, and a chip whose controls narrow it states how many fields narrow it, each field and its value as
 * that number's description.
 */
import { controlState, decorative, descriptionOf, labelledAs } from "./accessible-attributes.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { nothing } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { statedTotal, type TCounted } from "@haibun/core/lib/domains/hypermedia.js";

/** One chip: its identity, what it shows, whether it is on, and (optionally) how many it stands for, its swatch, and the page target its box is.
 *  A count that stopped at its ceiling renders as a floor. `drawn` states how many of those `count` the host draws, which the chip's panel heads
 *  with. The chip's box is named by its label alone, so a reader finds a chip by the name of what it shows, whatever its count. */
export type TChip = {
	id: string;
	label: string;
	checked: boolean;
	count?: TCounted;
	drawn?: number;
	color?: string;
	controls?: TChipControls;
	description?: string;
	concern?: TChipConcern;
};

/** The controls a chip's panel holds: the fields among them that narrow what the chip stands for, which the chip states as a number beside its
 *  caret, named by each field and the value that narrows it. */
export type TChipControls = { narrowedBy: readonly { field: string; value: string }[] };
/** The page target a host keeps for its chip, which its box carries: the concern and the host's own key of it. */
export type TChipConcern = { concern: string; key: string };

/** The caret of a chip whose panel holds controls, which states whether that panel is open. */
export const CHIP_CARET = { closed: "\u25B8", open: "\u25BE" };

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
	};

	/** The group's name, shown before the chips ("types", "properties", "group by role"). */
	declare name: string;
	/** What the name states, as a tooltip and an accessible description: the IRI of the term the group is named by. */
	declare description: string | undefined;
	declare chips: TChip[];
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

	/** A swatch chip carries its type colour, and its text is the on-swatch ink, dark in both themes on the light palette. */
	static styles = [
		shuBaseStyles,
		css`
			:host { display: flex; align-items: center; gap: var(--shu-space-3); flex-wrap: wrap; font-size: var(--shu-font-md); }
			.name { color: var(--shu-fg-muted); }
			.chip { display: inline-flex; align-items: center; gap: var(--shu-space-1); cursor: pointer; font-size: var(--shu-font-sm); padding: var(--shu-space-1) var(--shu-space-2); border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); color: var(--shu-fg); }
			.chip[data-swatch] { color: var(--shu-fg-on-swatch); background: var(--chip-color); border-color: transparent; }
			.chip:hover { filter: brightness(0.95); }
			.chip input[type="checkbox"] { margin: 0; flex-shrink: 0; }
			.chip button.body { all: unset; display: inline-flex; align-items: center; gap: var(--shu-space-1); cursor: pointer; }
			.chip button.body:focus-visible { outline: var(--shu-focus-ring, 2px solid currentColor); }
			.chip[data-open] { border-color: var(--chip-color, var(--shu-fg-muted)); border-bottom-color: transparent; border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
			.caret, .narrowed { font-size: var(--shu-font-xs); }
			.panel { flex-basis: 100%; display: flex; align-items: center; gap: var(--shu-space-3); flex-wrap: wrap; margin-top: calc(-1 * var(--shu-border-w)); border: var(--shu-border-w) solid var(--chip-color, var(--shu-border)); border-radius: 0 var(--shu-radius) var(--shu-radius) var(--shu-radius); padding: var(--shu-space-2) var(--shu-space-1); }
			.panel[hidden] { display: none; }
			.heading { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			.count { opacity: 0.7; font-size: var(--shu-font-xs); }
			.empty { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
		this.name = "";
		this.chips = [];
		this.open = null;
		this.onToggle = () => {
			throw new Error("shu-chip-group reports intent to its host: set .onToggle");
		};
	}

	/** The host owns what a chip's state means, so the box is put back to what the host had before the report and only a
	 *  host state change moves it. A host that intercepts the toggle (the graph filter's solo tool handles a tick by
	 *  showing that type ALONE) would otherwise leave the box showing a state the host didn't set: the browser has already
	 *  flipped it, and the binding sees its value unchanged and doesn't write to the box. */
	private toggle(chip: TChip, e: Event): void {
		const input = e.target as HTMLInputElement;
		const reported = input.checked;
		input.checked = chip.checked;
		this.onToggle(chip.id, reported);
	}

	/** The chip's box, named by the chip's label: ticking it shows or hides what the chip stands for. Where the host keeps a page target for
	 *  the chip, the box carries it, since the box is the control a feature presses. */
	private box(c: TChip): TemplateResult {
		return html`<input
			type="checkbox"
			${labelledAs(c.label)}
			${descriptionOf(c.description)}
			data-concern=${ifDefined(c.concern?.concern)}
			data-concern-key=${ifDefined(c.concern?.key)}
			.checked=${c.checked}
			@change=${(e: Event) => this.toggle(c, e)}
		/>`;
	}

	/** The chip's name and its count. */
	private text(c: TChip): TemplateResult {
		return html`${c.label}${c.count !== undefined ? html` <span class="count">(${statedTotal(c.count)})</span>` : ""}`;
	}

	/** The caret of a chip whose panel holds controls, pointing at the sub-row it opens, and the number of the fields among those controls that
	 *  narrow the chip, each field and its value as the number's description. Nothing for a chip whose panel states its counts alone. */
	private disclosure(c: TChip, open: boolean): TemplateResult | typeof nothing {
		const controls = c.controls;
		if (controls === undefined) return nothing;
		const { narrowedBy } = controls;
		const description = narrowedBy.length === 0 ? undefined : narrowedBy.map(({ field, value }) => `${field} ${value}`).join(", ");
		return html`<span class="caret" ${decorative()}>${open ? CHIP_CARET.open : CHIP_CARET.closed}</span>${
			description === undefined ? nothing : html`<span class="narrowed" title=${ifDefined(description)} ${descriptionOf(description)}>${narrowedBy.length}</span>`
		}`;
	}

	/** The chip: its box, which toggles, and its whole body, which opens the chip's panel. */
	private chip(c: TChip, open: boolean, panelId: string): TemplateResult {
		return html`<span
			class="chip"
			?data-swatch=${c.color !== undefined}
			?data-open=${open}
			style=${c.color === undefined ? "" : `--chip-color:${c.color}`}
			@mouseenter=${() => this.onPreview?.(c.id)}
			@mouseleave=${() => this.onPreview?.(null)}
			@focusin=${() => this.onPreview?.(c.id)}
			@focusout=${() => this.onPreview?.(null)}
			>${this.box(c)}<button
				type="button"
				class="body"
				${controlState("expanded", open, c.label)}
				aria-controls=${ifDefined(open ? panelId : undefined)}
				@click=${() => this.onOpen?.(open ? null : c.id)}
				>${this.text(c)} ${this.disclosure(c, open)}</button
			></span
		>`;
	}

	render(): TemplateResult {
		const open = this.chips.find((c) => c.id === this.open);
		const panelId = open === undefined ? "" : panelIdOf(this.name, open.id);
		return html`${this.name === "" ? nothing : html`<span class="name" title=${ifDefined(this.description)} ${descriptionOf(this.description)}>${this.name}:</span>`}
			${this.chips.length === 0 ? html`<span class="empty">none</span>` : ""}
			${this.chips.map((c) => this.chip(c, c.id === this.open, panelId))}
			<div class="panel" id=${ifDefined(panelId === "" ? undefined : panelId)} data-chip-panel=${ifDefined(open?.id)} style=${open?.color === undefined ? "" : `--chip-color:${open.color}`} ?hidden=${open === undefined}>
				${
					open === undefined
						? nothing
						: html`<span class="heading" data-concern=${SHU_CONCERNS["chip-group-panel"]} data-concern-key=${open.id}>${headingOf(open)}</span>${this.renderPanel?.(open) ?? nothing}`
				}
			</div>`;
	}
}

defineElement(SHU_TAG.CHIP_GROUP, ShuChipGroup);
