/** The text of a value a run holds, as a message states it and as a template of each kind takes it. */
import { heldValue } from "../../domains/json-text.js";
import { productData } from "../../domains/protocol.js";
import { quotedTerm } from "./quoted-term.js";

/** A value's text: an instant as its ISO 8601 text, a structured value as the JSON of its own data, without the markers dispatch adds to a step's products, and any other value as it
 *  prints. */
export function textOfValue(value: unknown): string {
	const held = heldValue(value);
	if (typeof held !== "object" || held === null) return String(held);
	return JSON.stringify(Array.isArray(held) ? held : productData(held as Record<string, unknown>));
}

/** The characters that state a value's text within a JSON string. */
const jsonCharacters = (value: unknown): string => JSON.stringify(textOfValue(value)).slice(1, -1);

/** Writes the value of a name in braces into a template, where `quoted` is whether the name is within quotes. */
export type TValueWriter = (value: unknown, quoted: boolean) => string;
/** How a template of each kind takes a value, so a value that holds a quote stays the one value its place states: a text takes its text; JSON takes its text within a string, and its
 *  JSON elsewhere; a page's target, or JSON that a line writes for a step's parameter, takes its text within a JSON string; and a name takes its text within the quoted identifier of a CURIE. */
export const WRITES_VALUE = {
	text: textOfValue,
	json: (value, quoted) => (quoted ? jsonCharacters(value) : typeof heldValue(value) === "string" ? JSON.stringify(heldValue(value)) : textOfValue(value)),
	target: (value, quoted) => (quoted ? jsonCharacters(value) : textOfValue(value)),
	name: (value, quoted) => (quoted ? quotedTerm(textOfValue(value)).slice(1, -1) : textOfValue(value)),
} as const satisfies Record<string, TValueWriter>;
