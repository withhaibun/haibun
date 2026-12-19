/**
 * The bound a record's level takes from a record it reaches by an edge its type declares `boundsLevel`: a tag, a reaction or a note
 * on a record may not be read more widely than that record, so a private tag on a public record writes, and a public tag on a
 * private record doesn't (reactions-and-tags.md, security 1).
 */
import { readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import type { TRecordName } from "../domains/unit.js";
import type { TPart, TUnitEdge } from "./unit-parts.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";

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

/** The field a refusal of a level breach names: the level the part is written at. */
const WRITTEN_LEVEL = "accessLevel";
/** The phrase a refusal of a part written at a level its bounding edge's target doesn't bound states, naming the wider level. */
export const WIDER_THAN_EDGE_TARGET = "read more widely than";

/** Returns the refusal of a write for `breach`: the part's level exceeds the level of the record its edge reaches, or the store doesn't
 *  read that record's level. Its message states the part, the edge and the level to write at. */
export const levelBreachRefused = ({ part, level, edge, target }: TLevelBreach): CausedRefusal =>
	target === undefined
		? new CausedRefusal(
				{ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: edge.label, id: edge.id } },
				individualRemedy({ persistedAs: edge.label, id: edge.id }),
				`${part.label} "${part.id}" is written at ${level} and its ${edge.rel} reaches ${edge.label} "${edge.id}", whose level the store can't read, so it is refused`,
			)
		: // U-DECISION: the remedy corrects the part's level, since a part written at its target's level or narrower is written.
			new CausedRefusal(
				{ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: level, held: target },
				{ do: REMEDY.edit, field: WRITTEN_LEVEL },
				`${part.label} "${part.id}" is written at ${level}, ${WIDER_THAN_EDGE_TARGET} ${edge.label} "${edge.id}", which its ${edge.rel} reaches at ${target}: write it at ${target} or narrower`,
			);
