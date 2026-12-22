/**
 * A step form's inputs as its input schema declares them. A text, a number, a list of items and a name with a value are each an input
 * kind, and an object with properties and a list of objects hold the inputs of their fields and rows, to any depth. A form key names an
 * input by its path, such as `claims.0.name`, and `paramsFromValues` builds the parameters the step takes from the keys a form holds.
 * `startValues` states the keys and the row counts that start a form with a value a statement gave it.
 */
import { JsonObjectTextSchema, RecordSchema } from "@haibun/core/lib/domains/json-text.js";

export type TInputProperty = {
	type?: string;
	format?: string;
	description?: string;
	enum?: string[];
	anyOf?: TInputProperty[];
	items?: TInputProperty;
	properties?: Record<string, TInputProperty>;
	additionalProperties?: boolean | TInputProperty;
	required?: string[];
	$ref?: string;
	[key: string]: unknown;
};
export type TInputSchema = { properties?: Record<string, TInputProperty>; required?: string[] };

/** The kinds of input a property is entered as. */
export const INPUT_KIND = { text: "text", number: "number", lines: "lines", composite: "composite", rows: "rows", pairs: "pairs" } as const;
export type TInputKind = (typeof INPUT_KIND)[keyof typeof INPUT_KIND];

/** The fields of a form key's path, which are an object's property names and a list's row numbers. */
export const PATH_SEPARATOR = ".";
/** The names of the two inputs of a row that pairs a name with its value. */
export const PAIR = { name: "name", value: "value" } as const;

/** The branch of a property that a union states one input for: a property that may be null states its other branch, and a property that
 *  is a list or an object states that branch, since a list holds one item where the property also takes one. */
export function resolved(prop: TInputProperty | undefined): TInputProperty | undefined {
	if (prop?.anyOf === undefined) return prop;
	const branches = prop.anyOf.filter(({ type }) => type !== "null");
	const chosen = branches.find(({ type }) => type === "array") ?? branches.find(({ type }) => type === "object") ?? branches[0];
	return chosen === undefined ? prop : { description: prop.description, ...chosen };
}

/** Whether `prop` names a definition of its schema, as a structure that holds itself does, such as a statement: the form doesn't follow
 *  the definition, so a structure is entered as its JSON text. */
export const namesDefinition = (prop: TInputProperty | undefined): boolean => prop?.type === undefined && prop?.$ref !== undefined;

const SCALAR = ["string", "number", "integer", "boolean"];
const isScalar = (prop: TInputProperty | undefined): boolean => prop === undefined || prop.type === undefined || SCALAR.includes(prop.type);

/** The kind of input `prop` is entered as. A property of a type the form can't generate from its schema, such as an object that states
 *  neither properties nor a value type, is entered as text. */
export function inputKindOf(declared: TInputProperty | undefined): TInputKind {
	const prop = resolved(declared);
	if (prop?.type === "number" || prop?.type === "integer") return INPUT_KIND.number;
	if (prop?.type === "array") {
		const items = resolved(prop.items);
		if (items?.type === "object" && Object.keys(items.properties ?? {}).length > 0) return INPUT_KIND.rows;
		return isScalar(items) ? INPUT_KIND.lines : INPUT_KIND.text;
	}
	if (prop?.type !== "object") return INPUT_KIND.text;
	if (Object.keys(prop.properties ?? {}).length > 0) return INPUT_KIND.composite;
	const values = prop.additionalProperties;
	return values !== undefined && values !== false && isScalar(values === true ? undefined : values) ? INPUT_KIND.pairs : INPUT_KIND.text;
}

/** The properties of the object `prop` states. */
export const propertiesOf = (prop: TInputProperty | undefined): Record<string, TInputProperty> => resolved(prop)?.properties ?? {};
/** The property each row of the list `prop` states. */
export const itemsOf = (prop: TInputProperty | undefined): TInputProperty | undefined => resolved(resolved(prop)?.items);
/** The property each value of the record `prop` states, undefined where it states none. */
export const valuesOfRecord = (prop: TInputProperty | undefined): TInputProperty | undefined => {
	const values = resolved(prop)?.additionalProperties;
	return typeof values === "object" ? values : undefined;
};

/** Text that opens a JSON object or list. */
const OPENS_STRUCTURE = /^\s*[[{]/;
/** Whether the text `value` of `prop` is a structure's JSON. A definition may also take a text, as a JSON value does, so its value is JSON
 *  only where it opens a structure, and is otherwise the text a person entered, which the step's own check reads. */
const isStructureText = (value: string, prop: TInputProperty | undefined): boolean =>
	namesDefinition(prop) ? OPENS_STRUCTURE.test(value) : (prop?.type === "object" || prop?.type === "array") && value !== "";

/** Returns a form value as its property states it: each line that holds text for a list, JSON for another structure, and a number for a
 *  number. */
export function typedValue(value: string, declared: TInputProperty | undefined): unknown {
	const prop = resolved(declared);
	const kind = inputKindOf(prop);
	if (kind === INPUT_KIND.lines) {
		const lines = value.split("\n").filter((line) => line.trim() !== "");
		return itemsOf(prop)?.type === "string" || itemsOf(prop) === undefined ? lines : lines.map((line) => typedValue(line, itemsOf(prop)));
	}
	if (isStructureText(value, prop)) return JSON.parse(value);
	if ((prop?.type === "number" || prop?.type === "integer") && value !== "") return Number(value);
	if (prop?.type === "boolean" && value !== "") return value === "true";
	return value;
}

/** The first field of `path` and the fields after it. */
const split = (path: string): [string, string] => {
	const at = path.indexOf(PATH_SEPARATOR);
	return at < 0 ? [path, ""] : [path.slice(0, at), path.slice(at + 1)];
};

/** Groups the form's entries by the first field of their path, each with the rest of its path. An entry whose path ends there states the
 *  input's own value, under the empty path. */
function grouped(entries: Record<string, string>): Map<string, Record<string, string>> {
	const groups = new Map<string, Record<string, string>>();
	for (const [path, value] of Object.entries(entries)) {
		const [first, rest] = split(path);
		groups.set(first, { ...groups.get(first), [rest]: value });
	}
	return groups;
}

const byRow = ([a]: [string, unknown], [b]: [string, unknown]): number => Number(a) - Number(b);

/** Builds the value of the property `prop` from the form's entries below it, each keyed by its path below the property, or by the empty
 *  path where it is the property's own input. Returns undefined where the form holds no entry. */
export function buildInput(prop: TInputProperty | undefined, entries: Record<string, string>): unknown {
	if (Object.keys(entries).length === 0) return undefined;
	const own = entries[""];
	if (own !== undefined) return typedValue(own, prop);
	const groups = grouped(entries);
	const kind = inputKindOf(prop);
	if (kind === INPUT_KIND.rows) return [...groups].sort(byRow).map(([, row]) => buildInput(itemsOf(prop), row));
	if (kind === INPUT_KIND.pairs) {
		const pairs = [...groups]
			.sort(byRow)
			.flatMap(([, row]) => (row[PAIR.name] === undefined || row[PAIR.name] === "" ? [] : [[row[PAIR.name], typedValue(row[PAIR.value] ?? "", valuesOfRecord(prop))] as const]));
		return Object.fromEntries(pairs);
	}
	const fields = propertiesOf(prop);
	return Object.fromEntries([...groups].map(([field, sub]) => [field, buildInput(fields[field], sub)]));
}

/** Builds the parameters a step takes from the form's entries, each keyed by the path of its input. An input of a field or a row that
 *  holds no text states no value. */
export function paramsFromValues(values: Record<string, string>, schema: TInputSchema): Record<string, unknown> {
	const stated = Object.fromEntries(Object.entries(values).filter(([path, value]) => value !== "" || !path.includes(PATH_SEPARATOR)));
	return Object.fromEntries([...grouped(stated)].map(([param, entries]) => [param, buildInput(schema.properties?.[param], entries)]));
}

/** What starts a form with a value: the entry of each input it holds, by the path of the input, and the number of rows each list holds,
 *  by the path of the list. */
export type TStartValues = { values: Record<string, string>; rows: Record<string, number> };

const textOf = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

/** The start of the refusal of a rows input at `path` that is given something other than a list of rows. */
export const rowsExpectedRefusal = (path: string): string => `${path} takes a list of rows`;

/** Returns what starts the inputs of the property `prop` at `path` with `held`, which the step's statement gave as text or as the
 *  structure its text states. Throws for a value that isn't the structure its property states. */
export function startValues(path: string, prop: TInputProperty | undefined, held: unknown): TStartValues {
	const kind = inputKindOf(prop);
	const parsed = typeof held === "string" && ([INPUT_KIND.composite, INPUT_KIND.rows, INPUT_KIND.pairs] as string[]).includes(kind) ? JSON.parse(held) : held;
	const merged = (parts: TStartValues[]): TStartValues => ({
		values: Object.assign({}, ...parts.map((part) => part.values)),
		rows: Object.assign({}, ...parts.map((part) => part.rows)),
	});
	if (kind === INPUT_KIND.composite) {
		const fields = propertiesOf(prop);
		return merged(
			Object.entries(JsonObjectTextSchema.parse(JSON.stringify(parsed))).map(([field, value]) => startValues(`${path}${PATH_SEPARATOR}${field}`, fields[field], value)),
		);
	}
	if (kind === INPUT_KIND.rows) {
		if (!Array.isArray(parsed)) throw new Error(`${rowsExpectedRefusal(path)}, and is given ${textOf(parsed)}`);
		const rows = parsed.map((row, at) => startValues(`${path}${PATH_SEPARATOR}${at}`, itemsOf(prop), row));
		return { ...merged(rows), rows: { ...merged(rows).rows, [path]: parsed.length } };
	}
	if (kind === INPUT_KIND.pairs) {
		const pairs = Object.entries(RecordSchema.parse(parsed));
		const values = Object.fromEntries(
			pairs.flatMap(([name, value], at) => [
				[`${path}${PATH_SEPARATOR}${at}${PATH_SEPARATOR}${PAIR.name}`, name],
				[`${path}${PATH_SEPARATOR}${at}${PATH_SEPARATOR}${PAIR.value}`, textOf(value)],
			]),
		);
		return { values, rows: { [path]: pairs.length } };
	}
	if (kind === INPUT_KIND.lines && Array.isArray(held)) return { values: { [path]: held.map(textOf).join("\n") }, rows: {} };
	if (kind === INPUT_KIND.lines && typeof held === "string") return { values: { [path]: JSON.parse(held).map(textOf).join("\n") }, rows: {} };
	return { values: { [path]: textOf(held) }, rows: {} };
}

/** The entries and row counts of a form without row `at` of the list at `path`: its entries are dropped and the rows after it move up. */
export function withoutRow(start: TStartValues, path: string, at: number): TStartValues {
	const prefix = `${path}${PATH_SEPARATOR}`;
	const entries = Object.entries(start.values).flatMap(([key, value]): [string, string][] => {
		if (!key.startsWith(prefix)) return [[key, value]];
		const [row, rest] = split(key.slice(prefix.length));
		const index = Number(row);
		if (index === at) return [];
		return [[`${prefix}${index > at ? index - 1 : index}${PATH_SEPARATOR}${rest}`, value]];
	});
	return { values: Object.fromEntries(entries), rows: { ...start.rows, [path]: Math.max((start.rows[path] ?? 0) - 1, 0) } };
}
