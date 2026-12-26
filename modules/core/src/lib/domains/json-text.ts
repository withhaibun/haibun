import * as z from "zod";
import { navigateValue } from "./dot-path.js";

/** The statement that text isn't JSON, which precedes the parser's reason and the text. */
export const NOT_JSON_TEXT_SAID = "is text that isn't JSON";

/** The refusal of text that isn't JSON, which states the parser's reason and the start of the text. */
export const notJsonTextRefusal = (reason: string, text: string): string => `${NOT_JSON_TEXT_SAID} (${reason}): ${text.slice(0, 120)}`;

/** JSON text's value. Text that isn't JSON is refused through `ctx`, with the parser's reason and the text. */
export function parseJsonText(text: string, ctx: z.RefinementCtx): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch (e) {
		ctx.addIssue({ code: "custom", message: notJsonTextRefusal((e as Error).message, text) });
		return z.NEVER;
	}
}

/** The value text carries as JSON, or undefined where the text isn't JSON: for text that may or may not carry it, such as
 *  what a reader wrote, a stored item, or an attribute of sanitized markup. */
export function jsonCarried(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

/**
 * A schema that also takes its value as JSON text, the form a feature line writes a composite in: text is parsed and then
 * checked by `schema`. Text that isn't JSON is refused there, before anything else is checked. Its JSON Schema is
 * `schema`'s, the form a call sends. Its input type is JSON text or `schema`'s input, so `z.input` of a schema that holds it states
 * both forms a caller writes.
 */
export function fromJsonText<T extends z.ZodType>(schema: T) {
	return z.preprocess((value: string | z.input<T>, ctx) => (typeof value === "string" ? parseJsonText(value, ctx) : value), schema);
}

/** A JSON object read whole, as a record's JSON body or a signed document holds one. */
export const JsonObjectSchema = z.record(z.string(), z.json());
/** A JSON object, or JSON text that carries one. */
export const JsonObjectTextSchema = fromJsonText(JsonObjectSchema);

/** An object read by its keys, whatever its values hold. */
export const RecordSchema = z.record(z.string(), z.unknown());
export const RecordsSchema = z.array(RecordSchema);

/** Each text and number that a JSON value holds, at any depth, as a text. */
export function textsOfJson(value: unknown): string[] {
	if (typeof value === "object" && value !== null) return Object.values(value).flatMap(textsOfJson);
	return typeof value === "string" || typeof value === "number" ? [String(value)] : [];
}

/** Returns a field's value as a store holds it: a time as its instant's ISO text, which a read returns as every store returns it,
 *  and any other value as it is. */
export const heldValue = (value: unknown): unknown => (value instanceof Date ? value.toISOString() : value);

/** Whether a value is an object read by its keys, checked without copying it, for a value a schema has already checked or
 *  that `JSON.parse` returned. */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A value as an object read by its keys, checked without copying it; a value that isn't one is refused, named `what`. */
export function recordOf(value: unknown, what: string): Record<string, unknown> {
	if (!isRecord(value)) throw new Error(`${what} isn't an object: ${Array.isArray(value) ? "array" : typeof value}`);
	return value;
}

/** The value a refusal states for a field the record doesn't hold. */
export const MISSING_VALUE = "missing";

/** Returns a value as a refusal states it: a time as its instant, and any other value as its JSON, cut at 120 characters. */
function asWritten(value: unknown): string {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? "an invalid Date" : value.toISOString();
	if (value === undefined) return MISSING_VALUE;
	// JSON.stringify returns undefined for a function or a symbol, which its declaration doesn't state.
	const written = JSON.stringify(value) as string | undefined;
	return written === undefined ? String(value) : written.length > 120 ? `${written.slice(0, 120)}…` : written;
}

/** The statement of a field a schema refused, which names the field and states the value written for it. */
export const refusedFieldSaid = (at: string, value: unknown): string => `${at} is ${asWritten(value)}`;

/** Returns each field a schema refused, with the value written for it. */
function refusedFields(error: z.ZodError, input: unknown): string {
	return error.issues
		.map((issue) => {
			const at = issue.path.map(String).join(".");
			const held = navigateValue(input, issue.path.map(String)).value;
			return `${refusedFieldSaid(at === "" ? "the record" : at, held)}, and ${issue.message.replace(/^Invalid input: /, "")}`;
		})
		.join("; ");
}

/** The start of the refusal of a record that doesn't fit its type's schema, as a write or a read of it takes the refusal. */
export const unfitRecordRefusal = (label: string, writing: boolean): string =>
	writing ? `A ${label} record can't be written because it doesn't fit its type's schema` : `A stored ${label} record can't be read because it doesn't fit its type's schema`;

/** The remedy of a write of a record that doesn't fit its type's schema, which says what the write needs. */
export const WRITE_REMEDY = "Write the fields as the type's schema requires.";

/** The remedy of a read of a stored record that doesn't fit its type's schema, which says how to correct the store, or the declaration of a type that is declared again in another shape. */
export const READ_REMEDY = "Correct the stored record to fit the schema, write it again, or declare the type in the shape the record was written in.";

/** Returns what a type's schema parsed of a record, as the schema's output. A record the schema refuses is refused with each
 *  field's cause, so a store writes, and a read returns, only records that fit their type: `writing` names the write, else the read. */
export function parsedRecord<S extends z.ZodType>(schema: S, label: string, value: unknown, writing: boolean): z.output<S> {
	const parsed = schema.safeParse(value);
	if (parsed.success) return parsed.data;
	throw new Error(`${unfitRecordRefusal(label, writing)}: ${refusedFields(parsed.error, value)}. ${writing ? WRITE_REMEDY : READ_REMEDY}`);
}

/** Returns a record its type's schema parsed, as `parsedRecord` parses it, read by its fields. */
export const schemaRecord = (schema: z.ZodType, label: string, value: unknown, writing: boolean): Record<string, unknown> =>
	recordOf(parsedRecord(schema, label, value, writing), `a ${label} record`);
