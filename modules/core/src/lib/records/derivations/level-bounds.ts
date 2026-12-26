/**
 * The bound a record's level takes from a record it reaches by an edge its type declares `boundsLevel`: a tag, a reaction or a note
 * on a record may not be read more widely than that record, so a private tag on a public record writes, and a public tag on a
 * private record doesn't (reactions-and-tags.md, security 1). A record that owns another bounds it the other way: what it owns is part of its
 * content, so it isn't read more widely than its owner.
 */
import { readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import type { TRecordName } from "../domains/unit.js";
import type { TPart, TStatedPart, TUnitEdge } from "./unit-parts.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";

/** A bounding edge a store holds of a record: its relation, the record it reaches, the level that record is held at, and whether the writer reads it. */
export type THeldBound = TRecordName & { readonly rel: string; readonly level: AccessLevel; readonly read: boolean };

/** What the bound of a write's levels reads of its store: `levelOf`, the level of a record the writer reads, or the level the write gives it,
 *  and undefined for any other record; `heldLevelOf`, the level the store holds a part's record at; `heldBounds`, the bounding edges it holds;
 *  `heldOwners`, the owning edges it holds that reach a record, each by the record that holds the edge; and `copies`, whether the write copies
 *  records of another store of the instance. */
export type TBoundReads = {
	readonly levelOf: (name: TRecordName) => AccessLevel | undefined;
	readonly heldLevelOf: (name: TRecordName) => AccessLevel | undefined;
	readonly heldBounds: (name: TRecordName) => readonly THeldBound[];
	readonly heldOwners: (name: TRecordName) => readonly THeldBound[];
	readonly copies: boolean;
};

/** A part a write would read more widely than a record its bounding edge reaches, or than the record that owns it, or whose target's level the writer doesn't read. `edge` names the
 *  record at the other end of the edge, which owns the part where `owner` is set. `read` states whether the writer reads that record. */
export type TLevelBreach = { part: TRecordName; level: AccessLevel; edge: TRecordName & { readonly rel: string }; target: AccessLevel | undefined; read: boolean; owner?: true };

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;

/** Whether `part` is written at a level read more widely than `held`, the level its record is held at where its store holds it. */
export const opensHeld = (part: TPart, held: AccessLevel | undefined): boolean => held !== undefined && readMoreWidely(part.fields[LEVEL], held);

/** Whether `part` is written at a level that fewer readers read than `held`, the level its record is held at where its store holds it. */
export const restrictsHeld = (part: TPart, held: AccessLevel | undefined): boolean => held !== undefined && readMoreWidely(held, part.fields[LEVEL]);

/** Returns the part that restricts the record `name`, held at `held`, to `level`, or none where the readers of `level` read each record of `held`. */
// C-DECISION: a record that depends on another (`TEdgeDef.dependent`) is restricted with it, since it holds the other's words: a revision its
// earlier text, and a draft what people typed and deleted. A tag or a reaction holds its writer's own, so it stays at its level.
export const restrictedPart = ({ label, id }: TRecordName, held: AccessLevel, level: AccessLevel): TPart[] =>
	readMoreWidely(held, level) ? [{ label, id, fields: { [LEVEL]: level }, edges: [] }] : [];

/** Whether a store reads the owner it holds of `part`, one of the parts `written`, for the bound: where the write opens its record and doesn't state it with its owner. */
export const opensOwned = (part: TPart, held: AccessLevel | undefined, written: readonly TPart[]): boolean =>
	opensHeld(part, held) && !written.some(({ edges }) => edges.some(({ owns, label, id }) => owns === true && label === part.label && id === part.id));

/** Returns the edges of `parts` that bound a level and reach a record none of the parts writes, whose levels a store reads for the bound: each declared `boundsLevel` or `owns`. */
export const boundingEdgesOf = (parts: readonly TStatedPart[]): TUnitEdge[] =>
	parts.flatMap(({ edges }) => edges.filter((edge) => (edge.boundsLevel === true || edge.owns === true) && !parts.some(({ label, id }) => label === edge.label && id === edge.id)));

/** Returns the breach of a record that `part` owns, or of `part` by the record that owns it: one that the write leaves read more widely than its owner. */
// C-DECISION: a store that holds an owned record more widely than its owner, as a write of it alone could leave it before this bound, keeps it so until a write states its level beside its
// owner's or opens it. A write that restricts the owner restricts it too.
function ownerBreach(
	parts: readonly TPart[],
	part: TPart,
	writtenLevel: (name: TRecordName) => AccessLevel | undefined,
	{ levelOf, heldLevelOf, heldOwners }: TBoundReads,
): TLevelBreach | undefined {
	const level = part.fields[LEVEL];
	for (const { rel, label, id } of part.edges.filter(({ owns }) => owns === true)) {
		const owned = writtenLevel({ label, id }) ?? levelOf({ label, id });
		if (owned !== undefined && readMoreWidely(owned, level))
			return { part: { label, id }, level: owned, edge: { rel, label: part.label, id: part.id }, target: level, read: true, owner: true };
	}
	if (!opensOwned(part, heldLevelOf(part), parts)) return undefined;
	const breached = heldOwners(part).find((owner) => readMoreWidely(level, writtenLevel(owner) ?? owner.level));
	return breached && { part: { label: part.label, id: part.id }, level, edge: breached, target: writtenLevel(breached) ?? breached.level, read: breached.read, owner: true };
}

/** Returns the first part of `parts` that a bounding edge's target or its owner doesn't bound: one written at a level read more widely than its
 *  target's, or whose reference's level the writer doesn't read, which fails closed. A part written at a level read more widely than the one its
 *  record is held at is compared with the targets of the bounding edges the store holds of it as well, apart from those the part replaces. */
// C-DECISION: a record is narrowed whatever reaches it, since a read leaves an edge to a record its caller doesn't read out, and the records that
// depend on it are narrowed with it (`restrictedPart`).
// C-DECISION: a copy isn't bounded again. The store its record comes from bounded it by records that the store that takes the copy may not hold, so a bound read here would refuse
// a record at the level its own store holds it at.
export function levelBoundBreach(parts: readonly TPart[], reads: TBoundReads): TLevelBreach | undefined {
	const { levelOf, heldLevelOf, heldBounds, copies } = reads;
	if (copies) return undefined;
	const writtenLevel = (name: TRecordName) => parts.find(({ label, id }) => label === name.label && id === name.id)?.fields[LEVEL];
	for (const part of parts) {
		const { label, id, edges } = part;
		const level = part.fields[LEVEL];
		for (const edge of edges.filter(({ boundsLevel }) => boundsLevel === true)) {
			const target = writtenLevel(edge) ?? levelOf(edge);
			// A held edge's target the store doesn't hold is refused by the write's own check of its targets, which names it.
			const unread = target === undefined && edge.target === EDGE_TARGET.reference;
			if (unread || (target !== undefined && readMoreWidely(level, target))) return { part: { label, id }, level, edge, target, read: true };
		}
		const ofOwner = ownerBreach(parts, part, writtenLevel, reads);
		if (ofOwner !== undefined) return ofOwner;
		if (!opensHeld(part, heldLevelOf(part))) continue;
		const replaced = new Set([...(part.removes ?? []), ...edges.filter(({ replaces }) => replaces).map(({ rel }) => rel)]);
		const bounds = heldBounds(part)
			.filter(({ rel }) => !replaced.has(rel))
			.map((edge) => ({ edge, target: writtenLevel(edge) ?? edge.level }));
		const breached = bounds.find(({ target }) => readMoreWidely(level, target));
		if (breached !== undefined) return { part: { label, id }, level, ...breached, read: breached.edge.read };
	}
	return undefined;
}

/** The phrase a refusal of a part written at a level its bounding edge's target doesn't bound states, naming the wider level. */
export const WIDER_THAN_EDGE_TARGET = "read more widely than";

/** How a refusal states a record a held edge reaches that the caller doesn't read. */
export const AN_UNREAD_RECORD = "a record this call doesn't read";

/** Returns the refusal of a write for `breach`: the part's level exceeds the level of the record its edge reaches, or the writer doesn't
 *  read that record's level. Its message states the part, the edge and the level to write at, and doesn't name a record a held edge reaches that
 *  the writer doesn't read. */
export const levelBreachRefused = ({ part, level, edge, target, read, owner }: TLevelBreach): CausedRefusal => {
	if (target === undefined)
		return new CausedRefusal(
			{ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: edge.label, id: edge.id } },
			individualRemedy({ persistedAs: edge.label, id: edge.id }),
			`${part.label} "${part.id}" is written at ${level} and its ${edge.rel} reaches ${edge.label} "${edge.id}", whose level the store can't read, so it is refused`,
		);
	const reached = !read ? AN_UNREAD_RECORD : `${edge.label} "${edge.id}", which ${owner === true ? `owns it by ${edge.rel}` : `its ${edge.rel} reaches`} at ${target}`;
	// U-DECISION: the remedy corrects the part's level, since a part written at its target's level or narrower is written.
	return new CausedRefusal(
		{ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: level, held: target },
		{ do: REMEDY.edit, field: LEVEL },
		`${part.label} "${part.id}" is written at ${level}, ${WIDER_THAN_EDGE_TARGET} ${reached}: write it at ${target} or narrower`,
	);
};
