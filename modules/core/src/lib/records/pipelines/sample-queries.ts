/**
 * The records a clustered read samples of the types a caller states a query of: each query is a class expression, read through the
 * same compile and the same store reads as a graph query, within the caller's reach.
 */
import { readingAt } from "../../domains/capability-context.js";
import { readMoreWidely, type AccessQueryLevel } from "../../domains/access-levels.js";
import { AccessQuery } from "../../domains/resources.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { pageBound, type TOnlyRecords } from "../../steps/domains/quad-types.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { compiledRead } from "./record-query.js";
import type { TRecordReader } from "./record-reads.js";
import { selectedRecords } from "./selected-records.js";
import { readIdOf } from "../derivations/record-iri.js";

/** The field that states a read's level. */
const LEVEL_FIELD = "accessLevel";

/** Throws the refusal of a read stated at a level the caller doesn't reach. A read at every level (`AccessQuery.all`) states no level of
 *  its own: it reads every level the caller reaches, which the store's read bounds by the call's ceiling, as every other read does. */
function assertReached(accessLevel: AccessQueryLevel): void {
	if (accessLevel === AccessQuery.all) return;
	const reach = readingAt();
	if (reach !== undefined && readMoreWidely(reach, accessLevel))
		throw new CausedRefusal({ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: accessLevel, held: reach }, { do: REMEDY.edit, field: LEVEL_FIELD });
}

/** Returns the ids of the records of each type that `queries` states a class expression of, at most `perTypeLimit` of each selection,
 *  compiled through the world's declarations and its reasoner. Throws the refusal of a read at a level the caller doesn't reach, and those
 *  `selectedRecords` throws. */
export async function queriedRecords(
	world: TWorld,
	store: TRecordReader,
	{ perTypeLimit, accessLevel, queries }: { perTypeLimit: number; accessLevel: AccessQueryLevel; queries: Readonly<Record<string, string>> },
): Promise<TOnlyRecords> {
	assertReached(accessLevel);
	const compile = (label: string, expression: string) => compiledRead(world, { label, expression, accessLevel, bound: pageBound(perTypeLimit) });
	return await selectedRecords(compile, store, readIdOf, { perTypeLimit, queries });
}
