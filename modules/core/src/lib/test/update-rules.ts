/** The rule of a stored type whose shape changes: an update leads from the shape a repository's `stored-types.json` holds, so a store that holds records of it is brought to the one the type declares. */
import { existsSync, readFileSync } from "node:fs";
import { fromJsonText, RecordSchema } from "../domains/json-text.js";
import type { TDomainDefinition } from "../domains/resources.js";
import type { TRecordUpdate } from "../records/domains/record-updates.js";
import { shapeDigest, storedTypeSchemas, wireJsonSchemas } from "../records/domains/stored-shapes.js";

/** Returns the JSON Schema of each type the file at `path` holds, or none for a repository that doesn't hold one yet. */
export const readStoredTypes = (path: string): Record<string, unknown> => (existsSync(path) ? fromJsonText(RecordSchema).parse(readFileSync(path, "utf8")) : {});

/** Returns the label of each type that `held` states in another shape than `definitions` declares, where none of `updates` leads from the held shape. */
export function unupdatedTypes(held: Readonly<Record<string, unknown>>, definitions: readonly TDomainDefinition[], updates: readonly TRecordUpdate[]): string[] {
	const digestsOf = (declared: readonly Pick<TDomainDefinition, "topology" | "schema">[]) =>
		Object.entries(wireJsonSchemas(storedTypeSchemas(declared))).map(([label, schema]) => [label, shapeDigest(schema)] as const);
	const leadsFrom = new Set(updates.flatMap(({ from }) => digestsOf([from])).map(([label, digest]) => `${label} ${digest}`));
	return digestsOf(definitions).flatMap(([label, digest]) => {
		const was = held[label] === undefined ? digest : shapeDigest(held[label]);
		return was === digest || leadsFrom.has(`${label} ${was}`) ? [] : [label];
	});
}
