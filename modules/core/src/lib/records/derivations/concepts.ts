/**
 * The concepts that fall under a concept (`skos:broaderTransitive` with `skos:exactMatch`): the concept, each concept whose chain of
 * broader concepts reaches it, and each concept that matches one of those exactly. A read for a concept reads what these tag.
 */
import { LinkRelations } from "../../domains/link-relations.js";
import { referencedIds } from "../domains/unit.js";
import { readIdOf } from "./record-iri.js";

/** A concept as the expansion reads it: its id, its record IRI, the ids of its broader concepts and the IRI it matches exactly. */
export type TConceptLinks = { readonly id: string; readonly iri: string; readonly broader: readonly string[]; readonly exactMatch?: string };

/** Returns the links of a concept a store read. */
export function conceptLinksOf(record: Readonly<Record<string, unknown>>): TConceptLinks {
	const exactMatch = record[LinkRelations.EXACT_MATCH.rel];
	const links = { id: readIdOf(record), iri: String(record["@id"]), broader: referencedIds(record[LinkRelations.BROADER.rel]) };
	return typeof exactMatch === "string" ? { ...links, exactMatch } : links;
}

/** Returns the ids `map` holds at `key`, and an empty list where it doesn't hold the key. */
const idsAt = (map: ReadonlyMap<string, readonly string[]>, key: string): readonly string[] => {
	const held = map.get(key);
	return held === undefined ? [] : held;
};

/** Appends `value` to the ids `map` holds at `key`. */
const appended = (map: Map<string, readonly string[]>, key: string, value: string): void => {
	map.set(key, [...idsAt(map, key), value]);
};

/** Returns the ids of the concepts that fall under the concept `named`, which come first. Two concepts match exactly where they state the
 *  same exactMatch IRI, or one's exactMatch is the other's record IRI. A concept that matches one that falls under `named`, and a concept
 *  narrower than either, falls under it too. A concept the list doesn't hold falls under itself alone, and a cycle of broader concepts
 *  holds each of its concepts once. */
export function conceptsUnder(concepts: readonly TConceptLinks[], named: string): string[] {
	const narrower = new Map<string, readonly string[]>();
	const matching = new Map<string, readonly string[]>();
	const matchIris = new Map<string, readonly string[]>();
	for (const { id, iri, broader, exactMatch } of concepts) {
		for (const one of broader) appended(narrower, one, id);
		const iris = exactMatch === undefined ? [iri] : [iri, exactMatch];
		matchIris.set(id, iris);
		for (const one of iris) appended(matching, one, id);
	}
	const under = new Set([named]);
	const reached = [named];
	// The iteration reads each concept the loop appends, so it ends once every concept under `named` is read.
	for (const id of reached) {
		const matches = idsAt(matchIris, id).flatMap((iri) => idsAt(matching, iri));
		for (const next of [...idsAt(narrower, id), ...matches]) {
			if (under.has(next)) continue;
			under.add(next);
			reached.push(next);
		}
	}
	return [...under];
}
