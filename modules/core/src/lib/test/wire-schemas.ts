/**
 * The JSON Schema of each schema a host sends or reads across a process boundary, as `zod` states its input. A test of a repository
 * names its wire schemas and holds their JSON Schemas in a reviewed file, so a change to a field, and a `.default()` added to one,
 * changes that file; the RPC protocol's version check reads the same JSON Schemas.
 */
import * as z from "zod";
import { fieldFormsOf } from "../domains/property-forms.js";
import { isPersisted, type TDomainDefinition, type THypermediaTopology } from "../domains/resources.js";

/** The JSON Schema of each of `schemas`, by its name, as a host reads its input. */
export const wireJsonSchemas = (schemas: Readonly<Record<string, z.ZodType>>): Record<string, unknown> =>
	Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })]));

/** The text of the reviewed file that holds the JSON Schema of each of `schemas`. */
export const wireSchemasText = (schemas: Readonly<Record<string, z.ZodType>>): string => `${JSON.stringify(wireJsonSchemas(schemas), null, "\t")}\n`;

/** The schema of each type of `definitions` whose records a store holds, by its label, in the order of their names, with the form of each field and
 *  edge (`fieldFormsOf`) beside it, so a reviewer sees which values link. Throws where two schemas
 *  declare one label, since a store holds its records by the label alone. */
export function storedTypeSchemas(definitions: readonly TDomainDefinition[]): Record<string, z.ZodType> {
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
