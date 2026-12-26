/**
 * How a secret's value is stated in a message, an event or a record: as the obscured value, which doesn't reveal it.
 */

import { productData } from "../../domains/protocol.js";
import { isRecord, jsonCarried } from "../../domains/json-text.js";

/** The text that stands in place of a secret's value. */
export const OBSCURED_VALUE = "[o̴b̵s̵c̷u̶r̸e̵d̵]";

/** The `secrets` of an option whose whole value is secret, such as an API key. */
export const wholeValue = (value: string): readonly string[] => [value];

/** Whether a variable's name marks its value secret. */
export const isSecretName = (name: string): boolean => /(password|secret)/i.test(name);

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
