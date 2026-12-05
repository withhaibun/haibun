/**
 * The store keys a read states in a feature's trace (L5). Every store that reports its reads to a `TStoreObserver` derives its keys here,
 * so a read of one type reads the same key in each store.
 */
import { STORE_WIDE } from "../domains/feature-trace.js";
import type { TGraphQuery } from "../../steps/domains/quad-types.js";

/** The key of a read of the named graph `namedGraph`, or of the whole store where the read doesn't name one. */
export const graphKeyOf = (namedGraph: string | undefined): string => (namedGraph === undefined ? STORE_WIDE : namedGraph);

/** The keys of a record query: its label, or each type a term reads, or the whole store where it names neither. */
export const readKeysOf = (query: Pick<TGraphQuery, "label" | "types">): readonly string[] =>
	query.label !== undefined ? [query.label] : query.types !== undefined ? query.types : [STORE_WIDE];
