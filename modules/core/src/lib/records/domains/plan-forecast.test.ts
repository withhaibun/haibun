import { describe, expect, it } from "vitest";
import { finishDay, forecastParts, forecastRecordsOf, forecastText, planForecastOf, type TPlanRecord } from "./plan-forecast.js";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (hours: number): number => NOW + hours * HOUR;

/** A record of the plan, as its row wrote its status and its times: an estimate, and the work it counts from start to end. */
const record = ({ status = "schema:PotentialActionStatus", effortMs = 0, startedMs, endedMs }: Partial<TPlanRecord>): TPlanRecord => ({ status, effortMs, startedMs, endedMs });

/** A plan of two unfinished rows of 2 h and 30 min a lane is at, one row that states no work of its own, two finished rows that ran 1.5 h
 *  to the 3 h they estimated, and one finished row whose record counts a start and no end. */
const PLAN: TPlanRecord[] = [
	record({ effortMs: 2 * HOUR, startedMs: at(-2) }),
	record({ status: "schema:ActiveActionStatus", effortMs: 30 * MINUTE }),
	record({}),
	record({ status: "schema:CompletedActionStatus", effortMs: HOUR, startedMs: at(-26), endedMs: at(-25) }),
	record({ status: "schema:CompletedActionStatus", effortMs: 2 * HOUR, startedMs: at(-26), endedMs: at(-25.5) }),
	record({ status: "schema:CompletedActionStatus", startedMs: at(-26) }),
];

describe("the forecast of a plan", () => {
	it("holds the work of its unfinished rows, which the row that states no estimate adds nothing to", () => {
		expect(planForecastOf(PLAN, NOW).effortMs).toBe(2.5 * HOUR);
	});

	it("weighs that work by the share its finished rows ran to what they estimated, leaving each that states only one of the two", () => {
		expect(planForecastOf(PLAN, NOW).ratio).toBeCloseTo(0.5, 10);
	});

	it("shares the work among the unfinished rows a lane is at, whether its status names the work active or its own start stands alone", () => {
		expect(planForecastOf(PLAN, NOW).lanes).toBe(2);
	});

	it("finishes at the time the shared work runs out, read from the moment it is read at", () => {
		expect(planForecastOf(PLAN, NOW).finishMs).toBe(NOW + (2.5 * HOUR * 0.5) / 2);
	});

	it("reads no row of a record that states no status, since no row wrote one", () => {
		expect(planForecastOf([{ effortMs: 6 * HOUR, startedMs: at(-2) }], NOW)).toEqual({ effortMs: 0, ratio: 1, lanes: 1, finishMs: NOW });
	});

	it("forecasts one lane's whole work where the plan states none at work, and the estimates where no finished row states a measure", () => {
		expect(planForecastOf([record({ effortMs: 3 * HOUR }), record({ status: "schema:CompletedActionStatus", effortMs: HOUR })], NOW)).toEqual({
			effortMs: 3 * HOUR,
			ratio: 1,
			lanes: 1,
			finishMs: NOW + 3 * HOUR,
		});
	});

	it("finishes now where the plan leaves no work unfinished", () => {
		expect(planForecastOf([record({ status: "schema:CompletedActionStatus", effortMs: HOUR, startedMs: at(-3), endedMs: at(-2) })], NOW).finishMs).toBe(NOW);
	});
});

describe("the records a forecast's figures are read from", () => {
	it("are the unfinished records that estimate work, the unfinished ones a lane is at, and the finished ones that weigh the estimates", () => {
		const { open, atWork, weighed } = forecastRecordsOf(PLAN);
		expect([open, atWork, weighed]).toEqual([
			[PLAN[0], PLAN[1]],
			[PLAN[0], PLAN[1]],
			[PLAN[3], PLAN[4]],
		]);
	});
});

describe("the words a plan states its forecast in", () => {
	const forecast = planForecastOf(
		[record({ effortMs: 2 * HOUR + 30 * MINUTE, startedMs: at(-1) }), record({ status: "schema:ActiveActionStatus", effortMs: 30 * MINUTE }), record({ effortMs: 45 * MINUTE })],
		NOW,
	);

	it("states the work, the share it ran to, and the lanes that share it", () => {
		expect(forecastText(forecast)).toBe("3 h 45 min of open work, 2 records at a time");
	});

	it("states the share the finished rows took over or under their estimates", () => {
		expect(forecastText({ ...forecast, ratio: 1.26 })).toBe("3 h 45 min of open work, 2 records at a time, plus 26% for past overruns");
		expect(forecastText({ ...forecast, ratio: 0.5 })).toBe("3 h 45 min of open work, 2 records at a time, less 50% as past work ran early");
	});

	it("states each figure as a part of its own, named by the records it is read from, which the whole text joins", () => {
		const parts = forecastParts({ ...forecast, ratio: 1.26 });
		expect(parts.map(({ of }) => of)).toEqual(["open", "atWork", "weighed"]);
		expect(parts.map(({ text }) => text).join(", ")).toBe(forecastText({ ...forecast, ratio: 1.26 }));
		expect(forecastParts(forecast).map(({ of }) => of)).toEqual(["open", "atWork"]);
	});

	it("names one lane as one lane", () => {
		expect(forecastText(planForecastOf([record({ effortMs: HOUR, startedMs: at(-1) })], NOW))).toBe("1 h of open work, one record at a time");
	});

	it("dates the finish on the UTC calendar", () => {
		expect(finishDay(forecast.finishMs)).toBe("2026-12-10");
		expect(finishDay(Date.parse("2026-12-10T23:30:00Z") + 2 * HOUR)).toBe("2026-12-11");
	});
});
