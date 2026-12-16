/**
 * What a timeline's summary states of the records the view draws: the records, the work they estimate, and the finish that work
 * forecasts. Each figure is read from those records alone, so a narrowed view states the figures of what it narrowed to, and each
 * names the records it is read from, so a reader opens and checks them.
 */
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { workFieldsOf } from "@haibun/core/lib/records/derivations/work-fields.js";
import { forecastRecordsOf, planForecastOf, type TForecastPart, type TPlanForecast, type TPlanRecord } from "@haibun/core/lib/records/domains/plan-forecast.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { RelOf } from "./gantt-model.js";
import { isReference, type SceneNode } from "./node-presenters.js";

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
	const statements = new Map<string, TQuad[]>();
	for (const quad of quads) if (drawn.has(quad.subject)) statements.set(quad.subject, [...(statements.get(quad.subject) ?? []), quad]);
	const rows = new Map(
		[...statements].map(([subject, held]): [string, TRow] => {
			const { status, effortMs, agent, starts, ends } = workFieldsOf(held.map((quad) => [relOf(quad.predicate, quad.namedGraph), quad.object] as const));
			const name = valueAt(drawn, subject, "a drawn record");
			return [
				subject,
				{
					name,
					status,
					effortMs,
					agent: agent ?? null,
					startedMs: starts.length === 0 ? undefined : Math.min(...starts),
					endedMs: ends.length === 0 ? undefined : Math.max(...ends),
				},
			];
		}),
	);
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
