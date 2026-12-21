/** The view of the page of once-pages, which the page loads from its own chunk. */
import { VIEW_OPENED } from "./labels.ts";

/** Draws the view at the end of `within`. */
export function drawView(within: HTMLElement): void {
	const stated = document.createElement("p");
	stated.textContent = VIEW_OPENED;
	within.append(stated);
}
