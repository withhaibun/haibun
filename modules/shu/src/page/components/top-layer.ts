/**
 * The browser's top layer, which draws above every stacking context of the page: an element shown whole over the page enters it as a
 * popover, without leaving its place in the document. "manual" keeps the browser from closing it on a press elsewhere, so its owner
 * closes it by its control and by Escape.
 */

/** Shows `el` in the top layer. */
export function enterTopLayer(el: HTMLElement): void {
	el.setAttribute("popover", "manual");
	if (!el.matches(":popover-open")) el.showPopover();
}

/** Returns `el` to its place in the page. */
export function leaveTopLayer(el: HTMLElement): void {
	if (!el.hasAttribute("popover")) return;
	el.hidePopover(); // an element taken out of the document has left the top layer already, and hiding it does nothing
	el.removeAttribute("popover");
}
