/**
 * The line a call of a waypoint states: its head with each placeholder filled by a quoted value.
 * A caller over a transport states a waypoint call as the head and its values, and the instance writes the line, so a value never
 * writes a line's syntax: a value holding a control character is refused, and the written line must read back as the same values.
 * U-DECISION: a line quotes and reads a quoted term as every line does, which lines that quote JSON rely on, so a value whose escapes or
 * quotes read back as other values, such as one that states the head's own words between quotes, is refused rather than misread.
 */
import { phraseParts } from "../domains/phrase.js";
import { waypointPattern } from "../domains/waypoint-pattern.js";
import { lineOfCall, phraseValues } from "./named-vars.js";

/** A control character, which a line's value doesn't hold: a line ends at a newline, and the others aren't text a reader sees. */
const CONTROL = /\p{Cc}/u;

/** Returns the line that calls the waypoint `head` with `params`, each value quoted in place of its placeholder, or why it is refused: a
 *  value for a placeholder the head doesn't name, a placeholder without a value, a value that holds a control character, or a line that
 *  doesn't read back as the head with the same values. */
export function waypointCallLine(head: string, params: Readonly<Record<string, string>>): string | { refused: string } {
	const pattern = waypointPattern(head);
	const slots = phraseParts(pattern).map(({ name }) => name);
	const unnamed = Object.keys(params).filter((name) => !slots.includes(name));
	if (unnamed.length > 0) return { refused: `the waypoint "${head}" doesn't name ${unnamed.join(", ")}; state a value for each of its placeholders, ${slots.join(", ")}` };
	const missing = slots.filter((name) => params[name] === undefined);
	if (missing.length > 0) return { refused: `the waypoint "${head}" takes a value for ${missing.join(", ")}, which the call doesn't state` };
	const controlled = slots.filter((name) => CONTROL.test(String(params[name])));
	if (controlled.length > 0) return { refused: `a value for ${controlled.join(", ")} holds a control character, which a line doesn't hold; state the value as one line of text` };
	const line = lineOfCall(pattern, params);
	const read = phraseValues(pattern, line);
	const changed = read === undefined ? slots : slots.filter((name) => read[name]?.term !== params[name]);
	if (changed.length > 0) return { refused: `the line "${line}" doesn't read back as the waypoint "${head}" with the values stated for ${changed.join(", ")}` };
	return line;
}
