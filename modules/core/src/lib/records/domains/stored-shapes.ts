/**
 * The shape of each type whose records a store holds: its JSON Schema, with the form of each field and edge. A repository's `stored-types.json` states them for a
 * reviewer, and a store kept in a file states their digests, so a disclosed file is compared with the types it is read as.
 */
import * as z from "zod";
import { canonicalJson, contentHash } from "../../domains/content-address.js";
import { isRecord } from "../../domains/json-text.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import { isPersisted, type THypermediaTopology } from "../../domains/domain-topology.js";
import { fieldFormsOf } from "../../domains/property-forms.js";

/** The digest of the shape of each type, by its label. */
export type TStoredShapes = Readonly<Record<string, string>>;

/** How a schema is stated as the JSON Schema of its input. */
const AS_INPUT = { io: "input", unrepresentable: "any" } as const;

/** The JSON Schema of each of `schemas`, by its name, as a host reads its input. */
export const wireJsonSchemas = (schemas: Readonly<Record<string, z.ZodType>>): Record<string, unknown> =>
	Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, z.toJSONSchema(schema, AS_INPUT)]));

/** The schema of each type of `definitions` whose records a store holds, by its label, in the order of their names, with the form of each field and
 *  edge (`fieldFormsOf`) beside it, so a reviewer sees which values link. Throws where two schemas
 *  declare one label, since a store holds its records by the label alone. */
export function storedTypeSchemas(definitions: readonly Pick<TDomainDefinition, "topology" | "schema">[]): Record<string, z.ZodType> {
	const stored = new Map<string, { topology: THypermediaTopology; schema: z.ZodType }>();
	for (const { topology, schema } of definitions) {
		if (!isPersisted(topology) || topology.heldBy !== undefined) continue;
		const held = stored.get(topology.persistedAs);
		if (held !== undefined && held.schema !== schema) throw new Error(`two schemas declare the type ${topology.persistedAs}. Declare the type once, and import its declaration`);
		stored.set(topology.persistedAs, { topology, schema });
	}
	return Object.fromEntries(
		[...stored].sort(([a], [b]) => a.localeCompare(b)).map(([label, { topology, schema }]) => [label, schema.meta({ forms: fieldFormsOf({ topology, schema }) })]),
	);
}

/** The keywords of a JSON Schema whose value is a schema or a list of them, and those whose value holds a schema by each name
 *  (https://json-schema.org/draft/2020-12/json-schema-core#name-keywords-for-applying-subsch). */
const SCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
	"items",
	"prefixItems",
	"contains",
	"additionalProperties",
	"propertyNames",
	"unevaluatedProperties",
	"unevaluatedItems",
	"allOf",
	"anyOf",
	"oneOf",
	"not",
	"if",
	"then",
	"else",
]);
const NAMED_SCHEMA_KEYWORDS: ReadonlySet<string> = new Set(["properties", "patternProperties", "dependentSchemas", "$defs"]);

/** Returns a JSON Schema without the descriptions of its schemas, and with the names of its required fields in order. */
function comparable(schema: unknown): unknown {
	if (Array.isArray(schema)) return schema.map(comparable);
	if (!isRecord(schema)) return schema;
	const kept = Object.entries(schema).flatMap(([keyword, value]): [string, unknown][] => {
		if (keyword === "description") return [];
		if (keyword === "required" && Array.isArray(value)) return [[keyword, [...value].sort()]];
		if (NAMED_SCHEMA_KEYWORDS.has(keyword) && isRecord(value)) return [[keyword, Object.fromEntries(Object.entries(value).map(([name, held]) => [name, comparable(held)]))]];
		return [[keyword, SCHEMA_KEYWORDS.has(keyword) ? comparable(value) : value]];
	});
	return Object.fromEntries(kept);
}

/** Returns the digest of the shape a type's JSON Schema states, as `wireJsonSchemas` or a repository's `stored-types.json` states it. */
export const shapeDigest = (schema: unknown): string => contentHash(canonicalJson(comparable(schema)));

/** Returns the digest of the shape of each type of `definitions` whose records a store holds. The words of a description and the order of the fields don't change it, since
 *  a held record is read as before. */
export const storedShapes = (definitions: readonly Pick<TDomainDefinition, "topology" | "schema">[]): TStoredShapes =>
	Object.fromEntries(Object.entries(wireJsonSchemas(storedTypeSchemas(definitions))).map(([label, schema]) => [label, shapeDigest(schema)]));
