/**
 * Computes the mark for an event row on a timeline: an emoji icon and a colour. Every view marks rows through this module,
 * so a rail and a timeline mark the same rows the same way.
 *
 * A row holds what actuality recorded, so an outcome here is the outcome a step's record states. These functions read only
 * the fields `TPartialEvent` declares. An event that doesn't match a case gets the default mark.
 */
import {
	ICON_FEATURE,
	ICON_SCENARIO,
	ICON_DEFAULT,
	ICON_ARTIFACT,
	LOG_LEVEL_ICONS,
	STATUS_ICONS,
	isProseStep,
	statusIcon,
	RECORDED_STATUS,
	EVENT_KIND,
	EVENT_TYPE,
	LIFECYCLE_STAGE,
	HAIBUN_LOG_LEVELS,
} from "@haibun/core/lib/domains/protocol.js";
import { MARK_COLOUR, type TEventMarkerStyle } from "./status-mark.js";

type TPartialEvent = { kind?: string; type?: string; status?: string; level?: string; stage?: string; id?: string; actionName?: string };

/** The colour of each mark of a status that isn't undecided: a line under way, one that passed, and one that failed. */
const STATUS_COLOURS: ReadonlyMap<string, string> = new Map([
	[STATUS_ICONS[RECORDED_STATUS.running], MARK_COLOUR.pending],
	[STATUS_ICONS[RECORDED_STATUS.failed], MARK_COLOUR.fault],
	[STATUS_ICONS[RECORDED_STATUS.completed], MARK_COLOUR.ok],
]);
/** The colour of each log level's mark that isn't undecided. */
const LEVEL_COLOURS: ReadonlyMap<string, string> = new Map([
	[LOG_LEVEL_ICONS.info, MARK_COLOUR.info],
	[LOG_LEVEL_ICONS.warn, MARK_COLOUR.pending],
	[LOG_LEVEL_ICONS.error, MARK_COLOUR.fault],
]);
/** The mark `icon` in its colour of `colours`, and undecided where they don't state one. */
const marked = (icon: string, colours: ReadonlyMap<string, string>): TEventMarkerStyle => ({ color: colours.get(icon) ?? MARK_COLOUR.undecided, icon });

export function eventMarkerStyle(event: unknown): TEventMarkerStyle {
	const e = event as TPartialEvent;
	if (e.kind === EVENT_KIND.lifecycle) {
		if (e.type === EVENT_TYPE.feature) return { color: MARK_COLOUR.feature, icon: ICON_FEATURE };
		if (e.type === EVENT_TYPE.scenario) return { color: MARK_COLOUR.scenario, icon: ICON_SCENARIO };
		if (e.type === EVENT_TYPE.step) return marked(statusIcon(e), STATUS_COLOURS);
	}
	if (e.kind === EVENT_KIND.log) {
		const level = HAIBUN_LOG_LEVELS.find((one) => one === e.level);
		if (level !== undefined) return marked(LOG_LEVEL_ICONS[level], LEVEL_COLOURS);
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
