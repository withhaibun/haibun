/**
 * The shape of each type whose records a store holds: its JSON Schema, with the form of each field and edge. A repository's `stored-types.json` states them for a
 * reviewer, and a store kept in a file states their digests, so an opened file is compared with the types it is read as.
 */
import * as z from "zod";
import { canonicalJson, contentHash } from "../../domains/content-address.js";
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

/** The JSON Schema of `schema` without its descriptions, and with the names of its required fields in order. */
const comparable = (schema: z.ZodType): unknown =>
	z.toJSONSchema(schema, {
		...AS_INPUT,
		override: ({ jsonSchema }) => {
			delete jsonSchema.description;
			jsonSchema.required?.sort();
		},
	});

/** Returns the digest of the shape of each type of `definitions` whose records a store holds. The words of a description and the order of the fields don't change it, since
 *  a held record is read as before. */
export const storedShapes = (definitions: readonly Pick<TDomainDefinition, "topology" | "schema">[]): TStoredShapes =>
	Object.fromEntries(Object.entries(storedTypeSchemas(definitions)).map(([label, schema]) => [label, contentHash(canonicalJson(comparable(schema)))]));
