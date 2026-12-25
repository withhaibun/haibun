/**
 * Follows the access level the page's route states, for a read that selects records at it: a read made at one level is made again once a reader
 * chooses another, or as its view returns to a page whose level changed. A view that starts its own read as the route changes notes it, so the read
 * isn't made twice.
 */
import type { AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { pageClock } from "../root.js";
import { routeCell } from "./route-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

export class AccessLevelController {
	/** The level the last read selected records at, undefined where the view hasn't read. */
	#readAt: AccessQueryLevel | undefined;
	/** Stops following the page's route, while the view is on the page. */
	#unfollow: (() => void) | undefined;

	/** `again` makes the read again. */
	constructor(private readonly again: () => void) {}

	/** Notes that a read starts at the page's level. */
	began(): void {
		this.#readAt = appAccessLevel();
	}

	/** Notes that the view no longer shows what a read returned, so a change of the level doesn't read. */
	forget(): void {
		this.#readAt = undefined;
	}

	/** Follows the level while the view is on the page. */
	connect(): void {
		this.#unfollow ??= routeCell().subscribe(() => void pageClock().after(0, () => this.#compare()));
		this.#compare();
	}

	/** Stops following the level, as the view leaves the page. */
	disconnect(): void {
		this.#unfollow?.();
		this.#unfollow = undefined;
	}

	#compare(): void {
		if (this.#unfollow !== undefined && this.#readAt !== undefined && this.#readAt !== appAccessLevel()) this.again();
	}
}
