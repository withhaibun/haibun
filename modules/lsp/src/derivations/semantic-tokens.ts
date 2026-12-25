/**
 * What an editor paints a feature line as: the classification alone, without a protocol around it.
 *
 * A resolved step paints as a call with its arguments picked out, recursively where an argument is itself a statement, and a prose step as prose.
 * An unresolved line in a `.feature` paints as prose when it begins with a capital, which is what a feature's prose
 * looks like; any other line isn't painted, since an unresolved lowercase line is an error the diagnostics report
 * rather than something to colour.
 */
import type { TFeatureStep } from "@haibun/core/lib/astepper.js";
import { DOMAIN_NUMBER, STATEMENT_STEPS_DOMAINS } from "@haibun/core/lib/domains/domains.js";
import type { TPlacedStep, TToken } from "../domains/lsp.js";

type TClassifyInput = {
	/** The document's lines, in order. */
	lines: string[];
	/** Resolved steps by 1-indexed line number, as the document cache holds them. */
	stepsByLine: Map<number, TPlacedStep[]>;
	/** True for a `.feature` document, where an unresolved capitalized line is prose. A kireji document's unresolved lines are code. */
	prosePaintsAsComment: boolean;
};
/** A step, with where its text starts in its line and the text's length. */
type TSpan = { step: TFeatureStep; char: number; length: number };
/** A part of a step's text: an argument as its line writes it, or a statement an argument holds, with the step it parsed to. */
type TPart = { written: string; domain: string; statement?: TFeatureStep };

/** Every token a document paints, in line order. */
export function classifyDocument({ lines, stepsByLine, prosePaintsAsComment }: TClassifyInput): TToken[] {
	const tokens: TToken[] = [];
	for (const [line, text] of lines.entries()) {
		const trimmed = text.trim();
		if (!trimmed) continue;
		const placed = stepsByLine.get(line + 1); // the cache counts lines from one
		if (placed && placed.length > 0) {
			// A step without a column range spans the line's text.
			const spans = placed.map(({ step, startOffset, length }) => ({ step, char: startOffset ?? text.indexOf(trimmed), length: length ?? trimmed.length }));
			for (const span of spans.sort((a, b) => a.char - b.char)) classifyStep(tokens, line, text, span);
		} else if (prosePaintsAsComment && /^[A-Z]/.test(trimmed)) {
			tokens.push({ line, char: text.indexOf(trimmed), length: trimmed.length, type: "comment" });
		}
	}
	return tokens;
}

/** One step at `char` of a line's text: the text between its arguments paints as the call, each argument as itself, and each statement an argument holds as the step
 *  the statement parsed to, so `given x as <step>` reads as two calls, and the words of a connective between two statements as the call that joins them. */
function classifyStep(tokens: TToken[], line: number, text: string, { step, char, length }: TSpan): void {
	const { action, statements } = step;
	const end = char + length;
	const paint = (at: number, to: number, type: TToken["type"]) => {
		if (to > at) tokens.push({ line, char: at, length: to - at, type });
	};
	const parts: TPart[] = Object.entries({ ...action.stepValuesMap }).flatMap(([name, { term, domain }]) => {
		const held = STATEMENT_STEPS_DOMAINS.includes(domain) ? statements.get(name) : undefined;
		return held === undefined ? [{ written: term, domain }] : held.map((statement) => ({ written: statement.in, domain, statement }));
	});
	let painted = char;
	for (const { written, domain, statement } of parts) {
		const at = text.indexOf(written, painted);
		if (at < 0 || at >= end) continue;
		paint(painted, at, "function");
		painted = at + written.length;
		if (statement !== undefined) classifyStep(tokens, line, text, { step: statement, char: at, length: written.length });
		else paint(at, painted, domain === DOMAIN_NUMBER ? "number" : "parameter");
	}
	paint(painted, end, action.step.prose === true ? "comment" : "function");
}
