/** Places an open popover at the control that opens it: under it, or over it where the viewport doesn't have room below. */
export function placeAt(popover: HTMLElement, anchor: HTMLElement, leastWidth = 0): void {
	const rect = anchor.getBoundingClientRect();
	popover.style.left = `${rect.left}px`;
	popover.style.minWidth = `${Math.max(rect.width, leastWidth)}px`;
	const below = window.innerHeight - rect.bottom;
	popover.style.top = below < popover.offsetHeight && rect.top > below ? `${Math.max(0, rect.top - popover.offsetHeight)}px` : `${rect.bottom}px`;
}
