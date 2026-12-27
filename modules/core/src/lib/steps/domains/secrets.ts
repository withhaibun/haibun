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

// C-DECISION: a text of one or two characters is in most texts, so a search for it would obscure them and hide nothing that a guess wouldn't find.
/** The texts of a setting's secrets that are looked for in other texts: those of three characters and more. */
export const soughtTexts = (texts: readonly string[]): string[] => texts.filter((text) => text.length > 2);

const SECRET_WORDS = /password|passwd|secret|\b(?:token|(?:api|private|access|signing) ?key)$/;
// C-DECISION: `pass` names a password only as the last part of a snake-case name, such as NC_PASS, since a camel-case name such as firstPass names a run, and `pwd` only after another part, such as
// DB_PWD, since a shell states its working directory as PWD.
const SNAKE_CASE_PASS = /(?:^|_)pass$|_pwd$/i;

/** Whether the name of a variable, a setting or an option marks its value secret: it holds password, passwd or secret, or its last word is token, or key after api, private, access or signing. A name
 *  that ends otherwise, such as KEY_DIRECTORY or TURN_MAX_TOKENS, states something about a credential. A setting that no option declares is judged more broadly (`isSecretUndeclared`). */
export const isSecretName = (name: string): boolean => SECRET_WORDS.test(wordsOf(name)) || SNAKE_CASE_PASS.test(name);

/** The last words of a name that a setting of a key or a credential has. */
const KEPT_BY_NAME: ReadonlySet<string> = new Set(["key", "keys", "credential", "credentials"]);
/** A value that is one or more DIDs, separated by commas. */
const DIDS = /^\s*did:[a-z0-9]+:[^\s,]+(?:\s*,\s*did:[a-z0-9]+:[^\s,]+)*\s*$/;

// C-DECISION: a DID is public, as DID Core has it, so a setting such as OWNER_KEYS that names DIDs alone holds no secret unless `isSecretName` marks it.
/** Whether a setting that no option declares holds a secret: `isSecretName` marks its name, or its last word is one of a key or a credential and its value isn't DIDs. */
export const isSecretUndeclared = (name: string, value: string): boolean => isSecretName(name) || (KEPT_BY_NAME.has(wordsOf(name).split(" ").at(-1) ?? "") && !DIDS.test(value));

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
