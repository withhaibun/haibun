/**
 * The one way a view draws a control that calls a step (`stepControl`), written in the control's opening tag. The control states what a press does, and where the
 * page lacks an action the press requires, it shows the lock, its title and its accessible name state the action, and a press opens the pane's access.
 */
import { nothing } from "lit";
import { directive, type ElementPart } from "lit/directive.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { ARIA_PART } from "../../domains/aria.js";
import type { OfferedStep } from "../controllers/pane-access-controller.js";
import { ElementDirective, setAccessible } from "./accessible-attributes.js";

/** The title of a control whose step the reader can't call: what the step does, that the control is locked, and the action the page lacks. The control's name
 *  states it too, since the lock is a mark that assistive technology doesn't read. */
export const lockedStepTitle = (summary: string, lacks: string): string => `${summary} (locked: this page's key doesn't hold ${lacks})`;

/** What a control says: its title, which states what a press does, and its name, where its own text doesn't name it. */
type TControlSaid = { readonly title: string; readonly name?: string };

class StepControl extends ElementDirective {
	#lock: HTMLElement | undefined;
	#press: ((event: Event) => void) | undefined;

	render(_offered: OfferedStep | undefined, _said: TControlSaid, _act: (event: Event) => void): typeof nothing {
		return nothing;
	}

	override update({ element }: ElementPart, [offered, { title, name }, act]: Parameters<this["render"]>): typeof nothing {
		const lacks = offered?.lacks;
		const said = (text: string): string => (lacks === undefined ? text : lockedStepTitle(text, lacks));
		setAccessible(element, { title: said(title), ...(name === undefined ? {} : { [ARIA_PART.label]: said(name) }) });
		if (this.#press === undefined) this.#follow(element);
		this.#press = (event) => (offered === undefined ? act(event) : offered.press(() => act(event)));
		this.#lock ??= lockMark(element.ownerDocument);
		if (lacks === undefined) this.#lock.remove();
		else if (this.#lock.parentNode === null) element.prepend(this.#lock);
		return nothing;
	}

	/** Calls the press on a click of the control, or, for a form's submit button, as its form is submitted, which Enter in an input of the form does too. */
	#follow(element: Element): void {
		const form = element.getAttribute("type") === "submit" ? element.closest("form") : null;
		form?.addEventListener("submit", (event) => {
			event.preventDefault();
			this.#press?.(event);
		});
		if (form === null) element.addEventListener("click", (event) => this.#press?.(event));
	}
}

/** The lock before a control's own content, at the size of the page's small text. Assistive technology reads the control's title and name in its place. */
function lockMark(doc: Document): HTMLElement {
	const mark = Object.assign(doc.createElement("span"), { className: "lock-mark", textContent: `${SYMBOLS.locked.glyph} ` });
	setAccessible(mark, { "aria-hidden": "true", style: "font-size: var(--shu-font-xs)" });
	return mark;
}

/** Draws its element as the control of the step `offered`, whose press performs `act`, or a control that calls no step now where `offered` is undefined. */
export const stepControl = directive(StepControl);
