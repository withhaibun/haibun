/**
 * How a secret's value is stated in a message, an event or a record: as the obscured value, which doesn't reveal it.
 */

import { productData } from "../../domains/protocol.js";
import { isRecord, jsonCarried } from "../../domains/json-text.js";

/** The text that stands in place of a secret's value. */
export const OBSCURED_VALUE = "[o̴b̵s̵c̷u̶r̸e̵d̵]";

/** The `secrets` of an option whose whole value is secret, such as an API key. */
export const wholeValue = (value: string): readonly string[] => [value];

/** The words of a name in lower case, whether it states them in camel case, in snake case, in upper case or apart. */
const wordsOf = (name: string): string =>
	name
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
		.replace(/[^A-Za-z0-9]+/g, " ")
		.trim()
		.toLowerCase();

const SECRET_WORDS = /password|passwd|secret|\b(?:token|(?:api|private|access|signing) ?key)$/;
// C-DECISION: `pass` names a password only as the last part of a snake-case name, such as NC_PASS, since a camel-case name such as firstPass names a run.
const SNAKE_CASE_PASS = /(?:^|_)pass$/i;

/** Whether the name of a variable, a setting or an option marks its value secret: it holds password, passwd or secret, or its last word is token, or key after api, private, access or signing. A name
 *  that ends otherwise, such as KEY_DIRECTORY, OWNER_KEYS or TURN_MAX_TOKENS, states something about a credential, or a public value. */
export const isSecretName = (name: string): boolean => SECRET_WORDS.test(wordsOf(name)) || SNAKE_CASE_PASS.test(name);

// C-DECISION: a field of one character isn't found by itself, since most texts hold the character. The text of the whole value holds it, and a path that reads it reads a secret.
/** The texts a field of a secret's JSON is found by: each text and number of several characters that the JSON holds, at any depth. */
export function textsOfSecretFields(value: unknown): string[] {
	if (typeof value === "object" && value !== null) return Object.values(value).flatMap(textsOfSecretFields);
	return (typeof value === "string" || typeof value === "number") && String(value).length > 1 ? [String(value)] : [];
}

/** The texts a secret's value is found by: its own text, and, where that is a JSON object or list, those of its data's fields, since a path into the value reads one alone. */
export function textsOfSecret(text: string): string[] {
	const held = /^\s*[{[]/.test(text) ? jsonCarried(text) : undefined;
	return [text, ...textsOfSecretFields(isRecord(held) ? productData(held) : held)];
}
