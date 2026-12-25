/**
 * The controls a view draws under one accessible name that lead to different places. WCAG 2.4.9 (Link Purpose, Link Only) asks that a link's name alone
 * states where it leads, and the page holds a button and a disclosure to the same: a name a reader meets twice names one thing. A link that repeats with one
 * destination, as a type's name in a table does, is one thing drawn twice, not two controls under one name.
 */
import { LitElement } from "lit";
import { ARIA_PART } from "../domains/aria.js";

const CONTROL = "a[href], button, summary, [role=button], [role=link]";

/** What a view draws under `node`, in order, through the shadow root of each element it holds. A child a view is given and shows in its slot is a view of its own, as a
 *  pane's is, so it isn't followed. A closed disclosure draws its summary alone. */
function* drawnUnder(node: Element | ShadowRoot): Generator<Element> {
	const closed = node instanceof HTMLDetailsElement && !node.open;
	for (const child of node.children) {
		if (child.hasAttribute("hidden") || (closed && child.localName !== "summary")) continue;
		yield child;
		yield* drawnUnder(child.shadowRoot ?? child);
	}
}

/** The text `node` draws, through the shadow roots it holds, without what it hides from an assistive reader. */
const textOf = (node: Node): string => {
	if (node instanceof Text) return node.data;
	if (node instanceof Element && (node.getAttribute("aria-hidden") === "true" || ["style", "script"].includes(node.localName))) return "";
	return [...((node instanceof Element ? node.shadowRoot : null) ?? node).childNodes].map(textOf).join("");
};

/** The name a reader meets a control by: its label, else its text, else its title. */
const nameOf = (control: Element): string => (control.getAttribute(ARIA_PART.label) ?? (textOf(control).trim() || control.getAttribute("title") || "")).replace(/\s+/g, " ").trim();

/** Where a control leads: a link to its address, and another control to what its page target names. */
const leadsTo = (control: Element): string => control.getAttribute("href") ?? `${control.getAttribute("data-concern")} ${control.getAttribute("data-concern-key")}`;

/** Returns each name under which `view` draws controls that lead to different places, with those places, so a fixture that repeats a name refuses here.
 *  A name with no text, such as an icon's own glyph, isn't a repeat of another view's, since a view answers for its own controls. */
export function repeatedControls(view: Element): { name: string; leadsTo: string[] }[] {
	const places = new Map<string, Set<string>>();
	for (const drawn of drawnUnder(view.shadowRoot ?? view)) if (drawn.matches(CONTROL)) places.set(nameOf(drawn), (places.get(nameOf(drawn)) ?? new Set()).add(leadsTo(drawn)));
	return [...places].filter(([name, led]) => name !== "" && led.size > 1).map(([name, led]) => ({ name, leadsTo: [...led] }));
}

/** The views a test drew, as each one's element rendered it last, collected through every element `LitElement` renders. */
export class DrawnViews {
	readonly #drawn = new Set<LitElement>();

	constructor() {
		LitElement.addInitializer((element) => (element as LitElement).addController({ hostUpdated: () => void this.#drawn.add(element as LitElement) }));
	}

	/** Returns the views drawn since the last call: an element that stands in the document, or a slot of another, once each. */
	take(): LitElement[] {
		const slotted = (element: Element): boolean => element.parentElement !== null && (element.parentElement.shadowRoot !== null || slotted(element.parentElement));
		const views = [...this.#drawn].filter((element) => !(element.getRootNode() instanceof ShadowRoot) || slotted(element));
		this.#drawn.clear();
		return views;
	}
}
