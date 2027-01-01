/**
 * The names that the values of stored fields had before a rename, as a type's JSON Schema states them: the schema the type had, whose digest a store states, and the path of each field to rename.
 * A rename reads the fields of a type from its schema, so a type that gains such a field is renamed without a list of fields to keep.
 */
import { isRecord } from "../../domains/json-text.js";
import type { TValueRename } from "../domains/record-updates.js";

type TEarlierNames = TValueRename["earlier"];

/** Whether a schema lists a renamed value. The other values it lists keep their names. */
const listsRenamed = (schema: unknown, earlier: TEarlierNames): schema is { enum: unknown[] } =>
	isRecord(schema) && Array.isArray(schema.enum) && schema.enum.some((value) => typeof value === "string" && Object.hasOwn(earlier, value));

/** Returns a JSON Schema as it was while the values had their earlier names. */
export function earlierSchema(schema: unknown, earlier: TEarlierNames): unknown {
	if (Array.isArray(schema)) return schema.map((each) => earlierSchema(each, earlier));
	if (!isRecord(schema)) return schema;
	if (listsRenamed(schema, earlier)) return { ...schema, enum: schema.enum.map((value) => (typeof value === "string" ? (earlier[value] ?? value) : value)) };
	return Object.fromEntries(Object.entries(schema).map(([keyword, value]) => [keyword, earlierSchema(value, earlier)]));
}

/** The refusal of a rename of values that a list or a map holds, whose place in a record no path states. */
export const unpathedRenameRefusal = (path: readonly string[]): string =>
	`the field ${path.join(".")} holds renamed values in a list or a map, and a rename reaches the values of named fields alone. State the field's values in an update of the type (\`TRecordUpdate\`)`;

/** The keywords whose schemas describe the value itself, and those whose schemas describe what a list or a map holds. */
const [OF_THE_VALUE, OF_ITS_MEMBERS] = [
	["allOf", "anyOf", "oneOf"],
	["items", "prefixItems", "additionalProperties"],
] as const;

/** Returns the path of each field of a JSON Schema that lists a renamed value. */
export function renamedPaths(schema: unknown, earlier: TEarlierNames, path: readonly string[] = []): string[][] {
	if (!isRecord(schema)) return [];
	if (listsRenamed(schema, earlier)) return [[...path]];
	if (OF_ITS_MEMBERS.some((keyword) => [schema[keyword]].flat().some((member) => renamedPaths(member, earlier, path).length > 0))) throw new Error(unpathedRenameRefusal(path));
	const fields = isRecord(schema.properties) ? Object.entries(schema.properties) : [];
	const found = [
		...fields.flatMap(([field, held]) => renamedPaths(held, earlier, [...path, field])),
		...OF_THE_VALUE.flatMap((keyword) => [schema[keyword]].flat().flatMap((option) => renamedPaths(option, earlier, path))),
	];
	return [...new Map(found.map((each) => [JSON.stringify(each), each])).values()];
}
