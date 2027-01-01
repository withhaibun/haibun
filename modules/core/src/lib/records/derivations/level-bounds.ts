/**
 * The bound a record's level takes from a record it reaches by an edge its type declares `boundsLevel`: a tag, a reaction or a note
 * on a record may not be read more widely than that record, so a confidential tag on an unrestricted record writes, and an unrestricted tag on a
 * confidential record doesn't (reactions-and-tags.md, security 1). A record that owns another bounds it the other way: what it owns is part of its
 * content, so it isn't read more widely than its owner.
 */
import { readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import type { TPart, TStatedPart, TUnitEdge } from "./unit-parts.js";
import { LinkRelations, placesInCollection } from "../../domains/link-relations.js";
import { mayWriteAt, type TWriteBound } from "../../domains/actions.js";
import { readsHeld, unreadLevelRefused } from "./write-levels.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";

/** A bounding edge a store holds of a record: its relation, the record it reaches, the level that record is held at, and whether the writer reads it. */
export type THeldBound = TRecordName & { readonly rel: string; readonly level: AccessLevel; readonly read: boolean };

/** What the bound of a write's levels reads of its store: `levelOf`, the level of a record the writer reads, or the level the write gives it,
 *  and undefined for any other record; `heldLevelOf`, the level the store holds a part's record at; `heldBounds`, the bounding edges it holds;
 *  and `copies`, whether the write copies records of another store of the instance. */
export type TBoundReads = {
	readonly levelOf: (name: TRecordName) => AccessLevel | undefined;
	readonly heldLevelOf: (name: TRecordName) => AccessLevel | undefined;
	readonly heldBounds: (name: TRecordName) => readonly THeldBound[];
	readonly copies: boolean;
	readonly bound: TWriteBound;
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

/** Returns the edges of `parts` that reach a record none of the parts writes, whose level a store reads for a check: each declared `boundsLevel` or `owns`, and each that places a record in
 *  a collection. */
export const boundingEdgesOf = (parts: readonly TStatedPart[]): TUnitEdge[] => {
	const written = new Set(parts.map(curieOf));
	return parts.flatMap(({ edges }) => edges.filter((edge) => (edge.boundsLevel === true || edge.owns === true || placesInCollection(edge.rel)) && !written.has(curieOf(edge))));
};

/** Returns the first part of `parts` that a bounding edge's target or an owner of `parts` doesn't bound: one written at a level read more widely than its
 *  target's, or whose reference's level the writer doesn't read, which fails closed. A part written at a level read more widely than the one its
 *  record is held at is compared with the targets of the bounding edges the store holds of it as well, apart from those the part replaces. An owner that `parts` doesn't state bounds what
 *  it owns as the write's changes find it (`RecordChanges`). */
// C-DECISION: a record is narrowed whatever reaches it, since a read leaves an edge to a record its caller doesn't read out, and the records that
// depend on it are narrowed with it (`restrictedPart`).
// C-DECISION: a copy isn't bounded again. The store its record comes from bounded it by records that the store that takes the copy may not hold, so a bound read here would refuse
// a record at the level its own store holds it at.
export function levelBoundBreach(parts: readonly TPart[], reads: Omit<TBoundReads, "bound">): TLevelBreach | undefined {
	const { levelOf, heldLevelOf, heldBounds, copies } = reads;
	if (copies) return undefined;
	const written = new Map(parts.map((part) => [curieOf(part), part.fields[LEVEL]]));
	const writtenLevel = (name: TRecordName) => written.get(curieOf(name));
	for (const part of parts) {
		const { label, id, edges } = part;
		const level = part.fields[LEVEL];
		for (const edge of edges.filter(({ boundsLevel }) => boundsLevel === true)) {
			const target = writtenLevel(edge) ?? levelOf(edge);
			// A held edge's target the store doesn't hold is refused by the write's own check of its targets, which names it.
			const unread = target === undefined && edge.target === EDGE_TARGET.reference;
			if (unread || (target !== undefined && readMoreWidely(level, target))) return { part: { label, id }, level, edge, target, read: true };
		}
		for (const { rel, ...owned } of edges.filter(({ owns }) => owns === true)) {
			const held = writtenLevel(owned) ?? levelOf(owned);
			if (held !== undefined && readMoreWidely(held, level))
				return { part: { label: owned.label, id: owned.id }, level: held, edge: { rel, label, id }, target: level, read: true, owner: true };
		}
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

/** The refusal of an edge that places a record in a collection its writer doesn't write. */
export const unwrittenCollectionRefusal = (part: TRecordName, edge: TRecordName & { readonly rel: string }): string =>
	`${part.label} "${part.id}" states ${edge.rel} ${edge.label} "${edge.id}", which isn't a collection this call writes. Write the collection first, or name one that this call reads and writes`;

/** Refuses the first of `parts` that breaches the bound of its level, and the first that a writer places in a collection without writing both the record and the collection. */
// X-DECISION: a collection that the store doesn't hold, one that the writer doesn't read and one that it reads and doesn't write are refused alike, so the refusal doesn't state which of them it is.
// A held record is placed by a writer that reads it, since a delegation over the collection then reads the record.
// X-DECISION: a step that read a value its call isn't returned doesn't place a record where that call reads it, since the record can state the value, as a variable set from a step's result does.
export function refuseBreach(parts: readonly TPart[], reads: TBoundReads): void {
	const breach = levelBoundBreach(parts, reads);
	if (breach !== undefined) throw levelBreachRefused(breach);
	if (reads.copies) return;
	const { records, withholds } = reads.bound;
	const written = new Map(parts.map((part) => [curieOf(part), part.fields[LEVEL]]));
	for (const part of parts)
		for (const edge of part.edges.filter(({ rel }) => placesInCollection(rel))) {
			const [held, level] = [reads.heldLevelOf(part), written.get(curieOf(edge)) ?? reads.levelOf(edge)];
			if (held !== undefined && !readsHeld(reads.bound, part.label, held)) throw unreadLevelRefused(part);
			if (level !== undefined && mayWriteAt(level, reads.bound) && !(withholds === true && records !== undefined)) continue;
			const ref = { persistedAs: edge.label, id: edge.id };
			throw new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref }, individualRemedy(ref), unwrittenCollectionRefusal(part, edge));
		}
}
