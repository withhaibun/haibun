/** The rule of a stored type whose shape changes: an update leads from the shape a repository's `stored-types.json` holds, so a store that holds records of it is brought to the one the type declares. */
import { existsSync, readFileSync } from "node:fs";
import { fromJsonText, RecordSchema } from "../domains/json-text.js";
import type { TDomainDefinition } from "../domains/resources.js";
import { earlierSchema } from "../records/derivations/value-renames.js";
import { isValueRename, type TStatedUpdate } from "../records/domains/record-updates.js";
import { shapeDigest, storedTypeSchemas, wireJsonSchemas, type TStoredShapes } from "../records/domains/stored-shapes.js";
import { EARLIER_LEVELS } from "../records/updates/access-level-names.js";

/** Returns the JSON Schema of each type the file at `path` holds, or none for a repository that doesn't hold one yet. */
export const readStoredTypes = (path: string): Record<string, unknown> => (existsSync(path) ? fromJsonText(RecordSchema).parse(readFileSync(path, "utf8")) : {});

/** Returns the digest of the shape that a store states of each type of `declarations` where its records have the earlier names of the access levels, by the type's label. */
export const shapesBeforeLevelNames = (declarations: readonly Pick<TDomainDefinition, "topology" | "schema">[]): TStoredShapes =>
	Object.fromEntries(Object.entries(wireJsonSchemas(storedTypeSchemas(declarations))).map(([label, schema]) => [label, shapeDigest(earlierSchema(schema, EARLIER_LEVELS))]));

/** Returns the label of each type that `held` states in another shape than `definitions` declares, where none of `updates` leads from the held shape. */
export function unupdatedTypes(held: Readonly<Record<string, unknown>>, definitions: readonly TDomainDefinition[], updates: readonly TStatedUpdate[]): string[] {
	const schemasOf = (declared: readonly Pick<TDomainDefinition, "topology" | "schema">[]) => Object.entries(wireJsonSchemas(storedTypeSchemas(declared)));
	const keyOf = (label: string, schema: unknown): string => `${label} ${shapeDigest(schema)}`;
	const declared = schemasOf(definitions);
	const shapes = updates.flatMap((update) => (isValueRename(update) ? [] : schemasOf([update.from])));
	const renamed = updates.filter(isValueRename).flatMap(({ earlier }) => [...declared, ...shapes].map(([label, schema]) => keyOf(label, earlierSchema(schema, earlier))));
	const leadsFrom = new Set([...shapes.map(([label, schema]) => keyOf(label, schema)), ...renamed]);
	return declared.flatMap(([label, schema]) => {
		const was = keyOf(label, held[label] ?? schema);
		return was === keyOf(label, schema) || leadsFrom.has(was) ? [] : [label];
	});
}
