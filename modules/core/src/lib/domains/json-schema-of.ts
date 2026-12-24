/**
 * The memo for converting a Zod schema to JSON Schema.
 *
 * A conversion walks the whole schema and allocates objects during the walk. Every registry build converts the same schemas again,
 * since registering steppers converts the domain of every typed parameter. A schema is a module-level constant, and its
 * conversion depends only on the schema. The memo computes each conversion once per process and returns the held
 * result after that.
 *
 * A caller names its conversion, because one schema converts differently for a caller's input than for a step's
 * output. The memo doesn't hold a conversion that throws, so the next caller receives the same error.
 */
import * as z from "zod";
import { zodTypeLabel } from "./zod-unwrap.js";

const held = new WeakMap<z.ZodType, Map<string, Record<string, unknown>>>();

export function jsonSchemaOf(schema: z.ZodType, conversion: string, convert: () => Record<string, unknown>): Record<string, unknown> {
	let byConversion = held.get(schema);
	if (byConversion === undefined) {
		byConversion = new Map<string, Record<string, unknown>>();
		held.set(schema, byConversion);
	}
	const hit = byConversion.get(conversion);
	if (hit !== undefined) return hit;
	const made = convert();
	byConversion.set(conversion, made);
	return made;
}

/** The refusal of a field whose type JSON Schema doesn't represent, naming the subject that declares it. */
export const unrepresentableFieldRefusal = (subject: string, nodeType: string): string =>
	`${subject} declares a "${nodeType}" field. JSON Schema doesn't represent that type; declare the field with a type that JSON Schema represents`;
/**
 * Returns a schema as JSON Schema for discovery, MCP and forms. `io` selects the input a caller supplies or the output a
 * step returns. A date converts to an ISO date-time string. A field type without a JSON Schema form throws an error at
 * registration, and the error message names `subject` as the field's declaration.
 */
export function jsonSchemaFor(subject: string, schema: z.ZodType, io: "input" | "output"): Record<string, unknown> {
	return jsonSchemaOf(schema, io, () =>
		z.toJSONSchema(schema, {
			io,
			unrepresentable: "any",
			override: (ctx) => {
				const nodeType = zodTypeLabel(ctx.zodSchema);
				if (nodeType === "date") {
					ctx.jsonSchema.type = "string";
					ctx.jsonSchema.format = "date-time";
					return;
				}
				if (nodeType && UNREPRESENTABLE_ZOD_TYPES.has(nodeType)) {
					throw new Error(unrepresentableFieldRefusal(subject, nodeType));
				}
			},
		}),
	);
}

/** Zod types without a JSON Schema representation. A date isn't listed, since it converts to a date-time string. A
 * domain that declares one of these types can't have a form or client-side validation, so registration throws. */
const UNREPRESENTABLE_ZOD_TYPES = new Set(["bigint", "symbol", "undefined", "void", "never", "function", "map", "set", "promise", "custom", "file"]);

/** The JSON Schema keyword of a field that only the page sets, such as how the index presents a page. A model's tool leaves the
 *  field out, so a turn's first request doesn't carry it. */
export const UI_ONLY = "uiOnly";

/** Marks `schema` as a field that only the page sets. */
export const uiOnly = <T extends z.ZodType>(schema: T): T => schema.meta({ [UI_ONLY]: true });

/** The refusal of a record that states `field` and leaves out `needed`, which every record that states `field` holds. */
export const dependentFieldRefusal = (needed: string, field: string): string => `${needed} is required where ${field} is stated`;

/** Returns `schema` requiring, of a record that states a field `needs` names, each field `needs` lists for it, as JSON Schema's `dependentRequired` keyword states it. */
export function dependentRequired<S extends z.ZodRawShape>(schema: z.ZodObject<S>, needs: { [Field in keyof S & string]?: readonly (keyof S & string)[] }): z.ZodObject<S> {
	return schema
		.superRefine((record: Record<string, unknown>, ctx) => {
			for (const [field, needed] of Object.entries<readonly string[] | undefined>(needs))
				for (const name of record[field] === undefined ? [] : (needed ?? []))
					if (record[name] === undefined) ctx.addIssue({ code: "custom", path: [name], message: dependentFieldRefusal(name, field) });
		})
		.meta({ ...schema.meta(), dependentRequired: needs });
}

/** Returns `schema` without the fields `uiOnly` marks, at any depth, and without their names in each `required` list. */
export function withoutUiOnly(schema: Record<string, unknown>): Record<string, unknown> {
	const kept = Object.entries(schema).map(([key, value]) => {
		if (key === "properties" && isSchemaRecord(value)) {
			const fields = Object.entries(value).filter(([, field]) => !(isSchemaRecord(field) && field[UI_ONLY] === true));
			return [key, Object.fromEntries(fields.map(([name, field]) => [name, isSchemaRecord(field) ? withoutUiOnly(field) : field]))];
		}
		if (Array.isArray(value)) return [key, value.map((item) => (isSchemaRecord(item) ? withoutUiOnly(item) : item))];
		return [key, isSchemaRecord(value) ? withoutUiOnly(value) : value];
	});
	const stripped = Object.fromEntries(kept);
	const properties = isSchemaRecord(stripped.properties) ? stripped.properties : undefined;
	if (properties === undefined || !Array.isArray(stripped.required)) return stripped;
	const required: unknown[] = stripped.required;
	return { ...stripped, required: required.filter((name) => typeof name === "string" && name in properties) };
}

/** Whether `value` is an object of a JSON Schema, which holds keywords by name. */
const isSchemaRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
