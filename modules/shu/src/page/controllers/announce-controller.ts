/**
 * Announces what a view shows to the page's live region (review A5). A view states the text it renders where a reader would hear a
 * change, and the controller announces it after the view updates, where the text changed, so a view renders without a side effect
 * and a text it shows again isn't announced again.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { SHU_EVENT } from "../../domains/elements.js";
import type { TAnnouncement, TPoliteness } from "../../domains/announcement.js";

/** Announces `announcement` to the page's live region of its politeness. */
export const announce = (announcement: TAnnouncement): void => {
	document.dispatchEvent(new CustomEvent(SHU_EVENT.ANNOUNCE, { detail: announcement }));
};

export class AnnounceController implements ReactiveController {
	#shown = "";
	#announced = "";

	constructor(
		host: ReactiveControllerHost,
		private readonly politeness: TPoliteness,
	) {
		host.addController(this);
	}

	/** States the text the view renders now, and returns it for the view's template. */
	holds(text: string): string {
		this.#shown = text;
		return text;
	}

	hostUpdated(): void {
		if (this.#shown === this.#announced) return;
		this.#announced = this.#shown;
		if (this.#shown !== "") announce({ text: this.#shown, politeness: this.politeness });
	}
}
