/**
 * <shu-chip-group>: one labelled row of toggle chips: a name, then a checkbox chip per member, each optionally
 * counted and swatch-coloured. The graph filter renders every one of its groups through this: the data types, the
 * edge properties, and each group-by-reference axis, so a chip behaves the same wherever it appears: tick to show,
 * untick to hide, hover to preview.
 *
 * It does NOT own state. The host supplies the chips and receives intent back through `onToggle`/`onPreview`; what a chip's
 * visibility means (a hidden type, a hidden predicate, a hidden axis value) is the host's business.
 */
import { labelledAs } from "../../components/accessible-attributes.js";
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
export type TChip = { id: string; label: string; checked: boolean; count?: TCounted; color?: string };

class ShuChipGroup extends ShuElement<z.ZodObject> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static properties = { name: { attribute: true }, chips: { attribute: false }, onToggle: { attribute: false }, onPreview: { attribute: false } };

	/** The group's name, shown before the chips ("types", "properties", "group by role"). */
	declare name: string;
	declare chips: TChip[];
	/** Reports a chip ticked or unticked. The host defines what visibility means. */
	declare onToggle: (id: string, checked: boolean) => void;
	/** Reports a chip hovered or its box focused (id), or the hover or the focus ending (null), so a reader on the keyboard previews
	 *  as one with a pointer does. Optional: a group without a preview doesn't pass one. */
	declare onPreview?: (id: string | null) => void;

	/** A swatch chip carries its type colour, and its text is the on-swatch ink, dark in both themes on the light palette. */
	static styles = [
		shuBaseStyles,
		css`
			:host { display: flex; align-items: center; gap: var(--shu-space-3); flex-wrap: wrap; font-size: var(--shu-font-md); }
			.name { color: var(--shu-fg-muted); }
			label.chip { display: inline-flex; align-items: center; gap: var(--shu-space-1); cursor: pointer; font-size: var(--shu-font-sm); padding: var(--shu-space-1) var(--shu-space-2); border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); color: var(--shu-fg); }
			label.chip[data-swatch] { color: var(--shu-fg-on-swatch); border-color: transparent; }
			label.chip:hover { filter: brightness(0.95); }
			label.chip input[type="checkbox"] { margin: 0; flex-shrink: 0; }
			.count { opacity: 0.7; font-size: var(--shu-font-xs); }
			.empty { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
		this.name = "";
		this.chips = [];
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

	render(): TemplateResult {
		return html`<span class="name">${this.name}:</span>
			${this.chips.length === 0 ? html`<span class="empty">none</span>` : ""}
			${this.chips.map(
				(c) =>
					html`<label
						class="chip"
						?data-swatch=${c.color !== undefined}
						style=${c.color ? `background:${c.color}` : ""}
						@mouseenter=${() => this.onPreview?.(c.id)}
						@mouseleave=${() => this.onPreview?.(null)}
						@focusin=${() => this.onPreview?.(c.id)}
						@focusout=${() => this.onPreview?.(null)}
						><input type="checkbox" ${labelledAs(c.label)} .checked=${c.checked} @change=${(e: Event) => this.toggle(c, e)} />${c.label}${
							c.count !== undefined ? html` <span class="count">(${statedTotal(c.count)})</span>` : ""
						}</label
					>`,
			)}`;
	}
}

defineElement(SHU_TAG.CHIP_GROUP, ShuChipGroup);
