/**
 * The lines of a graph's axioms as the axioms pane reads them: the line a key moves to, the statement and record behind a
 * line, the summary of the source's kinds, what the pane states of the reader's line, and the lines that state the reader's
 * active records. A line is a frame of the graph's axioms, which names the records and edges it states by the scene's ids.
 */
import type { TGraphAxioms, TFrame } from "@haibun/core/lib/records/domains/axioms.js";
import { frameStating } from "@haibun/core/lib/records/derivations/axioms.js";
import { indexAfterKey } from "../../derivations/item-steps.js";

/** An edge the scene draws: its ends and its predicate, by the scene's ids. */
type TDrawnEdge = { from: string; predicate: string; to: string };

/** What a scene draws, by its ids. */
export type TDrawn = { nodes: readonly string[]; edges: readonly TDrawnEdge[] };

/** The line `key` moves a reader on `current` to, the first line where the reader isn't on one; undefined for a key that
 *  doesn't move a reader, or lines that don't hold one. */
export function lineAfterKey(names: readonly string[], current: string | null, key: string): string | undefined {
	const at = indexAfterKey(current === null ? -1 : names.indexOf(current), names.length, key);
	return at === undefined ? undefined : names[at];
}

/** A line's axioms in DL notation, the statement behind it, and the record that asserted it where a record did, as a hover shows them. */
export const provenanceOf = ({ dl, statement, assertedBy }: TFrame): string =>
	[dl, statement, ...(assertedBy === undefined ? [] : [`asserted by ${assertedBy.persistedAs} ${assertedBy.id}`])].join(" · ");

/** The source's kinds, each with its count. */
export const summaryOf = (summary: TGraphAxioms["summary"]): string =>
	Object.entries(summary)
		.map(([kind, count]) => `${kind} ${count}`)
		.join(" · ");

/** What the pane states of the reader's line: its axioms, its statement and its record; else how many lines state the
 *  reader's active record. */
export function statusOf(line: TFrame | undefined, lit: ReadonlySet<string>): string {
	if (line !== undefined) return provenanceOf(line);
	return lit.size === 0 ? "" : `the selection lights ${lit.size} ${lit.size === 1 ? "line" : "lines"}`;
}

/** The lines that state the records `nodes` names. */
export const linesOf = ({ frames }: TGraphAxioms, nodes: readonly string[]): string[] =>
	frames.filter((frame) => frame.nodes.some((id) => nodes.includes(id))).map(({ name }) => name);

/** The line that states the record `id` itself, as `frameStating` finds it. */
export const frameOfNode = (axioms: TGraphAxioms, id: string): string | undefined => frameStating(axioms, id)?.name;

/** The longest literal a line shows as written; a longer one is a reference to the record's field that holds it. */
export const LITERAL_SHOWN_MAX = 80;

/** A part of a line: text as written, or a fact whose literal is longer than a line shows, by its property and its value. */
export type TLinePart = string | { property: string; value: string };

/** A property, then its literal as Manchester syntax quotes it. */
const QUOTED_FACT = /([^\s,]+) ("(?:[^"\\]|\\.)*")/g;

/** Returns `manchester` as its parts: the text as written, and each fact whose literal's value is longer than `LITERAL_SHOWN_MAX`. */
export function lineParts(manchester: string): TLinePart[] {
	const parts: TLinePart[] = [];
	let from = 0;
	for (const match of manchester.matchAll(QUOTED_FACT)) {
		const [whole, property, quoted] = match;
		if (property === undefined || quoted === undefined) continue;
		const value: string = JSON.parse(quoted);
		if (value.length <= LITERAL_SHOWN_MAX) continue;
		parts.push(manchester.slice(from, match.index), { property, value });
		from = match.index + whole.length;
	}
	return [...parts, manchester.slice(from)].filter((part) => part !== "");
}
