/**
 * The bound a record's level takes from a record it reaches by an edge its type declares `boundsLevel`: a tag, a reaction or a note
 * on a record may not be read more widely than that record, so a private tag on a public record writes, and a public tag on a
 * private record doesn't (reactions-and-tags.md, security 1).
 */
import { readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import type { TRecordName } from "../domains/unit.js";
import type { TPart, TUnitEdge } from "./unit-parts.js";
import { EDGE_TARGET } from "./edge-declarations.js";

/** A part a write would read more widely than a record its bounding edge reaches, or whose target's level a store can't read. */
export type TLevelBreach = { part: TRecordName; level: AccessLevel; edge: TUnitEdge; target: AccessLevel | undefined };

/** Returns the first part of `parts` that a bounding edge's target doesn't bound: one written at a level read more widely than its
 *  target's, or whose reference's level `levelOf` can't read, which fails closed. A part whose own level isn't stated isn't bounded. */
export async function levelBoundBreach(parts: readonly TPart[], levelOf: (name: TRecordName) => Promise<AccessLevel | undefined>): Promise<TLevelBreach | undefined> {
	for (const part of parts) {
		const bounding = part.edges.filter((edge) => edge.boundsLevel === true);
		const level = bounding.length === 0 ? undefined : await levelOf(part);
		if (level === undefined) continue;
		for (const edge of bounding) {
			const target = await levelOf(edge);
			// A held edge's target the store doesn't hold is refused by the write's own check of its targets, which names it.
			const unread = target === undefined && edge.target === EDGE_TARGET.reference;
			if (unread || (target !== undefined && readMoreWidely(level, target))) return { part: { label: part.label, id: part.id }, level, edge, target };
		}
	}
	return undefined;
}

/** States why a write is refused for `breach`. */
export const levelBreachRefusal = ({ part, level, edge, target }: TLevelBreach): string =>
	target === undefined
		? `${part.label} "${part.id}" is written at ${level} and its ${edge.rel} reaches ${edge.label} "${edge.id}", whose level the store can't read, so it is refused`
		: `${part.label} "${part.id}" is written at ${level}, read more widely than ${edge.label} "${edge.id}", which its ${edge.rel} reaches at ${target}: write it at ${target} or narrower`;
