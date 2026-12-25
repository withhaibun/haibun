/**
 * A part of a pane that an element scrolls, in pixels. A page that returns a reader to where they were draws the part before what it shows is read, so the
 * part scrolls as far as it can, and again as its content grows, until it stands where the reader left it. The reader's own input ends that.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TScrolledPart } from "../domains/entry-places.js";
import { pageObservers } from "../root.js";

/** The inputs by which a reader moves in a part themselves. */
const READER_INPUTS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

export class ElementScroll implements ReactiveController, TScrolledPart {
	readonly #scroller: () => HTMLElement | null;
	/** Where the part is to stand, undefined once it stands there. */
	#wanted: number | undefined;
	#unwatch: Array<() => void> = [];

	/** `scroller` returns the element that scrolls: `host` itself or an element it draws. */
	constructor(host: ReactiveControllerHost & HTMLElement, scroller: () => HTMLElement | null) {
		this.#scroller = scroller;
		for (const input of READER_INPUTS) host.addEventListener(input, () => this.#settled(), { capture: true, passive: true });
		host.addController(this);
	}

	at(): number {
		return this.#wanted ?? Math.round(this.#scroller()?.scrollTop ?? 0);
	}

	put(place: number): void {
		this.#wanted = place;
		this.#follow();
	}

	hostUpdated(): void {
		if (this.#wanted !== undefined) this.#follow();
	}

	hostDisconnected(): void {
		this.#settled();
	}

	/** Scrolls the part, and again as each part of its content changes its height, while it is too short to stand where it is to. */
	#follow(): void {
		for (const stop of this.#unwatch.splice(0)) stop();
		if (this.#scroll()) return;
		const scroller = this.#scroller();
		for (const content of (scroller?.shadowRoot ?? scroller)?.children ?? []) this.#unwatch.push(pageObservers().resizes(content, () => this.#scroll()));
	}

	/** Scrolls the part as far as it can. Returns whether it stands where it is to. */
	#scroll(): boolean {
		const scroller = this.#scroller();
		if (this.#wanted === undefined || scroller === null) return false;
		scroller.scrollTop = this.#wanted;
		if (scroller.scrollHeight - scroller.clientHeight < this.#wanted) return false;
		this.#settled();
		return true;
	}

	#settled(): void {
		this.#wanted = undefined;
		for (const stop of this.#unwatch.splice(0)) stop();
	}
}
