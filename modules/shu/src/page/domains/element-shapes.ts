/**
 * The shapes of the elements the page drives by what they offer. A page loads more than one bundle, and each bundle defines its own
 * copy of a class, so an element another bundle defined isn't an instance of this bundle's class. A guard checks the methods and
 * fields the page calls instead.
 */
import type { TGraphPresenter, TPaneElement } from "../ports.js";

/** Whether `value` holds a function under each of `methods`. */
const holdsMethods = (value: unknown, methods: readonly string[]): boolean =>
	typeof value === "object" && value !== null && methods.every((method) => typeof Reflect.get(value, method) === "function");

/** The method through which a view states its summary. */
const SUMMARIZES = ["summarizeForContext"] as const;
/** The methods a graph presenter offers its host. */
const PRESENTER_METHODS = ["setQuads", "selectNode", "previewNodes", ...SUMMARIZES] as const;
/** The methods a pane offers the strip. */
const PANE_METHODS = ["awaitView", "setMinimized", "setMaximized", "setDocked", "setPinned", "close"] as const;

/** Whether an element is a graph presenter: an element that offers each method a host calls. */
export const isGraphPresenter = (element: Element): element is TGraphPresenter => element instanceof HTMLElement && holdsMethods(element, PRESENTER_METHODS);

/** Whether an element is a pane: an element that states whether it is docked and offers each method the strip calls. */
export const isPaneElement = (element: Element): element is TPaneElement =>
	element instanceof HTMLElement && typeof Reflect.get(element, "docked") === "boolean" && holdsMethods(element, PANE_METHODS);

/** Returns the host of the shadow root `node` is in, or null where it is in a document. */
export const shadowHostOf = (node: Node): Element | null => {
	const root = node.getRootNode();
	return root instanceof ShadowRoot ? root.host : null;
};

/** Returns each component around `element`, from the nearest out, through each shadow root between them. */
export function componentsAround(element: Element): Element[] {
	const around: Element[] = [];
	for (let at = element.parentElement ?? shadowHostOf(element); at !== null; at = at.parentElement ?? shadowHostOf(at)) if (at.localName.includes("-")) around.push(at);
	return around;
}

/** Returns the nearest element that `selector` matches, from `element` out through each shadow root that holds it, where
 *  `closest` stops at the first shadow root. */
export function closestComposed(element: Element, selector: string): Element | null {
	for (let at: Element | null = element; at !== null; at = shadowHostOf(at)) {
		const found = at.closest(selector);
		if (found !== null) return found;
	}
	return null;
}

/** Returns the first element that `selector` matches under `root`, in document order through each shadow root it holds. */
export function queryComposed(root: ParentNode, selector: string): Element | null {
	for (const element of root.querySelectorAll("*")) {
		if (element.matches(selector)) return element;
		const found = element.shadowRoot === null ? null : queryComposed(element.shadowRoot, selector);
		if (found !== null) return found;
	}
	return null;
}

/** A view that states its state and its summary, as a ShuElement of any bundle does. */
export type TSummarizedView = HTMLElement & { readonly state: Record<string, unknown>; summarizeForContext(): Record<string, unknown> | null };
/** Whether an element is a view that states its state and its summary. */
export const isSummarizedView = (element: Element | undefined): element is TSummarizedView =>
	element instanceof HTMLElement && typeof Reflect.get(element, "state") === "object" && holdsMethods(element, SUMMARIZES);

/** Whether an element is a column pane, which names its key and holds its column's view. */
export const isColumnPane = (element: Element): element is HTMLElement & { readonly columnView: Element | undefined } =>
	element instanceof HTMLElement && element.dataset.columnKey !== undefined && "columnView" in element;
