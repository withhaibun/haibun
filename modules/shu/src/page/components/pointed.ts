/**
 * What a reader points at: an element the pointer moves onto, or one the keyboard focus enters, until either leaves it. A page that scrolls or
 * lays out again moves its elements under a pointer that rests, and the browser then enters the element that came to stand there, without a
 * move. The reader didn't point at that element, so a view reads what is pointed at from the pointer's moves, never from the browser's
 * enter events.
 */
import { nothing } from "lit";
import { AsyncDirective } from "lit/async-directive.js";
import { directive, type ElementPart } from "lit/directive.js";

/** Reports to `report`, as it changes, what a reader points at within `element`: what `of` reads from the event of a move or a focus there, and
 *  undefined once the pointer or the focus leaves the element. An event `of` reads nothing from, such as a move between two entries, keeps
 *  what was pointed at, and one it reads null from points at none. A pointer that comes to the element reports it anew as it moves, since the pointer may come from another element
 *  that ended a preview they share while the focus stayed here. Returns the function that ends what is pointed at, for an element the page takes away. */
export function onPointed<T>(element: Element, of: (e: Event) => T | undefined, report: (at: T | undefined) => void): () => void {
	let at: T | undefined;
	let arrived = false;
	const point = (next: T | undefined): void => {
		if (next === at) return;
		at = next;
		report(at);
	};
	const end = (): void => point(undefined);
	const read = (e: Event): T | undefined => {
		const next = of(e);
		return next === undefined ? at : next;
	};
	element.addEventListener("focusin", (e) => point(read(e)));
	element.addEventListener("pointerenter", () => {
		arrived = true;
	});
	element.addEventListener("pointermove", (e) => {
		const next = read(e);
		if (arrived) at = undefined;
		arrived = false;
		point(next);
	});
	element.addEventListener("pointerleave", end);
	element.addEventListener("focusout", (e) => {
		const { relatedTarget } = e as FocusEvent;
		if (!(relatedTarget instanceof Node && element.contains(relatedTarget))) end();
	});
	return end;
}

class PointedAt extends AsyncDirective {
	#what: unknown;
	#report: ((pointed: boolean) => void) | undefined;
	#end: (() => void) | undefined;

	render(_what: unknown, _report: ((pointed: boolean) => void) | undefined): typeof nothing {
		return nothing;
	}

	override update({ element }: ElementPart, [what, report]: Parameters<this["render"]>): typeof nothing {
		if (what !== this.#what) this.#end?.();
		this.#what = what;
		this.#report = report;
		this.#end ??= onPointed(
			element,
			() => true,
			(at) => this.#report?.(at === true),
		);
		return nothing;
	}

	protected override disconnected(): void {
		this.#end?.();
	}
}

/** Reports whether a reader points at its element, which stands for `what`: an element that comes to stand for something else, or leaves the
 *  page, while it is pointed at isn't pointed at any more. */
export const pointedAt = directive(PointedAt);
