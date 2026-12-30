/**
 * The addresses that steps returned for views, which the page holds by each step's path as their ends arrive. The page follows such an address at once
 * or leaves its view where its reader has it, and the call that returned it offers it as a link either way, so its reader reaches the view by a press.
 */
import type { ReactiveControllerHost } from "lit";
import { parseRecordName } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { liveCallsIn, shownLinks } from "../root.js";
import { SignalController } from "./signal-controller.js";

const keyOf = (path: readonly number[]): string => path.join(".");

/** Holds the address `href` that the step at `path` returned, as its end arrives. */
export const holdShownLink = (path: readonly number[], href: string): void => shownLinks.set({ ...shownLinks.get(), [keyOf(path)]: href });

/** Notes the actuality feature that records the call whose record is `recordId`, a call of a turn this page sent, which the ends the page follows are of. */
export function noteLiveCall(recordId: string): void {
	const actuality = parseRecordName(recordId)?.actuality;
	if (actuality !== undefined && actuality !== liveCallsIn.get()) liveCallsIn.set(actuality);
}

/** A view's handle to the addresses steps returned: the view draws again as one arrives. */
export class ShownLinksController extends SignalController<Readonly<Record<string, string>>> {
	constructor(host: ReactiveControllerHost) {
		super(host, shownLinks, () => host.requestUpdate());
	}

	/** The address the step whose record is `recordId` returned for a view, or undefined where it returned none. A step's path repeats in each
	 *  actuality feature, so a record of another feature than the one the page's turns call in is offered nothing. */
	of(recordId: string): string | undefined {
		const name = parseRecordName(recordId);
		return name === undefined || name.actuality !== liveCallsIn.get() ? undefined : shownLinks.get()[keyOf(name.path)];
	}
}
