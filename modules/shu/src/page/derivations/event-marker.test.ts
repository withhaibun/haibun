/**
 * What a mark on a rail or a slider shows, which must be what the log shows.
 *
 * A rail that chooses its own glyph announces a failure the log does not: a passing run showed two red failure marks,
 * for a call it handed out and a statement it merely tried.
 */
import { describe, expect, it } from "vitest";
import {
	CHECK_NO,
	ICON_STEP_COMPLETED,
	ICON_STEP_PROSE,
	ICON_STEP_INTERRUPTED,
	MAYBE_CHECK_NO,
	RECORDED_STATUS,
	RETURNED_TO_CALLER,
	SUBSTEP_LEVEL,
} from "@haibun/core/lib/domains/protocol.js";
import { bucketMarkerStyle, eventMarkerStyle } from "./event-marker.js";
import { MARK_COLOUR } from "./status-mark.js";

const step = (over: Record<string, unknown>) => ({ kind: "lifecycle", type: "step", id: "1700000000000-1.0.1.2", ...over });

describe("what a mark shows about a step", () => {
	it("marks a run's own failure as a failure", () => {
		const mark = eventMarkerStyle(step({ status: "failed" }));
		expect(mark.icon).toBe(CHECK_NO);
		expect(mark.color).toBe(MARK_COLOUR.fault);
	});

	it("marks a nested call's failure with the diamond, in a colour that is not a fault", () => {
		const mark = eventMarkerStyle(step({ status: "failed", level: SUBSTEP_LEVEL }));
		expect(mark.icon).toBe(MAYBE_CHECK_NO);
		expect(mark.color).not.toBe(MARK_COLOUR.fault);
	});

	it("marks a handed-out call's failure as returned to its caller", () => {
		const mark = eventMarkerStyle(step({ status: "failed", id: "0.-1.2" }));
		expect(mark.icon).toBe(RETURNED_TO_CALLER);
		expect(mark.color).not.toBe(MARK_COLOUR.fault);
	});

	it("marks a step whose process ended before it did as interrupted, in a colour that is not a fault", () => {
		const mark = eventMarkerStyle(step({ status: RECORDED_STATUS.interrupted }));
		expect(mark.icon).toBe(ICON_STEP_INTERRUPTED);
		expect(mark.color).toBe(MARK_COLOUR.undecided);
	});

	it("marks a step that passed as passed, nested or not", () => {
		expect(eventMarkerStyle(step({ status: "passed" })).icon, "the outcome a step's record states").toBe(ICON_STEP_COMPLETED);
		expect(eventMarkerStyle(step({ status: "passed", level: SUBSTEP_LEVEL })).icon).toBe(ICON_STEP_COMPLETED);
		expect(eventMarkerStyle(step({ status: "passed", in: "set x to 1", actionName: "set" })).icon).toBe(ICON_STEP_COMPLETED);
	});

	it("marks a prose step that ended as prose, in a colour that isn't a pass", () => {
		const mark = eventMarkerStyle(step({ status: "passed", in: "A sentence a reader reads.", actionName: "prose" }));
		expect(mark.icon).toBe(ICON_STEP_PROSE);
		expect(mark.color).toBe(MARK_COLOUR.undecided);
	});
});

describe("the mark a division of actuality gets", () => {
	const step = (status: string) => ({ kind: "lifecycle", type: "step", stage: "end", status });
	const said = (level: string) => ({ kind: "log", level });

	it("marks as a failure where it holds one, so a failure is not averaged away by the successes around it", () => {
		const held = [
			{ event: step("passed"), count: 40 },
			{ event: step("failed"), count: 1 },
		];
		expect(bucketMarkerStyle(held)?.color).toBe(MARK_COLOUR.fault);
	});

	it("marks as a failure for a message reporting one, the same as for a step", () => {
		expect(
			bucketMarkerStyle([
				{ event: said("info"), count: 99 },
				{ event: said("error"), count: 1 },
			])?.color,
		).toBe(MARK_COLOUR.fault);
	});

	it("marks as whatever it holds most of, where it doesn't hold a failure", () => {
		const held = [
			{ event: step("passed"), count: 3 },
			{ event: said("warn"), count: 7 },
		];
		expect(bucketMarkerStyle(held)?.color).toBe(MARK_COLOUR.pending);
	});

	it("doesn't mark an empty division, so an empty stretch of actuality draws as empty", () => {
		expect(bucketMarkerStyle([])).toBeUndefined();
		expect(bucketMarkerStyle([{ event: step("passed"), count: 0 }])).toBeUndefined();
	});

	it("marks the same way for the same counts, whatever order they arrive in", () => {
		const a = [
			{ event: step("passed"), count: 2 },
			{ event: said("warn"), count: 2 },
		];
		expect(bucketMarkerStyle(a)).toEqual(bucketMarkerStyle([...a].reverse()));
	});

	it("does not report a failure the log would not, since it marks by the one rule an event marks by", () => {
		// A nested call's failure is part of its line's proof, which eventMarkerStyle already states.
		const held = [{ event: { kind: "lifecycle", type: "step", stage: "end", status: "failed", level: SUBSTEP_LEVEL }, count: 1 }];
		expect(bucketMarkerStyle(held)?.color).not.toBe(MARK_COLOUR.fault);
	});
});
