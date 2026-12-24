// @vitest-environment jsdom
// What the log marks on its rail: the rows whose events have a mark, at the place a reader can scroll to; and where it
// marks the moment being shown (cursorMark, shared with the document through virtual-column-model).
import { PROSE_ACTION } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { opens, railMarkers, type TLogRow } from "./shu-monitor-column.js";
import { markFor } from "../derivations/event-marker.js";
import { MARK_COLOUR } from "../derivations/status-mark.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const RPC_LOG = 'RPC: {"jsonrpc":"2.0"}';

/** A log row, with only what the rail reads off it. */
const row = (over: Partial<TLogRow> = {}): TLogRow => ({ time: "0.0s", timestamp: 0, level: "info", step: "a-step", message: "", symbol: SYMBOLS.unmarked, ...over });

describe("what a log marks on its rail", () => {
	it("marks the rows whose events have a mark, and doesn't mark the others", () => {
		const marks = railMarkers([row(), row({ mark: { symbol: SYMBOLS.passed, color: MARK_COLOUR.ok } }), row()]);
		expect(
			marks.map((m) => m.index),
			"only the middle row has one",
		).toEqual([1]);
		expect(itemAt(marks, 0).symbol).toBe(SYMBOLS.passed);
		expect(itemAt(marks, 0).color).toBe(MARK_COLOUR.ok);
	});

	it("places a mark at the row's index in the log it was given, which is the log a reader scrolls", () => {
		// The rows passed in are the FILTERED log. An index into the unfiltered one would scroll to the wrong row, or
		// past the end, whenever a level filter applies.
		const marks = railMarkers([row({ mark: { symbol: SYMBOLS.failed, color: MARK_COLOUR.fault } }), row(), row({ mark: { symbol: SYMBOLS.warn, color: MARK_COLOUR.pending } })]);
		expect(marks.map((m) => m.index)).toEqual([0, 2]);
	});

	it("labels a mark with what the row is about and what happened to it, so marks are distinguished", () => {
		const marks = railMarkers([
			row({ mark: { symbol: SYMBOLS.failed, color: MARK_COLOUR.fault }, step: "check the total", message: "it went wrong" }),
			row({ mark: { symbol: SYMBOLS.feature, color: MARK_COLOUR.feature }, step: "a-feature", message: "▸ feature" }),
			row({ mark: { symbol: SYMBOLS.artifact, color: MARK_COLOUR.artifact }, step: "", message: "saved" }),
		]);
		expect(itemAt(marks, 0).label).toBe("check the total it went wrong");
		expect(itemAt(marks, 1).label, "every feature boundary would read the same without the step").toBe("a-feature ▸ feature");
		expect(itemAt(marks, 2).label, "a row without a step is labelled by what it shows").toBe("saved");
	});

	it("places a mark at the row's index in ACTUALITY when the rows are the resident part of a longer log", () => {
		// The monitor's rail spans all of actuality; what it holds is a resident window of it, so a mark on a resident row is placed
		// at that row's index in actuality, not at its position in the resident list.
		const marks = railMarkers([row(), row({ mark: { symbol: SYMBOLS.failed, color: MARK_COLOUR.fault } })], [4000, 4001]);
		expect(marks.map((m) => m.index)).toEqual([4001]);
	});

	it("doesn't mark a row of a log whose events don't have a mark", () => {
		expect(railMarkers([row(), row()])).toEqual([]);
	});
});

describe("the rail marks what the timeline marks", () => {
	// Both take their mark from markFor, so this is what stops the two surfaces drifting: an event that marks the
	// timeline's track marks the log's rail too, in the same colour and glyph.
	const stepEnd = { kind: "lifecycle", type: "step", stage: "end", status: "completed", in: "A line a person reads.", actionName: PROSE_ACTION };
	const failure = { kind: "lifecycle", type: "step", stage: "end", status: "failed", in: "A line a person reads.", actionName: PROSE_ACTION };
	const debugLog = { kind: "log", level: "debug", message: "internal" };

	it("carries a prose line that ended", () => {
		const mark = markFor(stepEnd);
		expect(mark, "the timeline marks it, so the rail does too").toBeDefined();
		expect(railMarkers([row({ mark })])).toHaveLength(1);
	});

	it("carries a failure in the colour the shared vocabulary gives it", () => {
		expect(itemAt(railMarkers([row({ mark: markFor(failure) })]), 0).color).toBe(MARK_COLOUR.fault);
	});

	it("doesn't carry a mark for the noise that the two surfaces don't mark", () => {
		expect(markFor(debugLog)).toBeUndefined();
		expect(railMarkers([row({ mark: markFor(debugLog) })])).toEqual([]);
	});
});

describe("what pressing a row of the log opens", () => {
	// Every row is a record of actuality, so every row opens its record on a press. Pressed only where a row
	// carried a step, a reader met rows that didn't open a record, what a run logged over a connection among them, and the
	// row didn't show which would open.
	it("opens a step at its own place in actuality", () => {
		expect(opens(row({ path: [0, 1, 2], record: { persistedAs: "SeqPath", id: "a-step" } }))).toEqual({ paneType: "entity", persistedAs: "SeqPath", id: "a-step" });
	});

	it("opens what actuality logged as the record it is, which a step row is not the only kind of", () => {
		expect(opens(row({ record: { persistedAs: "LogMessage", id: "0.1.2#3" }, message: RPC_LOG }))).toEqual({ paneType: "entity", persistedAs: "LogMessage", id: "0.1.2#3" });
	});

	it("opens what actuality produced the same way", () => {
		expect(opens(row({ record: { persistedAs: "RunArtifact", id: "0.1.2#0" } }))).toEqual({ paneType: "entity", persistedAs: "RunArtifact", id: "0.1.2#0" });
	});

	it("doesn't open a record for a row that doesn't name one, which is a row of what actuality never wrote down", () => {
		expect(opens(row())).toBeUndefined();
	});
});
