/** The diagnostics a document's resolution states: a line that doesn't resolve, and a background a Backgrounds: line names that isn't found. */
import type { Diagnostic, Range } from "vscode-languageserver/node.js";
import { BACKGROUNDS_HEADING_LINE } from "@haibun/core/lib/domains/feature-headings.js";
import { DIAGNOSTIC_SOURCE } from "../domains/lsp.js";

/** The severities the protocol numbers, as `DiagnosticSeverity` states them. */
const SEVERITY = { error: 1 } as const;
/** The message opening a background that a Backgrounds: line names and isn't found. */
export const BACKGROUND_NOT_FOUND = "Background not found";

const diagnostic = (severity: Diagnostic["severity"], range: Range, message: string): Diagnostic => ({ severity, range, message, source: DIAGNOSTIC_SOURCE });
const wholeLine = (line: number, text: string): Range => ({ start: { line, character: 0 }, end: { line, character: text.length } });

/** A feature line that doesn't resolve, on its line (numbered from one) across its text. */
export const unresolvedLine = (lineNumber: number, text: string, message: string): Diagnostic => diagnostic(SEVERITY.error, wholeLine(lineNumber - 1, text), message);

/** A kireji string's line that doesn't resolve to one step, across its range, with the resolver's reason as its message. */
export const unresolvedString = (range: Range, message: string): Diagnostic => diagnostic(SEVERITY.error, range, message);

/** An error in a feature's backgrounds, across its first Backgrounds: line, or the first line of a feature without one. */
export function inBackgrounds(content: string, message: string): Diagnostic {
	const lines = content.split("\n");
	const at = Math.max(
		0,
		lines.findIndex((line) => BACKGROUNDS_HEADING_LINE.test(line.trim())),
	);
	const text = lines[at];
	if (text === undefined) throw new Error(`the feature's content has no line ${at}, so an error in its backgrounds can't be marked on it`);
	return diagnostic(SEVERITY.error, wholeLine(at, text), message);
}

/** A background a feature names that isn't found, so the feature doesn't expand. */
export const backgroundNotFound = (content: string, reason: string): Diagnostic =>
	inBackgrounds(content, `${BACKGROUND_NOT_FOUND}: ${reason}. Change the Backgrounds: line to name an existing background.`);
