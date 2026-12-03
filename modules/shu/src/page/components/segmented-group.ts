/**
 * A choice of one value among a few, as a segmented group of buttons: the group is labelled, and the button of the chosen value is
 * pressed. A view whose choice is a field of its state calls ShuElement's `segmentedChoice`, which labels the group from the field's schema.
 */
import { html, nothing, type TemplateResult } from "lit";

/** One value a segmented group offers: the value, the button's text, and optionally its title and test id. */
export type TSegmentedChoice<T extends string> = { value: T; label: string; title?: string; testId?: string };

/** Returns the group labelled `label` offering `options`, with the button of `chosen` pressed and `pick` called with a pressed value. */
export const segmentedGroup = <T extends string>(
	label: string,
	options: readonly TSegmentedChoice<T>[],
	chosen: T | undefined,
	pick: (v: T) => void,
	testId?: string,
): TemplateResult =>
	html`<span class="group" role="group" aria-label=${label} data-testid=${testId ?? nothing}>${options.map(
		(o) =>
			html`<button type="button" data-value=${o.value} aria-pressed=${String(o.value === chosen)} title=${o.title ?? nothing} data-testid=${o.testId ?? nothing} @click=${() => pick(o.value)}>${o.label}</button>`,
	)}</span>`;
