/**
 * Tests what each mark indicates. The marks form one related set: the verdicts, the diamonds of a tried claim, the return
 * arrow of a failed call actuality handed out, and the log marks.
 *
 * Two of the tests cover faults found in a log. A model's failed tool call showed the mark of actuality failing, and the
 * error mark was too small to see beside the marks around it.
 */
import { describe, expect, it } from "vitest";
import { EventFormatter, RECORDED_STATUS, RECORDED_STATUS_SYMBOL, STATUS, statusSymbol, SUBSTEP_LEVEL, type THaibunEvent } from "../lib/domains/protocol.js";
import { SYMBOLS } from "../lib/domains/symbols.js";

const step = (over: Record<string, unknown>) => ({ id: "0.1.2", level: "info", in: "a step", ...over });

describe("what a mark indicates", () => {
	it("marks actuality's own outcome with a verdict", () => {
		expect(statusSymbol(step({ status: RECORDED_STATUS.completed }))).toBe(SYMBOLS.passed);
		expect(statusSymbol(step({ status: RECORDED_STATUS.failed }))).toBe(SYMBOLS.failed);
	});

	it("marks every status a record states, each by its own symbol, and a word no record states with the default mark", () => {
		expect(Object.values(RECORDED_STATUS).map((status) => statusSymbol(step({ status })))).toEqual(Object.values(RECORDED_STATUS).map((status) => RECORDED_STATUS_SYMBOL[status]));
		expect(new Set(Object.values(RECORDED_STATUS_SYMBOL)).size).toBe(Object.values(RECORDED_STATUS).length);
		expect(statusSymbol(step({ status: STATUS.skipped }))).toBe(SYMBOLS.unmarked);
	});

	it("marks a line on the terminal as the page marks its record", () => {
		const event = step({ kind: "lifecycle", type: "step", stage: "end", timestamp: 0, source: "haibun", status: STATUS.completed }) as unknown as THaibunEvent;
		expect(EventFormatter.formatLineElements(event).icon).toBe(statusSymbol(step({ status: RECORDED_STATUS.completed })).glyph);
	});

	it("marks a prose step that ended as prose, not with a verdict", () => {
		expect(statusSymbol(step({ status: RECORDED_STATUS.completed, in: "A sentence a reader reads.", actionName: "prose" }))).toBe(SYMBOLS.prose);
	});

	it("marks a nested call's failure with the diamond, not a verdict", () => {
		const nested = { level: SUBSTEP_LEVEL };
		expect(statusSymbol(step({ status: RECORDED_STATUS.completed, ...nested }))).toBe(SYMBOLS.passed);
		expect(statusSymbol(step({ status: RECORDED_STATUS.failed, ...nested }))).toBe(SYMBOLS.nestedFailure);
	});

	it("marks a failed call actuality handed out as returned, not as actuality failing", () => {
		// A negative seqPath segment marks a call actuality handed out, such as a model's tool call or an RPC.
		expect(statusSymbol(step({ status: RECORDED_STATUS.failed, id: "0.-1.2" }))).toBe(SYMBOLS.returnedToCaller);
	});

	it("keeps the frequent mark thin and the exceptional ones legible", () => {
		// The info mark is on every ordinary log line, so it stays thin. The error mark must not be thinner than the marks around it.
		expect(SYMBOLS.info.glyph.length).toBeLessThanOrEqual(2);
		expect(SYMBOLS.error.glyph).not.toBe("⊦");
		// The error mark differs from the failure verdict, so an error log line doesn't show a second failure verdict.
		expect(SYMBOLS.error.glyph).not.toBe(SYMBOLS.failed.glyph);
	});
});
