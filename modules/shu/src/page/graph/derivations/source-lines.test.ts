/**
 * The axioms pane's lines: the line a key moves to, what is behind a line, the summary of kinds, what the pane states of the
 * reader's line, and the frames that state the reader's active records.
 */
import { describe, expect, it } from "vitest";
import { slowOver } from "@haibun/core/lib/test/linear-time.js";
import { graphAxioms } from "../../../derivations/graph-axioms.js";
import { frameOfNode, LITERAL_SHOWN_MAX, lineParts, linesOf, provenanceOf, statusOf, summaryOf } from "./source-lines.js";

/** Two emails, the second a reply to the first, whose id holds quotes. */
const [QUOTED, PLAIN] = ['say "hi"', "m2"];
const REPLY = "inReplyTo";
const axioms = graphAxioms(
	{
		nodes: [
			{ id: QUOTED, type: "Email", properties: { subject: "Roadmap" } },
			{ id: PLAIN, type: "Email", properties: {} },
		],
		edges: [{ from: PLAIN, to: QUOTED, predicate: REPLY, graph: "Email" }],
	},
	[],
	(_type, edge) => edge,
);
const [CLASS, QUOTED_LINE] = ["Class Email", `Individual ${QUOTED}`];

describe("what a line states to a reader", () => {
	it("states a line's axioms in DL notation, the statement behind it, and the record that asserted it", () => {
		const frame = axioms.frames.find(({ name }) => name === QUOTED_LINE);
		expect(frame && provenanceOf(frame)).toBe(`Email(<say%20%22hi%22>) · subject(<say%20%22hi%22>, "Roadmap") · Email ${QUOTED} · asserted by Email ${QUOTED}`);
	});
	it("summarises the axioms' kinds with their counts", () => {
		expect(summaryOf(axioms.summary)).toBe("classes 1 · properties 1 · individuals 2");
	});
	it("states the reader's line as its hover does, or how many lines state the record the reader is on", () => {
		const line = axioms.frames.find(({ name }) => name === QUOTED_LINE);
		expect(statusOf(line, new Set())).toBe(line && provenanceOf(line));
		expect(statusOf(undefined, new Set(["n1"]))).toBe("the selection lights 1 line");
		expect(statusOf(undefined, new Set())).toBe("");
	});
});

describe("the lines that state the record a reader is on", () => {
	it("lights the record's own line and its class's", () => {
		expect(linesOf(axioms, [QUOTED])).toEqual([CLASS, QUOTED_LINE]);
		expect(linesOf(axioms, [])).toEqual([]);
	});
});

describe("the line that states a record itself", () => {
	it("is the record's individual frame, or a Class record's class frame, and is undefined where the axioms don't state the record", () => {
		expect(frameOfNode(axioms, QUOTED)).toBe(QUOTED_LINE);
		expect(frameOfNode(axioms, "Email")).toBe(CLASS);
		expect(frameOfNode(axioms, "absent")).toBeUndefined();
	});
});

describe("lineParts", () => {
	const factsOf = (stepText: string) => `Individual: s1\n    Facts: level "info", stepText ${JSON.stringify(stepText)}, verdict "proved"`;
	const stepText = `create "Email" ${JSON.stringify({ subject: "Roadmap", body: "x".repeat(LITERAL_SHOWN_MAX) })}`;

	it("reads a long line in linear time, whatever its literals hold", () => {
		expect(slowOver(lineParts, ["a", "\\", '"', 'a "', "a, "])).toEqual([]);
	});

	it("keeps a line whose literals are short as written", () => {
		const line = factsOf("x".repeat(LITERAL_SHOWN_MAX));
		expect(lineParts(line)).toEqual([line]);
	});

	it("parts a longer literal from the line as its property and its value, unescaped", () => {
		expect(lineParts(factsOf(stepText))).toEqual(['Individual: s1\n    Facts: level "info", ', { property: "stepText", value: stepText }, ', verdict "proved"']);
	});
});
