/**
 * The records a clustered read samples of the types a caller states a query of: each query is a class expression, read through the
 * same compile and the same store reads as a graph query, within the caller's reach, and a query that selects more records than the
 * sample's bound is refused with the count it selected, since a sample that dropped the rest would draw a part of the selection as all of it.
 */
import { readingAt } from "../../domains/capability-context.js";
import { readMoreWidely, storeScopeFor, type AccessQueryLevel } from "../../domains/access-levels.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { pageBound, type TOnlyRecords } from "../../steps/domains/quad-types.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { compiledRead } from "./record-query.js";
import { readOneOver, type TRecordReader } from "./record-reads.js";
import { readIdOf } from "../derivations/record-iri.js";

/** The field of a clustered read that states each type's query, which a refusal of a query names. */
export const QUERIES_FIELD = "queries";
/** The field that states a read's level. */
const LEVEL_FIELD = "accessLevel";

/** Throws the refusal of a read stated at a level the caller doesn't reach. */
function assertReached(accessLevel: AccessQueryLevel): void {
	const reach = readingAt();
	const stated = storeScopeFor(accessLevel);
	if (reach !== undefined && readMoreWidely(reach, stated))
		throw new CausedRefusal({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated, held: reach }, { do: REMEDY.edit, field: LEVEL_FIELD });
}

/** Returns the ids of the records of each type that `queries` states a class expression of, within `perTypeLimit`. Throws the refusal of
 *  a read at a level the caller doesn't reach, of an expression that doesn't compile, and of a query that selects more than `perTypeLimit`. */
export async function queriedRecords(
	world: TWorld,
	store: TRecordReader,
	{ perTypeLimit, accessLevel, queries }: { perTypeLimit: number; accessLevel: AccessQueryLevel; queries: Readonly<Record<string, string>> },
): Promise<TOnlyRecords> {
	assertReached(accessLevel);
	const read = async ([label, expression]: readonly [string, string]): Promise<[string, string[]]> => {
		const field = `${QUERIES_FIELD}.${label}`;
		const compiled = await compiledRead(world, { label, expression, accessLevel, bound: pageBound(perTypeLimit) });
		if ("refused" in compiled) throw new CausedRefusal({ cause: REFUSAL_CAUSE.invalid, field, issue: compiled.refused }, { do: REMEDY.edit, field });
		if ("none" in compiled) return [label, []];
		const { bound: _bound, ...stated } = compiled.query;
		const found = await readOneOver(store, { ...stated, label }, perTypeLimit);
		if (found.length > perTypeLimit)
			throw new CausedRefusal(
				{ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(found.length), held: String(perTypeLimit) },
				{ do: REMEDY.edit, field },
			);
		return [label, found.map(readIdOf)];
	};
	return Object.fromEntries(await Promise.all(Object.entries(queries).map(read)));
}
