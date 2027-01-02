/**
 * The axis legend of a layout of time. A timeline's is two sentences: the span of its time axis with the records it draws, the work they estimate
 * and the records no record dates; and the finish that work forecasts. A calendar that leaves repeats out states the day it draws them until. Each
 * figure is a link to the records it is read from (`recordsLinkTpl`), so a reader checks it.
 */
import { html, nothing, type TemplateResult } from "lit";
import { effortText } from "@haibun/core/lib/actuality/domains/record-time.js";
import { finishDay, forecastParts } from "@haibun/core/lib/records/domains/plan-forecast.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { joined } from "../../components/joined.js";
import { recordsLinkTpl } from "../../components/record-links.js";
import { pageConcern } from "../../../domains/concern-targets.js";
import type { TAxisLegend, TSpatialLegend, TTimelineLegend } from "../domains/scene-mode.js";
import { READ_STATE } from "../domains/views.js";

const linked = (figure: string, text: string, records: readonly TRecordName[]): TemplateResult | string =>
	recordsLinkTpl(text, records, pageConcern("polymorphic-axis-figure", figure));
/** A sentence of the legend. */
const sentence = (parts: TemplateResult): TemplateResult => html`<p class="axis-row">${parts}.</p>`;

/** Returns the forecast sentence: the finish day, read from every record the forecast reads, and each figure the forecast is read from.
 *  Where no row holds a claim, the rows at a time are read from the plan's open records. */
function forecastSentence({ forecast }: TTimelineLegend): TemplateResult | typeof nothing {
	if (forecast === undefined) return nothing;
	const { records } = forecast;
	const read = [...new Map([...records.open, ...records.atWork, ...records.weighed].map((record) => [curieOf(record), record])).values()];
	const atWork = records.atWork.length === 0 ? records.open : records.atWork;
	const parts = joined(forecastParts(forecast).map(({ of, text }) => linked(of, text, of === "atWork" ? atWork : records[of])));
	return sentence(html`Finish forecast ${linked("finish", finishDay(forecast.finishMs), read)}, from ${parts}`);
}

/** Returns the flat map's summary rows: placed and out-of-picture counts and each capped density area as a link to the records it counts. */
function spatialLegendTpl(legend: TSpatialLegend): TemplateResult {
	const placedCount = legend.placed.length;
	const placedWord = placedCount === 1 ? "record" : "records";
	const unplaced = legend.unplaced.length === 0 ? nothing : html`, ${linked("noCoordinates", `${legend.unplaced.length} with ${READ_STATE.noCoordinates}`, legend.unplaced)}`;
	// A count of the store's records can exceed the records the view holds, so the link states how many it opens.
	const cellLinks = legend.cells.map(({ cell, label, count, records }) =>
		records.length === 0 || records.length === count
			? linked(`cell-${cell}`, `${label}: ${count}`, records)
			: html`${label}: ${count} (${linked(`cell-${cell}`, `${records.length} loaded`, records)})`,
	);
	const omitted = legend.omittedCells > 0 ? html`; and ${legend.omittedCells} more ${legend.omittedCells === 1 ? "area" : "areas"}` : nothing;
	const areas = cellLinks.length === 0 ? nothing : sentence(html`Areas: ${joined(cellLinks, "; ")}${omitted}`);
	return html`${sentence(html`${linked("placed", `${placedCount} placed ${placedWord}`, legend.placed)}${unplaced}`)}
		${areas}
		${sentence(html`${legend.attribution}`)}`;
}

/** Returns the legend's sentences, and none of a figure that no record gives. */
export function axisLegendTpl(legend: TAxisLegend): TemplateResult {
	if ("cells" in legend) return spatialLegendTpl(legend);
	if ("repeatsUntil" in legend) {
		const { day, records } = legend.repeatsUntil;
		return sentence(html`The repeats of ${linked("repeating", `${records.length} records`, records)} are drawn until ${day}, and further where the page shows fewer records`);
	}
	const { from, to, records, effort, undated } = legend;
	const estimating = effort.ms === 0 ? nothing : html`, estimating ${linked("effort", effortText(effort.ms), effort.records)}`;
	const placed = undated.length === 0 ? nothing : html`, ${linked("undated", `${undated.length} placed after their prerequisites`, undated)}`;
	return html`${sentence(html`${linked("drawn", `${records.length} records`, records)} from ${linked("from", from.day, from.records)} to ${linked("to", to.day, to.records)}${estimating}${placed}`)}
		${forecastSentence(legend)}`;
}
