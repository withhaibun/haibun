/**
 * The accessible attributes a control carries, set on the control's element from what its element's schema states: the contract's
 * one writer of a control's label and state, which `ShuElement.controlOf(field)` binds.
 */
import { nothing } from "lit";
import { Directive, directive, PartType, type DirectiveResult, type ElementPart, type PartInfo } from "lit/directive.js";
import { ARIA_PART, type TAriaPart, type TTablePlace, type TTableRole } from "../../domains/aria.js";

class AccessibleAttributes extends Directive {
	constructor(part: PartInfo) {
		super(part);
		if (part.type !== PartType.ELEMENT) throw new Error("a control's accessible attributes bind to the control's element");
	}

	render(_attributes: Readonly<Record<string, string>>): typeof nothing {
		return nothing;
	}

	override update(part: ElementPart, [attributes]: [Readonly<Record<string, string>>]): typeof nothing {
		for (const [name, value] of Object.entries(attributes)) part.element.setAttribute(name, value);
		return nothing;
	}
}

/** Sets `attributes` on its element. */
export const accessibleAttributes = directive(AccessibleAttributes);

/** The accessible state of a control whose state a page-wide cell or a view's model holds, where the element's schema doesn't: its
 *  part, as `active` states it, and its label where its own text doesn't name it. */
export const controlState = (part: TAriaPart, active: boolean, label?: string): DirectiveResult =>
	accessibleAttributes({ [ARIA_PART[part]]: String(active), ...(label === undefined ? {} : { [ARIA_PART.label]: label }) });

/** The label of a control whose own text doesn't name what it acts on, such as "Remove" beside a file's name. */
export const labelledAs = (label: string): DirectiveResult => accessibleAttributes({ [ARIA_PART.label]: label });

/** A region whose text changes as the page reads it, such as a preview, which assistive technology reads as it changes, named `label`. */
export const liveStatus = (label: string): DirectiveResult => accessibleAttributes({ role: "status", [ARIA_PART.label]: label });

/** Hides its element from assistive technology: a decorative mark beside text that states the same, or a placeholder. */
export const decorative = (): DirectiveResult => accessibleAttributes({ "aria-hidden": "true" });

/** The role `role` of ARIA's table pattern, with the element's place in its table as `place` states it. */
export const tablePart = (role: TTableRole, place?: TTablePlace): DirectiveResult =>
	accessibleAttributes({ role, ...Object.fromEntries(Object.entries(place === undefined ? {} : place).map(([name, value]) => [`aria-${name}`, String(value)])) });
