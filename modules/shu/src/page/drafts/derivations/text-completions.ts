/**
 * What an editor of a text completes at its cursor (collab-crdt.md): the step a line starts to state, and the record a typed link starts to name.
 */
import { phraseSnippet } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { waypointMark, type TPredicate, type TStepDefinition } from "@haibun/core/lib/step-discovery.js";

/** A line a step or a waypoint states: its phrase, the snippet that writes it with a stop at each value, and what it does. */
export type TStatedLine = { readonly phrase: string; readonly snippet: string; readonly detail: string };

/** The fewest characters of a line that the editor completes to a step, so prose doesn't open the list at its first letter. */
const LEAST_TYPED = 2;

const lineOf = (phrase: string, detail: string): TStatedLine => ({ phrase, snippet: phraseSnippet(phrase), detail });

/** Returns the lines that the steps and the waypoints of actuality state, each once: a step by its pattern and a waypoint by its outcome. */
export function statedLines(steps: readonly TStepDefinition[], predicates: readonly TPredicate[]): TStatedLine[] {
	const lines = [
		...steps.map(({ pattern, stepperName }) => lineOf(pattern, stepperName)),
		...predicates.flatMap(({ name, waypoint, description }) => (waypoint === undefined || description === undefined ? [] : [lineOf(name, waypointMark(description, waypoint))])),
	];
	return [...new Map(lines.map((line) => [line.phrase, line])).values()];
}

/** Returns the lines of `lines` that start with `typed`, whatever its case: a line's text up to the cursor. */
export function linesStarting(typed: string, lines: readonly TStatedLine[]): TStatedLine[] {
	const start = typed.trimStart().toLowerCase();
	return start.length < LEAST_TYPED ? [] : lines.filter(({ phrase }) => phrase.toLowerCase().startsWith(start));
}
