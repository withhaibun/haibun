/**
 * The page's window of time, as its route states it: what a list, a search, a count and a graph read select records by, how a reader changes it, and the one
 * instant that the window's end and the page's time cursor share while the page states a window, so that playback moves the window along actuality.
 */
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { heldSaid, narrows, statedWindow, windowAt, windowLabel, windowSaid, windowWith } from "../derivations/page-window.js";
import { readerZone } from "../derivations/time-format.js";
import type { TPageWindow } from "../domains/page-window.js";
import { pageClock, timeCursor } from "../root.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import { pageDrawer } from "./page-cell-controller.js";
import { HISTORY, navigate, route, routeCell } from "./route-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

/** Returns the page's window as its route states it, or undefined where the page reads the records of every time. A page without a window, a test under
 *  Node, reads those. A render that reads it draws again as the route changes. */
export function pageWindowStated(): TPageWindow | undefined {
	if (typeof window === "undefined") return undefined;
	const stated = statedWindow(route());
	return narrows(stated) ? stated : undefined;
}

/** Returns the window a read made now selects records by, or undefined where the page reads the records of every time. */
export function pageWindow(): TTimeWindow | undefined {
	const stated = pageWindowStated();
	return stated === undefined ? undefined : windowAt(stated, pageClock().now());
}

/** Returns how the page states its window now, by its short label and in words, or undefined where the page reads the records of every time. */
export function pageWindowSaid(): { label: string; said: string } | undefined {
	const stated = pageWindowStated();
	const [now, zone] = [pageClock().now(), readerZone()];
	return stated === undefined ? undefined : { label: windowLabel(stated, now, zone), said: windowSaid(stated, now, zone) };
}

/** Returns the statement of which records the window a read was made in holds, in the reader's zone. */
export const windowHeldSaid = (held: TTimeWindow): string => heldSaid(held, pageClock().now(), readerZone());

/** What a read of the page selects records by. */
export type TPageSelection = { accessLevel: AccessQueryLevel; window: TTimeWindow | undefined };

// C-DECISION: a read that lists, searches, counts or draws records takes this selection, and any other read states `appAccessLevel` alone: the read of a record by
// its name, of its edges and of what reaches it, the records a control offers to choose from, and the count of what awaits a decision. A window would hide what
// the reader asked for by name, or a request that waits for them.
/** Returns what a list, a search, a count or a graph of the page selects its records by: the access level and the window of time the route states. */
export const pageSelection = (): TPageSelection => ({ accessLevel: appAccessLevel(), window: pageWindow() });

const instantOf = (at: string | null): number | null => (at === null ? null : Date.parse(at));
const textOf = (at: number | null): string | null => (at === null ? null : new Date(at).toISOString());

// C-DECISION: a choice of a window adds a history entry, as a choice of the access level does, so Back returns to the page at the window it was read at before.
/** Chooses the page's window, reading each list from its first page. The first choice of a span ends the window where the time cursor stands. */
export function selectWindow(patch: Partial<TPageWindow>): void {
	const at = pageWindowStated() === undefined ? { at: textOf(timeCursor.get()) } : {};
	navigate({ ...at, ...patch, offset: 0 }, { history: HISTORY.push });
}

/** Opens the setting of the page's window of time. */
export const openWindowSetting = (): void => pageDrawer.set(PAGE_DRAWER.PLAYBACK);

/** Widens the page's window to hold the instant `time`. */
export const includeInWindow = (time: number): void => selectWindow(windowWith(statedWindow(route()), time, pageClock().now()));

/** How long a move of the time cursor waits before the window's end follows it, so a scrub or a playback reads the page's lists at most once in that time. */
export const FOLLOWS_WITHIN_MS = 1000;

/**
 * Keeps the end of the page's window and the page's time cursor at one instant, until the returned call. A route that states another end moves the cursor. While the
 * page states a window, a cursor that a playback or a scrub moves takes the window's end along, in place of the current history entry. A page
 * that states no window keeps its route as the cursor moves, since the cursor then dims what is after it, and leaves no record out.
 */
export function followWindowEnd(): () => void {
	let shared: string | null = null;
	let waiting: (() => void) | undefined;
	const toCursor = (): void => {
		const { at } = route();
		if (at === shared) return;
		shared = at;
		timeCursor.set(instantOf(at));
	};
	const toRoute = (): void => {
		waiting = undefined;
		const at = timeCursor.get();
		if (pageWindowStated() === undefined || instantOf(route().at) === at) return;
		shared = textOf(at);
		navigate({ at: shared }, { history: HISTORY.replace });
	};
	const unfollows = [
		routeCell().subscribe(toCursor),
		timeCursor.subscribe(() => {
			if (pageWindowStated() !== undefined) waiting ??= pageClock().after(FOLLOWS_WITHIN_MS, toRoute);
		}),
	];
	toCursor();
	return () => {
		for (const unfollow of unfollows) unfollow();
		waiting?.();
	};
}
