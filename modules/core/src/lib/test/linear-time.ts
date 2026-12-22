/**
 * A check that a function reads a long hostile text in time that grows with the text's length. A regular expression that opens a match at
 * each of many openers, and reads from each to the end of the text for a close that isn't there, takes time that grows with the square of
 * the length: a text of 100,000 characters takes seconds, and one of a megabyte takes minutes, while the process serves nothing else. A
 * function that reads text anyone may send, such as a mail, states here the openers its expressions look for.
 */
import { performance } from "node:perf_hooks";

/** The length of the text each opener is repeated to. */
const HOSTILE_TEXT_CHARS = 100_000;
/** The longest a function may take over that text. One that reads it in linear time takes a few milliseconds, and one that reads it in
 *  quadratic time takes several seconds, so neither a busy machine nor a fast one changes the result. */
const LINEAR_WITHIN_MS = 1_000;

/** The finding of an opener over which a function takes longer than a linear reading does. */
export const slowOverFinding = (opener: string, ms: number): string =>
	`${JSON.stringify(opener)} repeated to ${HOSTILE_TEXT_CHARS} characters took ${Math.round(ms)} ms, where a linear reading takes less than ${LINEAR_WITHIN_MS} ms`;

/** Returns a finding for each of `openers` over which `read` doesn't take linear time, each opener repeated to a long text. */
export function slowOver(read: (text: string) => unknown, openers: readonly string[]): string[] {
	return openers.flatMap((opener) => {
		const text = opener.repeat(Math.ceil(HOSTILE_TEXT_CHARS / opener.length));
		const from = performance.now();
		read(text);
		const ms = performance.now() - from;
		return ms < LINEAR_WITHIN_MS ? [] : [slowOverFinding(opener, ms)];
	});
}
