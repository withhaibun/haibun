/**
 * The work a record states for itself, read from its statements by each statement's relation and the upper relation it is declared under
 * (`isSubPropertyOf`): its `schema:actionStatus`, the times it counts its work starting (`schema:startTime` and below) and ending
 * (`schema:endTime` and below), its duration (`schema:duration`), its worker (`schema:agent`), the work it estimates (`hbn:estimatedDuration`), its prerequisites
 * (`time:intervalAfter` and below, such as `dcterms:requires`), the time it is planned to start
 * (`schema:scheduledTime`), and the span a schedule forecasts it at. A view, a plan's reader and a
 * forecast each read a record's work here, so a relation a vocabulary declares under one of these is read the same way everywhere.
 */
import { LinkRelations, isSubPropertyOf } from "../../domains/link-relations.js";
import { recordTimeMs, timeAfter } from "../../actuality/domains/record-time.js";
import type { TSpan } from "./task-schedule.js";

/** A statement of a record: the relation it states, and its value. */
export type TStatement = readonly [rel: string, value: unknown];

/** The work a record states: its status, the times it counts its work starting and ending, the work it estimates in ms and as it
 *  states it, its duration, its worker, its prerequisites by id, the time it is planned to start, and its forecast span. A record that states no estimate estimates no work. */
export type TWorkFields = {
	status?: string;
	starts: number[];
	ends: number[];
	duration?: string;
	agent?: string;
	estimatedDuration?: string;
	effortMs: number;
	requires: string[];
	scheduled?: number;
	forecast?: TSpan;
};

/** Returns the time a value states, or undefined where it isn't one. */
const timeOf = (value: unknown): number | undefined => {
	const at = recordTimeMs(value);
	return Number.isNaN(at) ? undefined : at;
};

/** Returns the work `statements` state of their record. */
export function workFieldsOf(statements: Iterable<TStatement>): TWorkFields {
	const work: TWorkFields = { starts: [], ends: [], effortMs: 0, requires: [] };
	let forecastStart: number | undefined;
	let forecastEnd: number | undefined;
	for (const [rel, value] of statements) {
		if (isSubPropertyOf(rel, LinkRelations.ACTION_STATUS.rel)) work.status = String(value);
		else if (isSubPropertyOf(rel, LinkRelations.START_TIME.rel)) work.starts.push(...[timeOf(value)].flatMap((at) => (at === undefined ? [] : [at])));
		else if (isSubPropertyOf(rel, LinkRelations.END_TIME.rel)) work.ends.push(...[timeOf(value)].flatMap((at) => (at === undefined ? [] : [at])));
		else if (isSubPropertyOf(rel, LinkRelations.DURATION.rel)) work.duration = String(value);
		else if (isSubPropertyOf(rel, LinkRelations.AGENT.rel) && typeof value === "string") work.agent = value;
		else if (isSubPropertyOf(rel, LinkRelations.ESTIMATED_DURATION.rel)) {
			work.estimatedDuration = String(value);
			work.effortMs = timeAfter(0, work.estimatedDuration) ?? 0;
		} else if (rel === LinkRelations.FORECAST_START.rel) forecastStart = timeOf(value);
		else if (rel === LinkRelations.FORECAST_END.rel) forecastEnd = timeOf(value);
		else if (isSubPropertyOf(rel, LinkRelations.SCHEDULED_TIME.rel)) work.scheduled = timeOf(value);
		else if (isSubPropertyOf(rel, LinkRelations.INTERVAL_AFTER.rel) && typeof value === "string") work.requires.push(value);
	}
	return forecastStart === undefined || forecastEnd === undefined ? work : { ...work, forecast: { start: forecastStart, end: forecastEnd } };
}
