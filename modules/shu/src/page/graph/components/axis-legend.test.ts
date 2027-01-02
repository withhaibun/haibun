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
import type { TAxisLegend, TTimelineLegend } from "../domains/scene-mode.js";
import { deepLinkOf } from "../../controllers/pane-controller.js";

const HOUR = 3_600_000;
const action = (id: string) => ({ label: "muskeg-action", id });
const LEGEND: TTimelineLegend = {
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
	const lines = [...host.querySelectorAll(".axis-row")].map((row) => row.textContent.replace(/\s+/g, " ").trim());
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
				"4 records from 2026-12-09 to 2026-12-14, estimating 6 h, 2 placed after their prerequisites.",
				`Finish forecast ${finishDay(Date.parse("2026-12-13T00:00:00Z"))}, from 3 h of open work, one row at a time, plus 50% for past overruns.`,
			],
			links: [
				["drawn", "4 records", ["done", "open", "claimed", "last"]],
				["from", "2026-12-09", ["done"]],
				["to", "2026-12-14", ["last"]],
				["effort", "6 h", ["done", "open", "claimed"]],
				["undated", "2 placed after their prerequisites", ["open", "last"]],
				["finish", "2026-12-13", ["open", "claimed", "done"]],
				["open", "3 h of open work", ["open", "claimed"]],
				["atWork", "one row at a time", ["claimed"]],
				["weighed", "plus 50% for past overruns", ["done"]],
			],
		});
	});

	it("links the rows worked at once to the open rows they are read from where no worker holds a claim", () => {
		const forecast = LEGEND.forecast;
		if (forecast === undefined) throw new Error("the legend states a forecast");
		const { links } = rendered({ ...LEGEND, forecast: { ...forecast, records: { ...forecast.records, atWork: [] } } });
		expect(links.find(([figure]) => figure === "atWork")?.[2]).toEqual(["open", "claimed"]);
	});

	it("states where a calendar stops drawing repeats, and links the records that repeat", () => {
		expect(rendered({ repeatsUntil: { day: "2027-01-04", records: ["standup", "review"].map(action) } })).toEqual({
			lines: ["The repeats of 2 records are drawn until 2027-01-04, and further where the page shows fewer records."],
			links: [["repeating", "2 records", ["standup", "review"]]],
		});
	});

	it("leaves out the figures that no record gives", () => {
		const { lines } = rendered({ ...LEGEND, effort: { ms: 0, records: [] }, forecast: undefined, undated: [] });
		expect(lines).toEqual(["4 records from 2026-12-09 to 2026-12-14."]);
	});

	it("renders flat map counts and capped human-readable density areas as links without raw geohash codes", () => {
		const out = rendered({
			placed: ["toronto", "paris"].map(action),
			unplaced: [action("hidden")],
			cells: [
				{ cell: "dpz", label: "43.6°N, 79.4°W", count: 1, records: [action("toronto")] },
				{ cell: "u09", label: "48.9°N, 2.4°E", count: 1, records: [action("paris")] },
			],
			omittedCells: 2,
			attribution: "Natural Earth 1:110m Cultural & Physical Vectors (Public Domain, world-atlas@2.0.2)",
		});
		expect(out.lines).toEqual([
			"2 placed records, 1 with no coordinates.",
			"Areas: 43.6°N, 79.4°W: 1; 48.9°N, 2.4°E: 1; and 2 more areas.",
			"Natural Earth 1:110m Cultural & Physical Vectors (Public Domain, world-atlas@2.0.2).",
		]);
		expect(out.links).toEqual([
			["placed", "2 placed records", ["toronto", "paris"]],
			["noCoordinates", "1 with no coordinates", ["hidden"]],
			["cell-dpz", "43.6°N, 79.4°W: 1", ["toronto"]],
			["cell-u09", "48.9°N, 2.4°E: 1", ["paris"]],
		]);
		expect(out.lines.join(" ")).not.toContain("dpz");
		expect(out.lines.join(" ")).not.toContain("u09");
	});

	it("states the count of the store's records in an area, and links those of them that the view holds", () => {
		const out = rendered({
			placed: [action("toronto")],
			unplaced: [],
			cells: [
				{ cell: "dpz", label: "43.6°N, 79.4°W", count: 50_000, records: [action("toronto")] },
				{ cell: "u09", label: "48.9°N, 2.4°E", count: 30, records: [] },
			],
			omittedCells: 0,
			attribution: "Natural Earth",
		});
		expect(out.lines).toContain("Areas: 43.6°N, 79.4°W: 50000 (1 loaded); 48.9°N, 2.4°E: 30.");
		expect(out.links).toEqual([
			["placed", "1 placed record", ["toronto"]],
			["cell-dpz", "1 loaded", ["toronto"]],
		]);
	});
});
