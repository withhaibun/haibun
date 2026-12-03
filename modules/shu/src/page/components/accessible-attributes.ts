/**
 * The accessible attributes a control carries, set on the control's element from what its element's schema states: the contract's
 * one writer of a control's label and state, which `ShuElement.controlOf(field)` binds.
 */
import { nothing } from "lit";
import { Directive, directive, PartType, type ElementPart, type PartInfo } from "lit/directive.js";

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
