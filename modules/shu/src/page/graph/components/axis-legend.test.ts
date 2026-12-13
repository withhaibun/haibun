// @vitest-environment jsdom
/**
 * The calendar's axis legend: each figure it states is a link to the query of the records that give it, so a reader opens the figure and
 * reads them.
 */
import { describe, expect, it } from "vitest";
import { render } from "lit";
import { parseClassExpression } from "@haibun/core/lib/records/derivations/class-expression.js";
import { finishDay } from "@haibun/core/lib/records/domains/plan-forecast.js";
import { axisLegendTpl } from "./axis-legend.js";
import type { TAxisLegend } from "./render-type.js";
import { deepLinkOf } from "../../components/ref-navigation.js";

const HOUR = 3_600_000;
const action = (id: string) => ({ label: "muskeg-action", id });
const LEGEND: TAxisLegend = {
	from: { day: "2026-12-09", records: [action("done")] },
	to: { day: "2026-12-14", records: [action("last")] },
	records: ["done", "open", "claimed", "last"].map(action),
	effort: { ms: 6 * HOUR, records: ["done", "open", "claimed"].map(action) },
	forecast: {
		effortMs: 3 * HOUR,
		ratio: 1.5,
		lanes: 1,
		finishMs: Date.parse("2026-12-13T00:00:00Z"),
		records: { open: ["open", "claimed"].map(action), atWork: [action("claimed")], weighed: [action("done")] },
	},
	undated: ["open", "last"].map(action),
};

/** Renders `legend` and returns each line's text, and each link by its figure with the ids of the records the pane it opens selects. */
const rendered = (legend: TAxisLegend) => {
	const host = document.createElement("div");
	render(axisLegendTpl(legend), host);
	const lines = [...host.querySelectorAll(".axis-row")].map((row) => [...row.children].map((cell) => cell.textContent).join(" "));
	const links = [...host.querySelectorAll("a")].map((link) => {
		const pane = deepLinkOf(link.getAttribute("href") ?? "")?.pane;
		if (pane?.paneType !== "filter-query") throw new Error(`the figure ${link.textContent} doesn't address a query of records`);
		const expression = parseClassExpression(pane.expression);
		return [link.getAttribute("data-concern-key"), link.textContent, "oneOf" in expression ? expression.oneOf.map((name) => name.slice(name.indexOf(":") + 1)) : []];
	});
	return { lines, links };
};

describe("the calendar's axis legend", () => {
	it("links each figure to the query of the records that give it", () => {
		expect(rendered(LEGEND)).toEqual({
			lines: [
				"time 2026-12-09 → 2026-12-14",
				"drawn 4 records",
				"effort 6 h",
				`finish forecast ${finishDay(Date.parse("2026-12-13T00:00:00Z"))}, from 3 h of open work, one row at a time, plus 50% for past overruns`,
				"undated 2 placed after their prerequisites",
			],
			links: [
				["from", "2026-12-09", ["done"]],
				["to", "2026-12-14", ["last"]],
				["drawn", "4 records", ["done", "open", "claimed", "last"]],
				["effort", "6 h", ["done", "open", "claimed"]],
				["finish", "2026-12-13", ["open", "claimed", "done"]],
				["open", "3 h of open work", ["open", "claimed"]],
				["atWork", "one row at a time", ["claimed"]],
				["weighed", "plus 50% for past overruns", ["done"]],
				["undated", "2 placed after their prerequisites", ["open", "last"]],
			],
		});
	});

	it("links the rows worked at once to the open rows they are read from where no worker holds a claim", () => {
		const forecast = LEGEND.forecast;
		if (forecast === undefined) throw new Error("the legend states a forecast");
		const { links } = rendered({ ...LEGEND, forecast: { ...forecast, records: { ...forecast.records, atWork: [] } } });
		expect(links.find(([figure]) => figure === "atWork")?.[2]).toEqual(["open", "claimed"]);
	});

	it("leaves out the lines of figures that no record gives", () => {
		const { lines } = rendered({ ...LEGEND, effort: { ms: 0, records: [] }, forecast: undefined, undated: [] });
		expect(lines).toEqual(["time 2026-12-09 → 2026-12-14", "drawn 4 records"]);
	});
});
