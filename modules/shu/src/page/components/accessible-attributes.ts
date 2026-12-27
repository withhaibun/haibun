/**
 * The accessible attributes a control carries, set on the control's element from what its element's schema states: the contract's
 * one writer of a control's label and state, which `ShuElement.controlOf(field)` binds.
 */
import { nothing } from "lit";
import { Directive, directive, PartType, type DirectiveResult, type ElementPart, type PartInfo } from "lit/directive.js";
import { ARIA_PART, type TAriaPart, type TTablePlace, type TTableRole } from "../../domains/aria.js";

/** Sets `attributes` on `element`, and removes each of `previous` that `attributes` no longer states. */
export function setAccessible(element: Element, attributes: Readonly<Record<string, string>>, previous: Iterable<string> = []): void {
	for (const name of previous) if (!(name in attributes)) element.removeAttribute(name);
	for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

/** A directive that is written in the opening tag of the element it draws. */
export abstract class ElementDirective extends Directive {
	constructor(part: PartInfo) {
		super(part);
		if (part.type !== PartType.ELEMENT) throw new Error(`${new.target.name} was used outside an element's opening tag. Write it inside the tag of the control it describes.`);
	}
}

class AccessibleAttributes extends ElementDirective {
	#stated: string[] = [];

	render(_attributes: Readonly<Record<string, string>>): typeof nothing {
		return nothing;
	}

	override update(part: ElementPart, [attributes]: [Readonly<Record<string, string>>]): typeof nothing {
		setAccessible(part.element, attributes, this.#stated);
		this.#stated = Object.keys(attributes);
		return nothing;
	}
}

/** Sets `attributes` on its element. */
export const accessibleAttributes = directive(AccessibleAttributes);

/** The accessible state of a control whose state a page-wide cell or a view's model holds, where the element's schema doesn't: its
 *  part, as `active` states it, and its label where its own text doesn't name it. */
export const controlState = (part: TAriaPart, active: boolean, label?: string): DirectiveResult =>
	accessibleAttributes({ [ARIA_PART[part]]: String(active), ...(label === undefined ? {} : { [ARIA_PART.label]: label }) });

/** The label of a control whose own text doesn't name what it acts on, such as "Remove" beside a file's name; none where `label` is undefined. */
export const labelledAs = (label: string | undefined): DirectiveResult => accessibleAttributes(label === undefined ? {} : { [ARIA_PART.label]: label });

/** The state of the one item of a list that the page shows now, such as the link to the open column. */
export const currentAs = (current: boolean): DirectiveResult => accessibleAttributes(current ? { [ARIA_PART.current]: "true" } : {});

/** The description of an element that its label doesn't carry, as a tooltip states it; none where `description` is undefined. */
export const descriptionOf = (description: string | undefined): DirectiveResult => accessibleAttributes(description === undefined ? {} : { [ARIA_PART.description]: description });

/** A region whose text changes as the page reads it, such as a preview, which assistive technology reads as it changes, named `label`. */
export const liveStatus = (label: string): DirectiveResult => accessibleAttributes({ role: "status", [ARIA_PART.label]: label });

/** The role of an element whose tag doesn't state it, with the label it carries where it has one. */
export const roleOf = (role: string, label?: string): DirectiveResult => accessibleAttributes({ role, ...(label === undefined ? {} : { [ARIA_PART.label]: label }) });

/** A dialog's or a figure's part: a dialog is modal while it is expanded, and the element is named `label` where it has a name. */
export const frameRole = (expanded: boolean, label?: string): DirectiveResult =>
	accessibleAttributes({ role: expanded ? "dialog" : "figure", ...(expanded ? { "aria-modal": "true" } : {}), ...(label === undefined ? {} : { [ARIA_PART.label]: label }) });

/** A text input that offers a list: whether the list `list` is open, and the option `focused` the keys focus, each by its id in the input's own root. */
export const comboboxPart = (list: string, open: boolean, focused: string | undefined): DirectiveResult =>
	accessibleAttributes({
		role: "combobox",
		"aria-autocomplete": "list",
		[ARIA_PART.expanded]: String(open),
		...(open ? { "aria-controls": list } : {}),
		...(focused === undefined ? {} : { "aria-activedescendant": focused }),
	});

/** An option of a listbox, selected where the listbox chooses it, with the id a combobox names it by where it has one. */
export const optionPart = (selected: boolean, id?: string): DirectiveResult =>
	accessibleAttributes({ role: "option", ...(id === undefined ? {} : { id }), [ARIA_PART.selected]: String(selected) });

/** A vertical scrollbar's part, standing at `now` of `max` from 0. */
export const scrollbarPart = (max: number, now: number): DirectiveResult =>
	accessibleAttributes({ role: "scrollbar", "aria-orientation": "vertical", "aria-valuemin": "0", "aria-valuemax": String(max), "aria-valuenow": String(now) });

/** States the value of a range control as `text`, where the control's number is a place among the values it offers. */
export const valuedAs = (text: string): DirectiveResult => accessibleAttributes({ "aria-valuetext": text });

/** Hides its element from assistive technology: a decorative mark beside text that states the same, or a placeholder. */
export const decorative = (): DirectiveResult => accessibleAttributes({ "aria-hidden": "true" });

/** The role `role` of ARIA's table pattern, with the element's place in its table as `place` states it. */
export const tablePart = (role: TTableRole, place?: TTablePlace): DirectiveResult =>
	accessibleAttributes({ role, ...Object.fromEntries(Object.entries(place === undefined ? {} : place).map(([name, value]) => [`aria-${name}`, String(value)])) });
