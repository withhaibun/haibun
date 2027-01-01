/**
 * The records a write unit of a call confined to an audience writes into, as a store checks them. A unit writes into each record it
 * holds, into each record an owning edge of it reaches, since an owning edge places its target in its owner's audience, and into each collection it places a record in. A store refuses
 * the unit where any of those records is a confidential record outside the audience, or a record of another audience at any level. A unit
 * refuses an audience edge to another audience outright, so a confined call posts records in its own audience only. Every store also
 * refuses a write that opens a confidential record of an audience, since every reader at the disclosed level reads it.
 */
import { Access, AccessLevelSchema, isSubPropertyOf, LinkRelations, placesInCollection, type AccessLevel } from "../../domains/resources.js";
import type { TRecordName } from "../domains/unit.js";
import type { TPart, TStatedPart } from "./unit-parts.js";

/** The clause of a refusal that says what a confined call can write: only into its audience. */
export const writeOnlyToAudience = (audience: string): string => `this call can write only to the audience ${audience}`;
/** The refusal of a part addressed to an audience other than the one its call is confined to. */
export const audienceWriteRefusal = (label: string, id: string, addressedTo: string, audience: string): string =>
	`the ${label} "${id}" is addressed to the audience ${addressedTo}, but ${writeOnlyToAudience(audience)}. Set the record's audience to ${audience}.`;
/** Returns the records of `parts` and the records their owning edges reach, which a store checks against `audience`. `owns` states
 *  whether an edge of a record of `label` owns its target. Throws where a part names an audience other than `audience`. */
export function audienceWrites(parts: readonly TStatedPart[], audience: string, owns: (label: string, rel: string) => boolean): TRecordName[] {
	for (const part of parts)
		for (const edge of part.edges)
			if (isSubPropertyOf(edge.rel, LinkRelations.AUDIENCE.rel) && edge.id !== audience) throw new Error(audienceWriteRefusal(part.label, part.id, edge.id, audience));
	return writtenInto(parts, owns);
}

/** Returns the records that a write of `parts` writes into: each of `parts`, each record an owning edge reaches, and each collection an edge places a record in. An owning edge places
 *  its target with its owner, in the owner's audience and among the records that a bound which names the owner reads. A record placed in a collection is read by a bound that names
 *  the collection, so its writer writes into both. */
export function writtenInto(parts: readonly TStatedPart[], owns: (label: string, rel: string) => boolean): TRecordName[] {
	const targets = parts.flatMap((part) => part.edges.flatMap((edge) => (owns(part.label, edge.rel) || placesInCollection(edge.rel) ? [{ label: edge.label, id: edge.id }] : [])));
	return [...parts.map(({ label, id }) => ({ label, id })), ...targets];
}

/** Returns each of `parts` that opens a confidential record its store holds, with the level it states: a part held at confidential whose
 *  stated level is disclosed or unrestricted. `heldLevel` reads the level of the record the store holds, or undefined where it doesn't hold it. */
export function openedParts<T extends { part: TPart }>(parts: readonly T[], heldLevel: (held: T) => unknown): { held: T; level: AccessLevel }[] {
	return parts.flatMap((held) => {
		const stated = held.part.fields[LinkRelations.ACCESS_LEVEL.rel];
		if (heldLevel(held) !== Access.confidential) return [];
		const level = AccessLevelSchema.parse(stated);
		return level === Access.confidential ? [] : [{ held, level }];
	});
}
