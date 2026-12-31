/**
 * A choice of one value among a few, as a segmented group of buttons: the group is labelled, and the button of the chosen value is
 * pressed. A view whose choice is a field of its state calls ShuElement's `segmentedChoice`, which labels the group from the field's schema.
 */
import type { TPageConcern } from "../../domains/concern-targets.js";
import { html, nothing, type TemplateResult } from "lit";

/** One value a segmented group offers: the value, the button's text, and optionally its title and page target. */
export type TSegmentedChoice<T extends string> = { value: T; label: string; title?: string; concern?: TPageConcern };

/** Returns the group labelled `label` offering `options`, with the button of `chosen` pressed and `pick` called with a pressed value. */
export const segmentedGroup = <T extends string>(
	label: string,
	options: readonly TSegmentedChoice<T>[],
	chosen: T | undefined,
	pick: (v: T) => void,
	concern?: TPageConcern,
): TemplateResult =>
	html`<span class="segmented" role="group" aria-label=${label} data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing}>${options.map(
		(o) =>
			html`<button type="button" data-value=${o.value} aria-pressed=${String(o.value === chosen)} title=${o.title ?? nothing} data-concern=${o.concern?.concern ?? nothing} data-concern-key=${o.concern?.key ?? nothing} @click=${() => pick(o.value)}>${o.label}</button>`,
	)}</span>`;
