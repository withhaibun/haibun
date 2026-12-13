import { describe, expect, it } from "vitest";
import { canonicalRel } from "./gantt-model.js";
import { drawnSummaryOf } from "./effort-forecast.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-10T12:00:00Z");
const q = (subject: string, predicate: string, object: unknown): TQuad => ({ subject, predicate, object, namedGraph: "muskeg-action", timestamp: 1 }) as TQuad;

/** The status of a row the plan hasn't started, one a lane is at, and one it finished. */
const POTENTIAL = q("row", LinkRelations.ACTION_STATUS.rel, "schema:PotentialActionStatus").object;
const ACTIVE = "schema:ActiveActionStatus";
const COMPLETED = "schema:CompletedActionStatus";

/** A plan of six rows: two unfinished rows whose work a lane is at, one that states no work of its own, two finished rows that ran 2 h
 *  to the 3 h they estimated, one finished row whose record counts a start and no end, and a File the read holds beside them. */
const PLAN: TQuad[] = [
	q("a", LinkRelations.ACTION_STATUS.rel, POTENTIAL),
	q("a", LinkRelations.ESTIMATED_DURATION.rel, "PT2H"),
	q("a", LinkRelations.STARTED_AT_TIME.rel, "2026-12-10T10:00:00Z"),
	q("b", LinkRelations.ACTION_STATUS.rel, ACTIVE),
	q("b", LinkRelations.ESTIMATED_DURATION.rel, "PT30M"),
	q("c", LinkRelations.ACTION_STATUS.rel, POTENTIAL),
	q("d", LinkRelations.ACTION_STATUS.rel, COMPLETED),
	q("d", LinkRelations.ESTIMATED_DURATION.rel, "PT1H"),
	q("d", LinkRelations.STARTED_AT_TIME.rel, "2026-12-09T09:00:00Z"),
	q("d", LinkRelations.ENDED_AT_TIME.rel, "2026-12-09T10:30:00Z"),
	q("e", LinkRelations.ACTION_STATUS.rel, COMPLETED),
	q("e", LinkRelations.ESTIMATED_DURATION.rel, "PT2H"),
	q("e", LinkRelations.STARTED_AT_TIME.rel, "2026-12-09T09:00:00Z"),
	q("e", LinkRelations.ENDED_AT_TIME.rel, "2026-12-09T09:30:00Z"),
	q("f", LinkRelations.ACTION_STATUS.rel, COMPLETED),
	q("f", LinkRelations.STARTED_AT_TIME.rel, "2026-12-09T09:00:00Z"),
	q("file", LinkRelations.STARTED_AT_TIME.rel, "2026-12-09T09:00:00Z"),
];

const idsOf = (records: readonly { id: string }[]): string[] => records.map(({ id }) => id);

/** The summary of a view that draws every record `quads` state. */
const summaryOf = (quads: TQuad[]) =>
	drawnSummaryOf(
		[...new Set(quads.map((quad) => quad.subject))].map((id) => ({ id, type: "muskeg-action" })),
		quads,
		canonicalRel,
		NOW,
	);

describe("what a calendar states of the records it draws", () => {
	it("counts the drawn records and states the effort and the finish of those alone, though it read quads of others", () => {
		const drawn = [
			{ id: "a", type: "muskeg-action" },
			{ id: "d", type: "muskeg-action" },
			{ id: "cluster:Action", type: "muskeg-action", isCluster: true },
		];
		const summary = drawnSummaryOf(drawn, PLAN, canonicalRel, NOW);
		expect([idsOf(summary.records), summary.effort.ms, summary.forecast?.effortMs]).toEqual([["a", "d"], 3 * HOUR, 2 * HOUR]);
	});

	it("names the records each of its figures is read from", () => {
		const { effort, forecast } = summaryOf(PLAN);
		expect(effort.records.map((record) => `${record.label}:${record.id}`)).toEqual(["muskeg-action:a", "muskeg-action:b", "muskeg-action:d", "muskeg-action:e"]);
		expect([forecast?.records.open, forecast?.records.atWork, forecast?.records.weighed].map((records) => idsOf(records ?? []))).toEqual([
			["a", "b"],
			["a", "b"],
			["d", "e"],
		]);
	});

	it("holds the work its unfinished rows estimate, which the row that states none adds nothing to", () => {
		expect(summaryOf(PLAN).forecast?.effortMs).toBe(2.5 * HOUR);
	});

	it("weighs that work by the share its finished rows ran to what they estimated", () => {
		expect(summaryOf(PLAN).forecast?.ratio).toBeCloseTo(2 / 3, 10);
	});

	it("shares the work among the rows a lane is at, whether its status names the work active or its own start stands alone", () => {
		expect(summaryOf(PLAN).forecast?.lanes).toBe(2);
	});

	it("finishes when the shared work runs out", () => {
		expect(summaryOf(PLAN).forecast?.finishMs).toBeCloseTo(NOW + (2.5 * HOUR * (2 / 3)) / 2, 0);
	});

	it("states no forecast where the records it reads estimate no work, as a calendar of plain records has nothing to forecast", () => {
		const alone = PLAN.filter((quad) => quad.subject === "file");
		expect(summaryOf(alone).forecast).toBeUndefined();
	});
});
