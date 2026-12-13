/**
 * What a calendar's summary states of the records the view draws: the records, the work they estimate, and the finish that work
 * forecasts. Each figure is read from those records alone, so a narrowed view states the figures of what it narrowed to, and each
 * names the records it is read from, so a reader opens and checks them.
 */
import { recordTimeMs, timeAfter } from "@haibun/core/lib/actuality/domains/record-time.js";
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { forecastRecordsOf, planForecastOf, type TForecastPart, type TPlanForecast, type TPlanRecord } from "@haibun/core/lib/records/domains/plan-forecast.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { RelOf } from "./gantt-model.js";
import { isReference, type SceneNode } from "./node-presenters.js";

const STATUS = LinkRelations.ACTION_STATUS.rel;
const ESTIMATED = LinkRelations.ESTIMATED_DURATION.rel;
const AGENT = LinkRelations.AGENT.rel;
/** What the records a view draws state together: the records, the work they estimate with the records that estimate it, and the finish
 *  their unfinished work forecasts with the records each of its figures is read from, absent where they state no work to forecast. */
export type TDrawnSummary = {
	records: TRecordName[];
	effort: { ms: number; records: TRecordName[] };
	forecast?: TPlanForecast & { records: Record<TForecastPart["of"], TRecordName[]> };
};

/** A drawn record's own statements, which its figures are read from. */
type TRow = TPlanRecord & { name: TRecordName };

/** Returns the summary of the drawn `records` from their own quads among `quads`, read at `now`. A node that stands for records the view
 *  doesn't draw, their count or a reference to one, is not a drawn record. */
export function drawnSummaryOf(
	records: Iterable<Pick<SceneNode, "id" | "type"> & Partial<Pick<SceneNode, "isCluster" | "properties">>>,
	quads: readonly TQuad[],
	relOf: RelOf,
	now: number,
): TDrawnSummary {
	const drawn = new Map([...records].filter((record) => !record.isCluster && !isReference(record)).map(({ id, type }) => [id, { label: type, id }]));
	const rows = new Map<string, TRow>();
	const stated = (name: TRecordName): TRow => {
		const held = rows.get(name.id);
		if (held !== undefined) return held;
		const fresh: TRow = { name, effortMs: 0 };
		rows.set(name.id, fresh);
		return fresh;
	};
	for (const quad of quads) {
		const rel = relOf(quad.predicate, quad.namedGraph);
		const name = drawn.get(quad.subject);
		if (name === undefined) continue;
		if (rel !== STATUS && rel !== ESTIMATED && rel !== AGENT && !isSubPropertyOf(rel, LinkRelations.START_TIME.rel) && !isSubPropertyOf(rel, LinkRelations.END_TIME.rel)) continue;
		const row = stated(name);
		if (rel === STATUS) row.status = String(quad.object);
		else if (rel === ESTIMATED) row.effortMs = timeAfter(0, String(quad.object)) ?? 0;
		else if (rel === AGENT) row.agent = typeof quad.object === "string" ? quad.object : null;
		else if (isSubPropertyOf(rel, LinkRelations.START_TIME.rel)) row.startedMs = recordTimeMs(quad.object);
		else row.endedMs = recordTimeMs(quad.object);
	}
	const namesOf = (held: readonly TRow[]): TRecordName[] => held.map(({ name }) => name);
	const estimating = [...rows.values()].filter((row) => row.effortMs > 0);
	const effort = { ms: estimating.reduce((work, row) => work + row.effortMs, 0), records: namesOf(estimating) };
	const forecast = planForecastOf(rows.values(), now);
	const read = forecastRecordsOf(rows.values());
	return {
		records: [...drawn.values()],
		effort,
		...(forecast.effortMs === 0 ? {} : { forecast: { ...forecast, records: { open: namesOf(read.open), atWork: namesOf(read.atWork), weighed: namesOf(read.weighed) } } }),
	};
}
