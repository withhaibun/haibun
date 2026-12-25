/**
 * Reports what the browser observes of the page to actuality: each script and each request the page's
 * policies refuse, as a failure that states what was refused and what a page runs and reaches, and each long animation frame, as `PAGE_LONG_FRAME_BLIP`
 * attributed to its longest script.
 */
import { recordClientBlip, type TBlipChannel } from "./client-blips.js";
import { PAGE_LONG_FRAME_BLIP, scriptOf } from "../../domains/blips.js";
import { WHAT_A_PAGE_MAY, refusal } from "../derivations/policy-refusal.js";
import type { TClientLog, TPageObservers } from "../ports.js";

/** The source a refusal is reported under. */
const REFUSALS_SOURCE = "content-security-policy";

/** Reports each script and each request the page's policies refuse after the call. */
export function reportPolicyRefusals(observers: TPageObservers, log: TClientLog): void {
	observers.policyRefusals((event) => log.failure(REFUSALS_SOURCE, refusal(event), new Error(WHAT_A_PAGE_MAY)));
}

/** Records each long animation frame of the page, including the frames before the call. Returns whether the browser
 *  reports long frames. */
export function recordLongFrames(observers: TPageObservers, blips: () => TBlipChannel): boolean {
	return observers.longFrames((frame) => {
		const render = frame.renderStart > 0 ? frame.startTime + frame.duration - frame.renderStart : 0;
		recordClientBlip(blips(), PAGE_LONG_FRAME_BLIP, frame.duration, { blocking: frame.blockingDuration, render, script: scriptOf(frame) });
	});
}
