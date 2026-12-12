/**
 * What a calendar's summary states of the records the view draws: how many they are, the work they estimate, and the finish that work
 * forecasts. Each figure is read from those records alone, so a narrowed view states the figures of what it narrowed to.
 */
import { recordTimeMs, timeAfter } from "@haibun/core/lib/actuality/domains/record-time.js";
import { LinkRelations, isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { planForecastOf, type TPlanForecast, type TPlanRecord } from "@haibun/core/lib/records/domains/plan-forecast.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { RelOf } from "./gantt-model.js";
import { isReference, type SceneNode } from "./node-presenters.js";

const STATUS = LinkRelations.ACTION_STATUS.rel;
const ESTIMATED = LinkRelations.ESTIMATED_DURATION.rel;
/** What the records a view draws state together: how many they are, the work they estimate, and the finish their unfinished work
 *  forecasts, absent where they state no work to forecast. */
export type TDrawnSummary = { records: number; effortMs: number; forecast?: TPlanForecast };

/** Returns the summary of the drawn `records` from their own quads among `quads`, read at `now`. A node that stands for records the view
 *  doesn't draw, their count or a reference to one, is not a drawn record. */
export function drawnSummaryOf(
	records: Iterable<Pick<SceneNode, "id"> & Partial<Pick<SceneNode, "isCluster" | "properties">>>,
	quads: readonly TQuad[],
	relOf: RelOf,
	now: number,
): TDrawnSummary {
	const drawn = new Set([...records].filter((record) => !record.isCluster && !isReference(record)).map((record) => record.id));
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
		if (!drawn.has(quad.subject)) continue;
		if (rel !== STATUS && rel !== ESTIMATED && !isSubPropertyOf(rel, LinkRelations.START_TIME.rel) && !isSubPropertyOf(rel, LinkRelations.END_TIME.rel)) continue;
		const row = stated(quad.subject);
		if (rel === STATUS) row.status = String(quad.object);
		else if (rel === ESTIMATED) row.effortMs = timeAfter(0, String(quad.object)) ?? 0;
		else if (isSubPropertyOf(rel, LinkRelations.START_TIME.rel)) row.startedMs = recordTimeMs(quad.object);
		else row.endedMs = recordTimeMs(quad.object);
	}
	const effortMs = [...rows.values()].reduce((work, row) => work + row.effortMs, 0);
	const forecast = planForecastOf(rows.values(), now);
	return { records: drawn.size, effortMs, ...(forecast.effortMs === 0 ? {} : { forecast }) };
}
