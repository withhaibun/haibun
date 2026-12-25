/**
 * The engine's terms as text: an atom, a list, and the reason a node's verdict isn't proved, as its line states it.
 */
import type { TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { DIFFERENT_BUILDS } from "../domains/logic.js";

/** A Prolog atom that holds the text as it is. */
export const atom = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** The text a quoted Prolog atom holds, as `atom` quotes it. */
const atomText = (quoted: string): string => quoted.replace(/\\(['\\])/g, "$1");

/** A Prolog list of terms. */
export const list = (terms: readonly string[]): string => `[${terms.join(", ")}]`;

/** The reason the engine states for a quantifier that a member its caller can't read could decide. */
export const UNREAD = "unread";

/** What each reason the engine states means, as a line reads. */
const REASONS: Record<string, string> = {
	empty: "its domain has no value to check",
	refused: "its step was refused",
	no_proof: "its waypoint doesn't have a proof",
	not_waypoint: "its statement isn't a waypoint's outcome. Use a waypoint's outcome as the statement to ensure",
	none: "its parts don't prove it",
	[UNREAD]: "its domain can hold a record its caller can't read",
};

/** The statement of a line's verdict, which names the line in backticks and states the verdict it has. */
export const lineVerdictSaid = (line: string, verdict: string): string => `\`${line}\` is ${verdict}`;

/** The refusal of a line whose proof nests the proofs of waypoints more than `sessions` sessions deep, with its remedy. */
export const nestingLimitRefusal = (line: string, verdict: string, sessions: string): string =>
	`${lineVerdictSaid(line, verdict)}: its proof nests the proofs of waypoints more than ${sessions} sessions deep, the nesting limit. This happens when a step in a waypoint's proof applies a waypoint whose proof does the same again. Write the waypoints its proof reaches as lines of the proof, which the reasoner proves in one session`;

/** The reason a node's verdict isn't proved, where the engine states a reason in place of a part. */
export function whyText(line: string, verdict: TVerdict, reason: string): string {
	const depth = reason.match(/^depth\((\d+)\)$/);
	if (depth !== null) return `${lineVerdictSaid(line, verdict)}: its proof needed more than ${depth[1]} steps, the limit for one proof`;
	const nesting = reason.match(/^nesting\((\d+)\)$/);
	if (nesting !== null) return nestingLimitRefusal(line, verdict, String(nesting[1]));
	const refused = reason.match(/^refused\('?(.*?)'?\)$/s);
	if (refused !== null) return `${lineVerdictSaid(line, verdict)}: ${atomText(String(refused[1]))}`;
	const known = REASONS[reason];
	if (known === undefined) throw new Error(`The proof of \`${line}\` states a reason the TypeScript prover doesn't read. ${DIFFERENT_BUILDS}`);
	return `${lineVerdictSaid(line, verdict)}: ${known}`;
}
