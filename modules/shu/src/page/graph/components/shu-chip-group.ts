/**
 * <shu-chip-group>: one labelled row of toggle chips: a name, then a checkbox chip per member, each optionally
 * counted and swatch-coloured. The graph filter renders every one of its groups through this: the data types, the
 * edge properties, and each group-by-reference axis, so a chip behaves the same wherever it appears: tick to show,
 * untick to hide, hover to preview.
 *
 * It does NOT own state. The host supplies the chips and receives intent back through `onToggle`/`onPreview`; what a chip's
 * visibility means (a hidden type, a hidden predicate, a hidden axis value) is the host's business.
 *
 * A chip that stands for something with controls of its own (`sub`) is two controls: its checkbox shows or hides it, and pressing its
 * body opens its controls beneath the group, one chip's at a time, and again closes them. The host supplies the controls as the group's
 * children in the `detail` slot and holds which chip is open, so every group offers a chip's controls the same way.
 */
import { controlState, descriptionOf, labelledAs } from "../../components/accessible-attributes.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "../../components/shu-element.js";
import { shuBaseStyles } from "../../components/styles.js";
import { statedTotal, type TCounted } from "@haibun/core/lib/domains/hypermedia.js";

/** One chip: its identity, what it shows, whether it is on, and (optionally) how many it stands for and its swatch. A count
 *  that stopped at its ceiling renders as a floor. The chip's box is named by its label alone, so a reader finds a chip by the
 *  name of what it shows, whatever its count. */
export type TChip = { id: string; label: string; checked: boolean; count?: TCounted; color?: string; sub?: TChipSub; description?: string };

/** The controls a chip offers beneath its group: the fields they narrow it by, none where they don't narrow it. The chip's marker is filled
 *  while they narrow it, and its description names the fields. */
export type TChipSub = { narrowedBy: readonly string[] };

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

	/** The chip whose controls are open beneath the group, or none. The host holds it. */
	declare open: string | null;
	/** Reports a chip's body pressed: the chip to open, or null where the chip was open. Optional: a group whose chips offer no controls doesn't pass one. */
	declare onOpen?: (id: string | null) => void;

	/** A swatch chip carries its type colour, and its text is the on-swatch ink, dark in both themes on the light palette. */
	static styles = [
		shuBaseStyles,
		css`
			:host { display: flex; align-items: center; gap: var(--shu-space-3); flex-wrap: wrap; font-size: var(--shu-font-md); }
			.name { color: var(--shu-fg-muted); }
			.chip { display: inline-flex; align-items: center; gap: var(--shu-space-1); cursor: pointer; font-size: var(--shu-font-sm); padding: var(--shu-space-1) var(--shu-space-2); border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); color: var(--shu-fg); }
			.chip[data-swatch] { color: var(--shu-fg-on-swatch); border-color: transparent; }
			.chip:hover { filter: brightness(0.95); }
			.chip input[type="checkbox"] { margin: 0; flex-shrink: 0; }
			.chip button.body { all: unset; display: inline-flex; align-items: center; gap: var(--shu-space-1); cursor: pointer; }
			.chip button.body:focus-visible { outline: var(--shu-focus-ring, 2px solid currentColor); }
			.marker { font-size: var(--shu-font-xs); }
			.detail { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: var(--shu-space-3); }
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

	/** The chip's box, named by the chip's label: ticking it shows or hides what the chip stands for. */
	private box(c: TChip): TemplateResult {
		return html`<input type="checkbox" ${labelledAs(c.label)} ${descriptionOf(c.description)} .checked=${c.checked} @change=${(e: Event) => this.toggle(c, e)} />`;
	}

	/** The chip's name and its count. */
	private text(c: TChip): TemplateResult {
		return html`${c.label}${c.count !== undefined ? html` <span class="count">(${statedTotal(c.count)})</span>` : ""}`;
	}

	/** The marker of a chip that offers controls: filled where they narrow it, with the fields as its description. */
	private marker({ narrowedBy }: TChipSub): TemplateResult {
		const description = narrowedBy.length === 0 ? undefined : narrowedBy.join(", ");
		return html`<span class="marker" ?data-narrowed=${description !== undefined} title=${ifDefined(description)} ${descriptionOf(description)}>${description === undefined ? "\u25CB" : "\u25CF"}</span>`;
	}

	render(): TemplateResult {
		const chip = (c: TChip): TemplateResult => {
			const events = {
				mouseenter: () => this.onPreview?.(c.id),
				mouseleave: () => this.onPreview?.(null),
				focusin: () => this.onPreview?.(c.id),
				focusout: () => this.onPreview?.(null),
			};
			const sub = c.sub;
			return sub === undefined
				? html`<label
						class="chip"
						?data-swatch=${c.color !== undefined}
						style=${c.color ? `background:${c.color}` : ""}
						@mouseenter=${events.mouseenter}
						@mouseleave=${events.mouseleave}
						@focusin=${events.focusin}
						@focusout=${events.focusout}
						>${this.box(c)}${this.text(c)}</label
					>`
				: html`<span
						class="chip"
						?data-swatch=${c.color !== undefined}
						style=${c.color ? `background:${c.color}` : ""}
						@mouseenter=${events.mouseenter}
						@mouseleave=${events.mouseleave}
						@focusin=${events.focusin}
						@focusout=${events.focusout}
						>${this.box(c)}<button type="button" class="body" ${controlState("expanded", this.open === c.id, c.label)} @click=${() => this.onOpen?.(this.open === c.id ? null : c.id)}>${this.text(c)} ${this.marker(sub)}</button></span
					>`;
		};
		return html`<span class="name" title=${ifDefined(this.description)} ${descriptionOf(this.description)}>${this.name}:</span>
			${this.chips.length === 0 ? html`<span class="empty">none</span>` : ""}
			${this.chips.map(chip)}
			<div class="detail" ?hidden=${this.open === null}><slot name="detail"></slot></div>`;
	}
}

defineElement(SHU_TAG.CHIP_GROUP, ShuChipGroup);
