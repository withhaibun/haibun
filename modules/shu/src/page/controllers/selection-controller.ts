/**
 * Follows what the page's route states of which records a read selects: the access level, and for a read that takes the page's window of time, that window.
 * A read made at one selection is made again once a reader chooses another, or as its view returns to a page whose selection changed. A read of a window
 * that ends now is made again as the window moves. A view that starts its own read as the route changes notes it, so the read isn't made twice.
 */
import { LONGEST_TIMER_MS } from "@haibun/core/lib/domains/timers.js";
import { spanMs } from "../derivations/page-window.js";
import { pageClock } from "../root.js";
import { routeCell } from "./route-controller.js";
import { appAccessLevel } from "./view-query-controller.js";
import { FOLLOWS_WITHIN_MS, pageWindowStated } from "./page-window-controller.js";

/** Whether a read selects its records by the page's window as well as by its access level, asked as the read begins. */
export type TTakesWindow = () => boolean;

/** Whether the read selects by the level alone, as a read of a record a reader names does. */
export const LEVEL_ALONE: TTakesWindow = () => false;
/** Whether the read selects by the level and the window, as a read of a list does. */
export const LEVEL_AND_WINDOW: TTakesWindow = () => true;

// C-DECISION: a window that ends now has moved once a tenth of its span passed, so a list of the last hour holds at most six minutes too many while nothing is
// written, and a read of a long span isn't repeated for a change its reader can't see. A short span's read waits as long as the window's end does to follow
// the time cursor.
const MOVES_PER_SPAN = 10;

export class SelectionController {
	/** What the last read selected records by, undefined where the view hasn't read. */
	#readBy: string | undefined;
	/** Stops following the page's route, while the view is on the page. */
	#unfollow: (() => void) | undefined;
	/** Cancels the read again of a window that moves with the time. */
	#still: (() => void) | undefined;

	/** `again` makes the read again, and `takesWindow` returns whether the read selects by the page's window. */
	constructor(
		private readonly again: () => void,
		private readonly takesWindow: TTakesWindow,
	) {}

	/** Notes that a read starts at what the page's route states. */
	began(): void {
		this.#readBy = this.#stated();
		this.#moves();
	}

	/** Notes that the view no longer shows what a read returned, so a change of the selection doesn't read. */
	forget(): void {
		this.#readBy = undefined;
		this.#still?.();
	}

	/** Follows the selection while the view is on the page. */
	connect(): void {
		this.#unfollow ??= routeCell().subscribe(() => void pageClock().after(0, () => this.#compare()));
		if (this.#readBy !== undefined) this.#moves();
		this.#compare();
	}

	/** Stops following the selection, as the view leaves the page. */
	disconnect(): void {
		this.#unfollow?.();
		this.#unfollow = undefined;
		this.#still?.();
	}

	/** The selection of a read made now, as text. */
	#stated(): string {
		return JSON.stringify([appAccessLevel(), this.takesWindow() ? pageWindowStated() : undefined]);
	}

	#compare(): void {
		if (this.#unfollow !== undefined && this.#readBy !== undefined && this.#readBy !== this.#stated()) this.again();
	}

	/** Makes the read again once the window it was made at has moved, where the window ends now. */
	#moves(): void {
		this.#still?.();
		const stated = this.takesWindow() ? pageWindowStated() : undefined;
		const span = stated === undefined || stated.at !== null ? undefined : spanMs(stated.span);
		const moved = span === undefined ? undefined : Math.min(Math.max(span / MOVES_PER_SPAN, FOLLOWS_WITHIN_MS), LONGEST_TIMER_MS);
		this.#still = moved === undefined ? undefined : pageClock().after(moved, () => this.#unfollow !== undefined && this.again());
	}
}
