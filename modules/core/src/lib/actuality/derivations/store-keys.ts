/**
 * The store keys a read or a write states in a feature's trace (L5) and in a standing query's subscription. Every store that reports its
 * reads to a `TStoreObserver` derives its keys here, so a read of one type reads the same key in each store, and a write generates the
 * keys each read of it reads.
 */
import { dirname, relative, resolve } from "node:path";
import { STORE_WIDE } from "../domains/feature-trace.js";
import type { TGraphQuery } from "../../steps/domains/quad-types.js";
import { curieOf } from "../../records/domains/unit.js";

/** The key of a read of the named graph `namedGraph`, or of the whole store where the read doesn't name one. */
export const graphKeyOf = (namedGraph: string | undefined): string => (namedGraph === undefined ? STORE_WIDE : namedGraph);

// X-DECISION: a query that names its records by id reads its label too, since a label may be a type whose records are written under a
// subtype's label; the CURIEs state which records it read, as a waypoint's test case states them through `prov:used`.
/** The keys of a record query: its label, with the CURIE of each record it names by id; else each type a term reads, or the whole store
 *  where it names neither. */
export const readKeysOf = (query: Pick<TGraphQuery, "label" | "types" | "named">): readonly string[] => {
	const { label, named, types } = query;
	if (label !== undefined) return [label, ...(named === undefined ? [] : named.map((id) => curieOf({ label, id })))];
	return types === undefined ? [STORE_WIDE] : types;
};

/** The keys a write of the record `id` of `label` generates, or of each record of `label` where `id` is undefined: the record's CURIE,
 *  which a read of the record reads, its type, which a read of the type reads, and the store, which a read that doesn't name a type reads. */
export const writeKeysOf = (label: string, id: string | undefined): readonly string[] => [...(id === undefined ? [] : [curieOf({ label, id })]), label, STORE_WIDE];

/** The start of the key of a file of the host, which its path from the directory the process runs in follows. */
const FILE_KEY = "file ";

/** Whether `key` names a file or a directory of the host. */
export const isFileKey = (key: string): boolean => key.startsWith(FILE_KEY);

/** The keys a write of the file at `path` generates: the file's own, first, which a read of the file reads, and that of each directory it is below, which a read of the directory's files reads. */
export function fileKeysOf(path: string): readonly [string, ...string[]] {
	const above = (at: string): string[] => (dirname(at) === at ? [] : [dirname(at), ...above(dirname(at))]);
	const keyOf = (at: string): string => `${FILE_KEY}${relative(resolve(), at) || "."}`;
	return [keyOf(resolve(path)), ...above(resolve(path)).map(keyOf)];
}
