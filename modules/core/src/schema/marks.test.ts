/**
 * Tests what each mark indicates. The marks form one related set: the verdicts, the diamonds of a tried claim, the return
 * arrow of a failed call actuality handed out, and the log marks.
 *
 * Two of the tests cover faults found in a log. A model's failed tool call showed the mark of actuality failing, and the
 * error mark was too small to see beside the marks around it.
 */
import { describe, expect, it } from "vitest";
import {
	CHECK_NO,
	CHECK_YES,
	ICON_STEP_PROSE,
	EventFormatter,
	ICON_DEFAULT,
	LOG_LEVEL_ICONS,
	MAYBE_CHECK_NO,
	RECORDED_STATUS,
	RETURNED_TO_CALLER,
	STATUS,
	STATUS_ICONS,
	statusIcon,
	SUBSTEP_LEVEL,
	type THaibunEvent,
} from "../lib/domains/protocol.js";

const step = (over: Record<string, unknown>) => ({ id: "0.1.2", level: "info", in: "a step", ...over });

describe("what a mark indicates", () => {
	it("marks actuality's own outcome with a verdict", () => {
		expect(statusIcon(step({ status: RECORDED_STATUS.completed }))).toBe(CHECK_YES);
		expect(statusIcon(step({ status: RECORDED_STATUS.failed }))).toBe(CHECK_NO);
	});

	it("marks every status a record states, each by its own symbol, and a word no record states with the default mark", () => {
		expect(Object.values(RECORDED_STATUS).map((status) => statusIcon(step({ status })))).toEqual(Object.values(RECORDED_STATUS).map((status) => STATUS_ICONS[status]));
		expect(new Set(Object.values(STATUS_ICONS)).size).toBe(Object.values(RECORDED_STATUS).length);
		expect(statusIcon(step({ status: STATUS.skipped }))).toBe(ICON_DEFAULT);
	});

	it("marks a line on the terminal as the page marks its record", () => {
		const event = step({ kind: "lifecycle", type: "step", stage: "end", timestamp: 0, source: "haibun", status: STATUS.completed }) as unknown as THaibunEvent;
		expect(EventFormatter.formatLineElements(event).icon).toBe(statusIcon(step({ status: RECORDED_STATUS.completed })));
	});

	it("marks a prose step that ended as prose, not with a verdict", () => {
		expect(statusIcon(step({ status: RECORDED_STATUS.completed, in: "A sentence a reader reads.", actionName: "prose" }))).toBe(ICON_STEP_PROSE);
	});

	it("marks a nested call's failure with the diamond, not a verdict", () => {
		const nested = { level: SUBSTEP_LEVEL };
		expect(statusIcon(step({ status: RECORDED_STATUS.completed, ...nested }))).toBe(CHECK_YES);
		expect(statusIcon(step({ status: RECORDED_STATUS.failed, ...nested }))).toBe(MAYBE_CHECK_NO);
	});

	it("marks a failed call actuality handed out as returned, not as actuality failing", () => {
		// A negative seqPath segment marks a call actuality handed out, such as a model's tool call or an RPC.
		expect(statusIcon(step({ status: RECORDED_STATUS.failed, id: "0.-1.2" }))).toBe(RETURNED_TO_CALLER);
	});

	it("keeps the frequent mark thin and the exceptional ones legible", () => {
		// The info mark is on every ordinary log line, so it stays thin. The error mark must not be thinner than the marks around it.
		expect(LOG_LEVEL_ICONS.info.length).toBeLessThanOrEqual(2);
		expect(LOG_LEVEL_ICONS.error).not.toBe("⊦");
		// The error mark differs from the failure verdict, so an error log line doesn't show a second failure verdict.
		expect(LOG_LEVEL_ICONS.error).not.toBe(CHECK_NO);
	});
});
