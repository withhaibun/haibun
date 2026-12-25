import { AccessQuery } from "../../domains/resources.js";
import { pageBound, type TOnlyRecords } from "../../steps/domains/quad-types.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { RecordQueries } from "./record-query.js";
import type { TRecordReader } from "./record-reads.js";
import { selectedRecords } from "./selected-records.js";
import { readIdOf } from "../derivations/record-iri.js";

/** Returns the ids of the records of each type that `queries` states a class expression of, compiled through the world's declarations and its reasoner. The read states every level, which the store bounds by the ceiling of the call in progress. Throws the refusals `selectedRecords` throws. */
export async function queriedRecords(world: TWorld, store: TRecordReader, queries: Readonly<Record<string, string>>): Promise<TOnlyRecords> {
	const compile = (label: string, expression: string) => new RecordQueries(world).compiled({ label, expression, accessLevel: AccessQuery.all, bound: pageBound(MAX_PAGE_ROWS) });
	return await selectedRecords(compile, store, readIdOf, queries);
}
