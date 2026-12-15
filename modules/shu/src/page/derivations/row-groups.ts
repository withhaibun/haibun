/**
 * The groups of the index's rows: a table grouped by a field heads each run of rows that share its value, which the read keeps together by
 * ordering by the field. A status's heading also names the schema.org status it matches through `skos:broadMatch`, so the rows of a step
 * that stopped read as a failure, and an Action's status reads by its word.
 */
import { actionStatusOf } from "@haibun/core/lib/domains/action-status.js";
import { actionStatusWord } from "./status-mark.js";
import { referenceOf } from "./record-fields.js";

/** The heading of the rows that state no value of the field they are grouped by. */
export const UNSTATED_GROUP = "unstated";

/** The text of one value of a field, a reference by the text it names its record with. */
const textOf = (value: unknown): string => referenceOf(value)?.text ?? String(value);

/** Returns the heading of the rows whose field states `value`: its text, by the word of the schema.org status it is where it is one, and
 *  with that word beside it where it is a value of a scheme that matches one. */
export function groupHeadingOf(value: unknown): string {
	if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) return UNSTATED_GROUP;
	if (Array.isArray(value)) return value.map(textOf).join(", ");
	const text = textOf(value);
	const word = actionStatusWord(actionStatusOf(text));
	if (word === undefined) return text;
	return actionStatusWord(text) === word ? word : `${text} · ${word}`;
}
