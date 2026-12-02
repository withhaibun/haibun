/**
 * Computes the mark for an event row on a timeline: an emoji icon and a colour. Every view marks rows through this module,
 * so a rail and a timeline mark the same rows the same way.
 *
 * A row holds what actuality recorded, so an outcome here is the outcome a step's record states. These functions read only
 * the fields `TPartialEvent` declares and a step's `in`. An event that doesn't match a case gets the default mark.
 */
import {
	ICON_FEATURE,
	ICON_SCENARIO,
	ICON_STEP_PROSE,
	ICON_LOG_INFO,
	ICON_LOG_WARN,
	ICON_LOG_ERROR,
	ICON_DEFAULT,
	ICON_ARTIFACT,
	MAYBE_CHECK_NO,
	RETURNED_TO_CALLER,
	isHandedOutEvent,
	isNestedEvent,
	isProseStep,
	RECORDED_STATUS,
	EVENT_KIND,
	EVENT_TYPE,
	LIFECYCLE_STAGE,
} from "@haibun/core/lib/domains/protocol.js";
import { MARK_COLOUR, STATUS_MARKS, type TEventMarkerStyle } from "./status-mark.js";

type TPartialEvent = { kind?: string; type?: string; status?: string; level?: string; stage?: string; id?: string; in?: string; actionName?: string };

export function eventMarkerStyle(event: unknown): TEventMarkerStyle {
	const e = event as TPartialEvent;
	if (e.kind === EVENT_KIND.lifecycle) {
		if (e.type === EVENT_TYPE.feature) return { color: MARK_COLOUR.feature, icon: ICON_FEATURE };
		if (e.type === EVENT_TYPE.scenario) return { color: MARK_COLOUR.scenario, icon: ICON_SCENARIO };
		if (e.type === EVENT_TYPE.step) {
			// A nested call's failure is part of its line's proof, and its line's record states whether the proof holds. A
			// handed-out call returns its failure to its caller. EventFormatter.getStatusIcon applies the same rule, so a mark
			// doesn't show a failure where the log doesn't.
			if (e.status === RECORDED_STATUS.failed && isNestedEvent(e)) return { color: MARK_COLOUR.undecided, icon: MAYBE_CHECK_NO };
			if (e.status === RECORDED_STATUS.failed && isHandedOutEvent(e)) return { color: MARK_COLOUR.undecided, icon: RETURNED_TO_CALLER };
			// Prose doesn't state an outcome, so a prose step that ended isn't marked with a verdict. A caller that marks a status
			// alone doesn't pass a line.
			if (e.status === RECORDED_STATUS.completed && e.in !== undefined && isProseStep(e)) return { color: MARK_COLOUR.undecided, icon: ICON_STEP_PROSE };
			const marked = STATUS_MARKS.get(e.status);
			return marked === undefined ? { color: MARK_COLOUR.undecided, icon: ICON_DEFAULT } : marked;
		}
	}
	if (e.kind === EVENT_KIND.log) {
		if (e.level === "error") return { color: MARK_COLOUR.fault, icon: ICON_LOG_ERROR };
		if (e.level === "warn") return { color: MARK_COLOUR.pending, icon: ICON_LOG_WARN };
		if (e.level === "info") return { color: MARK_COLOUR.info, icon: ICON_LOG_INFO };
		return { color: MARK_COLOUR.undecided, icon: ICON_DEFAULT };
	}
	if (e.kind === "artifact") return { color: MARK_COLOUR.artifact, icon: ICON_ARTIFACT };
	return { color: MARK_COLOUR.undecided, icon: ICON_DEFAULT };
}

/**
 * Returns the mark for an event, or undefined where the event doesn't get one.
 *
 * A surface calls this to mark an event. This one call determines whether an event gets a mark and what the mark looks
 * like, so a rail, a track and every other surface mark the same events the same way. A surface determines only the
 * mark's position: a moment along a time axis or a row's place in a log.
 */
export function markFor(event: unknown): TEventMarkerStyle | undefined {
	return shouldMarkEvent(event) ? eventMarkerStyle(event) : undefined;
}

/**
 * Determines whether an event gets a slider mark. Error and warning logs, artifacts, feature and scenario starts, failed
 * lifecycle events and steps whose text doesn't start with a lowercase letter get a mark. Technical steps, other logs and
 * other events don't get a mark, so the slider's marks stay distinct.
 */
function shouldMarkEvent(event: unknown): boolean {
	const e = event as TPartialEvent;
	if (e.kind === "artifact" || (e.kind === EVENT_KIND.log && (e.level === "error" || e.level === "warn"))) return true;
	if (e.kind !== EVENT_KIND.lifecycle) return false;
	if (e.status === RECORDED_STATUS.failed) return true;
	// A feature's or a scenario's start marks it once; its end carries its id again, so it doesn't mark it a second time.
	if (e.type === EVENT_TYPE.feature || e.type === EVENT_TYPE.scenario) return e.stage !== LIFECYCLE_STAGE.end;
	// Each step is one row. A reader looks for the prose steps on a rail.
	return e.type === EVENT_TYPE.step && isProseStep(e);
}

/**
 * Returns the mark for a division of actuality from the events it holds and the count of each.
 *
 * A view shows actuality of any length as divisions rather than records, so each division gets one mark. A division
 * that holds an event marked as a fault marks as a fault, so the successes around a single failure don't hide it. Any
 * other division takes the style of the held entry with the largest count. `eventMarkerStyle` determines the fault style
 * and which events get it, so a division and a row mark a failure the same way.
 *
 * Returns undefined for a division that doesn't hold an event, so an empty stretch of actuality draws as empty.
 */
export function bucketMarkerStyle(held: ReadonlyArray<{ event: unknown; count: number }>): TEventMarkerStyle | undefined {
	const styled = held.filter(({ count }) => count > 0).map(({ event, count }) => ({ style: eventMarkerStyle(event), count }));
	if (styled.length === 0) return undefined;
	const failing = styled.filter(({ style }) => style.color === MARK_COLOUR.fault);
	const among = failing.length > 0 ? failing : styled;
	// Selects the style of the entry with the largest count. A tie selects the entry whose icon sorts first, so the same
	// counts give the same mark in any read order.
	return among.reduce((most, one) => (one.count > most.count || (one.count === most.count && one.style.icon < most.style.icon) ? one : most)).style;
}
