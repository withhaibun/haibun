/**
 * The plan's forecast read from the records a calendar draws: each Action the read holds, the status its row wrote, the work it
 * estimated, and the times its record counts its work starting and ending. The page states the figures this read took, so what a reader
 * weighs are the figures the page read.
 */
import { recordTimeMs, timeAfter } from "@haibun/core/lib/actuality/domains/record-time.js";
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { planForecastOf, type TPlanForecast, type TPlanRecord } from "@haibun/core/lib/records/domains/plan-forecast.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { RelOf } from "./gantt-model.js";

const STATUS = LinkRelations.ACTION_STATUS.rel;
const ESTIMATED = LinkRelations.ESTIMATED_DURATION.rel;
/** Returns the forecast of the plan whose records are among `quads`, read at `now`, or undefined where none of them states a row of a plan,
 *  which is where no record holds a status, so a calendar of records that estimate no work states no forecast. Only a record the read holds
 *  a status for is a row of the plan, which is what each row's checkbox or status link writes. */
export function effortForecastOf(quads: readonly TQuad[], relOf: RelOf, now: number): TPlanForecast | undefined {
	const rows = new Map<string, TPlanRecord>();
	const stated = (subject: string): TPlanRecord => {
		const held = rows.get(subject);
		if (held !== undefined) return held;
		const fresh: TPlanRecord = { effortMs: 0 };
		rows.set(subject, fresh);
		return fresh;
	};
	for (const quad of quads) {
		const rel = relOf(quad.predicate, quad.namedGraph);
		if (rel !== STATUS && rel !== ESTIMATED && !isSubPropertyOf(rel, LinkRelations.START_TIME.rel) && !isSubPropertyOf(rel, LinkRelations.END_TIME.rel)) continue;
		const row = stated(quad.subject);
		if (rel === STATUS) row.status = String(quad.object);
		else if (rel === ESTIMATED) row.effortMs = timeAfter(0, String(quad.object)) ?? 0;
		else if (isSubPropertyOf(rel, LinkRelations.START_TIME.rel)) row.startedMs = recordTimeMs(quad.object);
		else row.endedMs = recordTimeMs(quad.object);
	}
	const forecast = planForecastOf(rows.values(), now);
	return forecast.effortMs === 0 ? undefined : forecast;
}
