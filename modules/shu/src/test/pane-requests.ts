/** The panes a test opens, as the page's pane machine takes each request. */
import { pagePanes, panesHeld } from "../page/root.js";
import type { TRoutePatch } from "../page/domains/route.js";
import { PANES_EVENT } from "../page/machines/panes.js";
import type { DesiredPane } from "../page/derivations/pane-kinds.js";
import type { TPaneHooks } from "../page/pipelines/panes.js";

/** Follows the requests the page's pane machine takes, in order, until `stop` is called. `beside` returns what the requests state of the route beside the
 *  panes, which the page's next pass writes with them. */
export function followPaneRequests(): { requested: DesiredPane[]; beside: () => TRoutePatch | undefined; stop: () => void } {
	const requested: DesiredPane[] = [];
	const stop = pagePanes().follow((move) => {
		if (move.event.type === PANES_EVENT.REQUEST) requested.push(move.event.pane);
	});
	return { requested, beside: () => panesHeld().unwritten?.route, stop };
}

/** The hooks of a test page, whose views its tests define by importing them, and whose views aren't given their pane's data. */
export const IMPORTED_VIEWS: TPaneHooks = { load: () => Promise.resolve(), attach: {} };
