/**
 * A step form's inputs as its input schema declares them. A text, a number, a choice among the values a schema lists, a record a person
 * picks, a list of texts and a name with a value are each an input kind, and an object with properties and a list of objects, choices or
 * records hold the inputs of their fields and rows, to any depth. A form key names an input by its path, such as `claims.0.name`, and
 * `paramsFromValues` builds the parameters the step takes from the keys a form holds. `startValues` states the keys and the row counts that
 * start a form with a value a statement gave it.
 */
import { JsonObjectTextSchema, RecordSchema } from "@haibun/core/lib/domains/json-text.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { NODE_KEY, recordOfCurie, referenceTo } from "@haibun/core/lib/records/domains/unit.js";

/** A value a schema lists among the ones a property takes. */
type TChoice = string | number | boolean | null;

export type TInputProperty = {
	type?: string;
	format?: string;
	description?: string;
	enum?: TChoice[];
	const?: TChoice;
	anyOf?: TInputProperty[];
	items?: TInputProperty;
	maxItems?: number;
	properties?: Record<string, TInputProperty>;
	additionalProperties?: boolean | TInputProperty;
	required?: string[];
	$ref?: string;
	/** The types whose records the property names, where it names a record. The form states them from the page's catalog (`form-schema.ts`). */
	recordTypes?: readonly string[];
	/** The type that declares the property, where it is a field or a relation of a record. The form states it from the page's catalog, and names the property's
	 *  input by the term the type declares. */
	of?: string;
	/** The label of the relation the property writes, where a person adds it to a record beside the fields its schema states. */
	link?: string;
	[key: string]: unknown;
};
export type TInputSchema = { properties?: Record<string, TInputProperty>; required?: string[] };

/** The kinds of input a property is entered as. */
export const INPUT_KIND = { text: "text", number: "number", choice: "choice", record: "record", lines: "lines", composite: "composite", rows: "rows", pairs: "pairs" } as const;
export type TInputKind = (typeof INPUT_KIND)[keyof typeof INPUT_KIND];

/** The fields of a form key's path, which are an object's property names and a list's row numbers. */
export const PATH_SEPARATOR = ".";
/** Returns the path of the input `name` below the input at `path`. */
export const pathBelow = (path: string, name: string | number): string => `${path}${PATH_SEPARATOR}${name}`;
/** The names of the two inputs of a row that pairs a name with its value. */
export const PAIR = { name: "name", value: "value" } as const;

/** The values `prop` lists, where it states its one value or its values. */
const listed = ({ const: only, enum: values }: TInputProperty): TChoice[] | undefined => (only === undefined ? values : [only]);

/** The branch of a property that a union states one input for: a property that may be null states its other branch, a union of listed values
 *  states them as one list, and a property that is a list or an object states that branch, since a list holds one item where the property
 *  also takes one. */
export function resolved(prop: TInputProperty | undefined): TInputProperty | undefined {
	if (prop === undefined) return undefined;
	if (prop.anyOf === undefined) return prop.const === undefined ? prop : { ...prop, enum: listed(prop) };
	const { anyOf, ...stated } = prop;
	const branches = anyOf.filter(({ type }) => type !== "null");
	const values = branches.flatMap((branch) => listed(branch) ?? []);
	const chosen = branches.find(({ type }) => type === "array") ?? branches.find(({ type }) => type === "object") ?? branches[0];
	if (chosen === undefined) return prop;
	return { ...stated, ...chosen, ...(branches.every((branch) => listed(branch) !== undefined) ? { enum: values } : {}) };
}

/** Whether `prop` takes any JSON value, since it states no type, or names a definition of its schema, as a structure that holds itself does, such
 *  as a statement. The form doesn't follow the definition, so a structure is entered as its JSON text. */
export const takesJson = (prop: TInputProperty | undefined): boolean => prop !== undefined && prop.type === undefined && prop.enum === undefined;

const SCALAR = ["string", "number", "integer", "boolean"];
const isScalar = (prop: TInputProperty | undefined): boolean => prop === undefined || prop.type === undefined || SCALAR.includes(prop.type);

/** The kinds whose list is entered as a row for each item. */
const ROW_KINDS: readonly TInputKind[] = [INPUT_KIND.composite, INPUT_KIND.choice, INPUT_KIND.record];

/** The kind of input `prop` is entered as. A property of a type the form can't generate from its schema, such as an object that states
 *  neither properties nor a value type, is entered as text. */
export function inputKindOf(declared: TInputProperty | undefined): TInputKind {
	const prop = resolved(declared);
	if (prop?.enum !== undefined || prop?.type === "boolean") return INPUT_KIND.choice;
	if (prop?.recordTypes !== undefined) return INPUT_KIND.record;
	if (prop?.type === "number" || prop?.type === "integer") return INPUT_KIND.number;
	if (prop?.type === "array") {
		if (ROW_KINDS.includes(inputKindOf(prop.items))) return INPUT_KIND.rows;
		return isScalar(itemsOf(prop)) ? INPUT_KIND.lines : INPUT_KIND.text;
	}
	if (prop?.type !== "object") return INPUT_KIND.text;
	if (Object.keys(prop.properties ?? {}).length > 0) return INPUT_KIND.composite;
	const values = prop.additionalProperties;
	return values !== undefined && values !== false && isScalar(values === true ? undefined : values) ? INPUT_KIND.pairs : INPUT_KIND.text;
}

/** The properties of the object `prop` states. */
export const propertiesOf = (prop: TInputProperty | undefined): Record<string, TInputProperty> => resolved(prop)?.properties ?? {};
/** Returns the value `held`, which a link or a view states for the property `prop`, in the form that `prop` takes, at each depth: a record is its id where `prop` is text, and an id is a record where `prop` is an
 *  object. */
export function fixedAs(prop: TInputProperty | undefined, held: unknown): unknown {
	const type = resolved(prop)?.type;
	const record = RecordSchema.safeParse(held).data;
	if (type === "string") return record !== undefined && "id" in record ? record.id : held;
	if (type !== "object") return held;
	if (typeof held === "string") return { id: held };
	return record === undefined ? held : Object.fromEntries(Object.entries(record).map(([name, value]) => [name, fixedAs(propertiesOf(prop)[name], value)]));
}
/** The property each row of the list `prop` states. */
export const itemsOf = (prop: TInputProperty | undefined): TInputProperty | undefined => resolved(resolved(prop)?.items);
/** The property each value of the record `prop` states, undefined where it states none. */
export const valuesOfRecord = (prop: TInputProperty | undefined): TInputProperty | undefined => {
	const values = resolved(prop)?.additionalProperties;
	return typeof values === "object" ? values : undefined;
};

/** The values a choice offers, as text: the ones its property lists, or a boolean's two. */
export const choicesOf = (prop: TInputProperty | undefined): string[] => (resolved(prop)?.enum ?? [true, false]).map(String);

/** The number of rows the list `prop` at `path` shows: the count the form holds, or else one to fill in, and none of a relation a person hasn't added. */
export const rowsShown = (rows: Readonly<Record<string, number>>, path: string, prop: TInputProperty | undefined): number =>
	rows[path] ?? (resolved(prop)?.link === undefined ? 1 : 0);

/** The fields of an individual's address, which a parameter that takes one states. */
const ADDRESS = { type: "persistedAs", id: "id" } as const satisfies Record<string, keyof TIndividualAddress>;
/** Whether `prop` writes the record it names as a reference, `{"@id": "Type:id"}`, rather than as its address or its id. */
const writesReference = (prop: TInputProperty): boolean => prop.properties?.[NODE_KEY.id] !== undefined;

/** The keys of the inputs that state the record `prop` names at `path`: the record's id, and its type where the property may name records of several
 *  types or states the type. A property that holds the id alone states it at its own path. */
export function recordKeys(path: string, prop: TInputProperty): { readonly type?: string; readonly id: string } {
	if (prop.type === "string") return { id: path };
	const { type, id } = writesReference(prop) ? NODE_KEY : ADDRESS;
	const statesType = prop.properties?.[type] !== undefined || (prop.recordTypes ?? []).length > 1;
	return { id: pathBelow(path, id), ...(statesType ? { type: pathBelow(path, type) } : {}) };
}

/** The type of the record `prop` names, where it names records of one type. */
export const onlyRecordType = ({ recordTypes = [] }: TInputProperty): string | undefined => (recordTypes.length === 1 ? itemAt(recordTypes, 0) : undefined);

/** Text that opens a JSON object or list. */
const OPENS_STRUCTURE = /^\s*[[{]/;
/** What a person writes where they state a JSON value other than bare text: a structure, a quoted text, a number, or one of JSON's words. */
const WRITTEN_AS_JSON = /^\s*(?:[[{"]|(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)\s*$)/;
/** The value a person entered into a field that takes any JSON value: the JSON they wrote, or else the text itself, which a person who means a
 *  number's or a word's text quotes. Throws for a structure or a quoted text that isn't JSON. */
const anyValue = (entered: string): unknown => (WRITTEN_AS_JSON.test(entered) ? JSON.parse(entered) : entered);

/** The JSON type of the value a form takes what a person entered into a field of any value as, or why it takes none. */
export function anyValueType(entered: string): string {
	try {
		const value = anyValue(entered);
		if (value === null) return "null";
		return Array.isArray(value) ? "array" : typeof value;
	} catch {
		return "not yet JSON";
	}
}

/** The paths of the type inputs a form leaves empty where it states a record by its id and the record may be of several types, each of which a
 *  reference needs. */
export function unchosenTypes(values: Record<string, string>, schema: TInputSchema): string[] {
	const idInput = `${PATH_SEPARATOR}${NODE_KEY.id}`;
	return Object.entries(values).flatMap(([path, id]) => {
		if (id === "" || !path.endsWith(idInput)) return [];
		const record = path.slice(0, -idInput.length);
		const type = pathBelow(record, NODE_KEY.type);
		const prop = record
			.split(PATH_SEPARATOR)
			.reduce<TInputProperty | undefined>((held, segment) => (inputKindOf(held) === INPUT_KIND.rows ? itemsOf(held) : propertiesOf(held)[segment]), {
				type: "object",
				properties: schema.properties,
			});
		return (resolved(prop)?.recordTypes ?? []).length > 1 && (values[type] ?? "") === "" ? [type] : [];
	});
}

/** Returns a form value as its property states it: each line that holds text for a list, the listed value a choice names, JSON for another
 *  structure, and a number for a number. */
export function typedValue(value: string, declared: TInputProperty | undefined): unknown {
	const prop = resolved(declared);
	const kind = inputKindOf(prop);
	if (kind === INPUT_KIND.lines) {
		const lines = value.split("\n").filter((line) => line.trim() !== "");
		return itemsOf(prop)?.type === "string" || itemsOf(prop) === undefined ? lines : lines.map((line) => typedValue(line, itemsOf(prop)));
	}
	if (prop?.enum !== undefined) return prop.enum.find((choice) => String(choice) === value) ?? value;
	if (takesJson(prop)) return anyValue(value);
	if ((prop?.type === "object" || prop?.type === "array") && value !== "") return JSON.parse(value);
	if ((prop?.type === "number" || prop?.type === "integer") && value !== "") return Number(value);
	if (prop?.type === "boolean" && value !== "") return value === "true";
	return value;
}

/** The first field of `path` and the fields after it. */
export const splitPath = (path: string): [string, string] => {
	const at = path.indexOf(PATH_SEPARATOR);
	return at < 0 ? [path, ""] : [path.slice(0, at), path.slice(at + 1)];
};

/** Groups the form's entries by the first field of their path, each with the rest of its path. An entry whose path ends there states the
 *  input's own value, under the empty path. */
function grouped(entries: Record<string, string>): Map<string, Record<string, string>> {
	const groups = new Map<string, Record<string, string>>();
	for (const [path, value] of Object.entries(entries)) {
		const [first, rest] = splitPath(path);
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
	const record = resolved(prop);
	if (kind === INPUT_KIND.record && record !== undefined && writesReference(record)) {
		const { [NODE_KEY.type]: type = onlyRecordType(record), [NODE_KEY.id]: id } = entries;
		// A relation whose type or id a person hasn't stated names no record, which the check of the step's input states.
		return type === undefined || id === undefined ? {} : referenceTo(type, id);
	}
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

/** A value as the text it is written as: a text as it is, anything else as JSON. */
export const textOf = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

/** The start of the refusal of a rows input at `path` that is given something other than a list of rows. */
export const rowsExpectedRefusal = (path: string): string => `${path} takes a list of rows`;

/** The refusal of a value that names no record for the input at `path`, which takes a record of one of `types`. */
export const recordExpectedRefusal = (path: string, types: readonly string[], held: unknown): string =>
	`${path} takes a record of ${types.join(" or ")}, as its id or as a reference Type:id, and is given ${textOf(held)}`;

/** Returns the record `held` names for the property `prop` at `path`, as a statement states it: a reference, an address, or the record's id. Throws for a
 *  value that names no record, or a record of a type the property doesn't name. */
function statedRecord(path: string, { recordTypes = [] }: TInputProperty, held: unknown): { type?: string; id: string } {
	const stated = typeof held === "string" && OPENS_STRUCTURE.test(held) ? JSON.parse(held) : held;
	if (typeof stated === "string") return { id: stated };
	const { [NODE_KEY.id]: reference, [ADDRESS.type]: persistedAs, [ADDRESS.id]: id } = RecordSchema.parse(stated);
	const { label: type, id: named } = recordOfCurie(reference) ?? { label: persistedAs, id };
	if (typeof named !== "string" || (type !== undefined && (typeof type !== "string" || !recordTypes.includes(type))))
		throw new Error(recordExpectedRefusal(path, recordTypes, held));
	return { ...(type === undefined ? {} : { type }), id: named };
}

/** Returns what starts the inputs of the property `prop` at `path` with `held`, which the step's statement gave as text or as the
 *  structure its text states. Throws for a value that isn't the structure its property states. */
export function startValues(path: string, prop: TInputProperty | undefined, held: unknown): TStartValues {
	const kind = inputKindOf(prop);
	const record = resolved(prop);
	if (kind === INPUT_KIND.record && record !== undefined) {
		const { type, id } = statedRecord(path, record, held);
		const keys = recordKeys(path, record);
		return { values: { ...(keys.type === undefined || type === undefined ? {} : { [keys.type]: type }), [keys.id]: id }, rows: {} };
	}
	const parsed = typeof held === "string" && ([INPUT_KIND.composite, INPUT_KIND.rows, INPUT_KIND.pairs] as string[]).includes(kind) ? JSON.parse(held) : held;
	const merged = (parts: TStartValues[]): TStartValues => ({
		values: Object.assign({}, ...parts.map((part) => part.values)),
		rows: Object.assign({}, ...parts.map((part) => part.rows)),
	});
	if (kind === INPUT_KIND.composite) {
		const fields = propertiesOf(prop);
		return merged(Object.entries(JsonObjectTextSchema.parse(JSON.stringify(parsed))).map(([field, value]) => startValues(pathBelow(path, field), fields[field], value)));
	}
	if (kind === INPUT_KIND.rows) {
		// A relation states its one record alone or in a list, as JSON-LD states it.
		const items = record?.link === undefined ? parsed : [parsed].flat();
		if (!Array.isArray(items)) throw new Error(`${rowsExpectedRefusal(path)}, and is given ${textOf(parsed)}`);
		const rows = items.map((row, at) => startValues(pathBelow(path, at), itemsOf(prop), row));
		return { ...merged(rows), rows: { ...merged(rows).rows, [path]: items.length } };
	}
	if (kind === INPUT_KIND.pairs) {
		const pairs = Object.entries(RecordSchema.parse(parsed));
		const values = Object.fromEntries(
			pairs.flatMap(([name, value], at) => [
				[pathBelow(pathBelow(path, at), PAIR.name), name],
				[pathBelow(pathBelow(path, at), PAIR.value), textOf(value)],
			]),
		);
		return { values, rows: { [path]: pairs.length } };
	}
	if (kind === INPUT_KIND.lines && Array.isArray(held)) return { values: { [path]: held.map(textOf).join("\n") }, rows: {} };
	if (kind === INPUT_KIND.lines && typeof held === "string") return { values: { [path]: JSON.parse(held).map(textOf).join("\n") }, rows: {} };
	return { values: { [path]: textOf(held) }, rows: {} };
}

/** The entries and row counts of a form without row `at` of the list at `path`: what the form holds of the row is dropped, and what it holds of each row
 *  after it moves up with that row. */
export function withoutRow({ values, rows }: TStartValues, path: string, at: number): TStartValues {
	const prefix = pathBelow(path, "");
	const moved = <T>(held: Readonly<Record<string, T>>): Record<string, T> =>
		Object.fromEntries(
			Object.entries(held).flatMap(([key, value]): [string, T][] => {
				if (!key.startsWith(prefix)) return [[key, value]];
				const [row, rest] = splitPath(key.slice(prefix.length));
				const index = Number(row);
				if (index === at) return [];
				const to = pathBelow(path, index > at ? index - 1 : index);
				return [[rest === "" ? to : pathBelow(to, rest), value]];
			}),
		);
	return { values: moved(values), rows: { ...moved(rows), [path]: Math.max((rows[path] ?? 0) - 1, 0) } };
}

/** Returns what the form of a call that states `params`, as a refusal's remedy does, opens with: the arguments it fixes and the values its inputs start with. */
// C-DECISION: a text the call states is fixed, as the type of the record it creates is, since the refused read settles it. A record it states starts
// the form's inputs, so the reader reads each value stated beside the fields the type declares, and completes them.
export function remedyInputs(params: Readonly<Record<string, unknown>> = {}): { args: Record<string, unknown>; values: Record<string, string> } {
	const stated = Object.entries(params);
	return {
		args: Object.fromEntries(stated.filter(([, value]) => typeof value === "string")),
		values: Object.fromEntries(stated.flatMap(([param, value]) => (typeof value === "string" ? [] : [[param, JSON.stringify(value)]]))),
	};
}
