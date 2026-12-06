/**
 * The store keys a read or a write states in a feature's trace (L5) and in a standing query's subscription. Every store that reports its
 * reads to a `TStoreObserver` derives its keys here, so a read of one type reads the same key in each store, and a write generates the
 * keys each read of it reads.
 */
import { STORE_WIDE } from "../domains/feature-trace.js";
import type { TGraphQuery } from "../../steps/domains/quad-types.js";
import { curieOf } from "../../records/domains/unit.js";

/** The key of a read of the named graph `namedGraph`, or of the whole store where the read doesn't name one. */
export const graphKeyOf = (namedGraph: string | undefined): string => (namedGraph === undefined ? STORE_WIDE : namedGraph);

/** The keys of a record query: its label, or each type a term reads, or the whole store where it names neither. */
export const readKeysOf = (query: Pick<TGraphQuery, "label" | "types">): readonly string[] =>
	query.label !== undefined ? [query.label] : query.types !== undefined ? query.types : [STORE_WIDE];

/** The keys a write of the record `id` of `label` generates, or of each record of `label` where `id` is undefined: the record's CURIE,
 *  which a read of the record reads, its type, which a read of the type reads, and the store, which a read that doesn't name a type reads. */
export const writeKeysOf = (label: string, id: string | undefined): readonly string[] => [...(id === undefined ? [] : [curieOf({ label, id })]), label, STORE_WIDE];
