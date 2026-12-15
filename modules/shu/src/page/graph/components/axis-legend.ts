/**
 * A calendar's axis legend: the span of its time axis, the records it draws, the work they estimate, the finish that work forecasts and
 * the records no record dates. Each figure is a link to the records it is read from (`recordsLinkTpl`), so a reader checks it.
 */
import { html, nothing, type TemplateResult } from "lit";
import { effortText } from "@haibun/core/lib/actuality/domains/record-time.js";
import { finishDay, forecastParts } from "@haibun/core/lib/records/domains/plan-forecast.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { recordsLinkTpl } from "../../components/record-links.js";
import { pageConcern } from "../../../domains/concern-targets.js";
import type { TAxisLegend } from "./render-type.js";

const linked = (figure: string, text: string, records: readonly TRecordName[]): TemplateResult | string =>
	recordsLinkTpl(text, records, pageConcern("polymorphic-axis-figure", figure));
const line = (key: string, figures: TemplateResult): TemplateResult => html`<div class="axis-row"><span class="axis-key">${key}</span><span>${figures}</span></div>`;

/** Returns the finish line: the day, read from every record the forecast reads, and each figure the forecast is read from. Where no row
 *  holds a claim, the rows at a time are read from the plan's open records. */
function finishLine({ forecast }: TAxisLegend): TemplateResult | typeof nothing {
	if (forecast === undefined) return nothing;
	const { records } = forecast;
	const read = [...new Map([...records.open, ...records.atWork, ...records.weighed].map((record) => [curieOf(record), record])).values()];
	const atWork = records.atWork.length === 0 ? records.open : records.atWork;
	const parts = forecastParts(forecast).map(({ of, text }, at) => html`${at === 0 ? "" : ", "}${linked(of, text, of === "atWork" ? atWork : records[of])}`);
	return line("finish", html`forecast ${linked("finish", finishDay(forecast.finishMs), read)}, from ${parts}`);
}

/** Returns the legend's lines. */
export function axisLegendTpl(legend: TAxisLegend): TemplateResult {
	const { from, to, records, effort, undated } = legend;
	return html`${line("time", html`${linked("from", from.day, from.records)} → ${linked("to", to.day, to.records)}`)}
		${line("drawn", html`${linked("drawn", `${records.length} records`, records)}`)}
		${effort.ms === 0 ? nothing : line("effort", html`${linked("effort", effortText(effort.ms), effort.records)}`)}
		${finishLine(legend)}
		${undated.length === 0 ? nothing : line("undated", html`${linked("undated", `${undated.length} placed after their prerequisites`, undated)}`)}`;
}
