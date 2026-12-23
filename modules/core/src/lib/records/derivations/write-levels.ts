/**
 * Checks the level each part of a unit states, where a store receives them. Every part states the level its record is written at:
 * the caller states it on each node it writes, and a Body a record's content fields derive states its record's level. A store checks
 * the stated level against the levels the part's type declares and the writer's bound (`writtenAt`), and doesn't compute one. A
 * stated level that differs from the level the store holds the record at changes the record's level, and is checked as any write is.
 */
import { writtenAt, type TAccessBound } from "../../domains/actions.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import type { TTypeLevels } from "../../domains/domain-topology.js";
import { LinkRelations } from "../../domains/resources.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { curieOf, WRITE_VERB, type TReadVersion, type TRecordName, type TWrittenRecord } from "../domains/unit.js";
import type { TKeptLevelOf, TPart, TStatedUnit, TUnitParts } from "./unit-parts.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;

/** The rule a store checks the level of its parts by: the levels each type declares, and the bound of the writer. A store that holds
 *  what a site served doesn't declare levels and doesn't bound a writer. */
export type TLevelRule = { readonly declared: (label: string) => TTypeLevels | undefined; readonly bound: TAccessBound };

/** The rule of a store that holds what a site served: each record states its level, and the store doesn't bound it. */
export const SERVED_LEVELS: TLevelRule = { declared: () => undefined, bound: { ceiling: undefined, held: undefined } };

/** Refuses the first part whose stated level isn't one its type declares, or that the writer doesn't hold the write action of. A part
 *  that states a level other than the one `heldLevelOf` returns for its record changes the record's level, and is refused where the
 *  writer doesn't hold the write action of the held level as well: a writer changes the level of a record it may write. */
export function assertWrittenAt(parts: readonly TPart[], rule: TLevelRule, heldLevelOf: (part: TPart) => AccessLevel | undefined): void {
	for (const part of parts) {
		const stated = writtenAt(part.fields[LEVEL], rule.declared(part.label), rule.bound);
		const held = heldLevelOf(part);
		if (held !== undefined && held !== stated) writtenAt(held, undefined, rule.bound);
	}
}

/** The refusal of a write that keeps the level of a record the store doesn't hold. */
export const heldLevelMissingRefusal = (name: TRecordName): string => `${curieOf(name)} isn't in the store, so the access level to write it at can't be read from it`;

/** Returns `unit` with each level a merge keeps read as `heldLevelOf` returns it, which its store reads in the transaction that writes the
 *  unit, so a write between the caller's read and the merge keeps the level it gave the record. A record the store doesn't hold takes the level
 *  the merge states for one, and is refused where the merge states none. */
export function leveledUnit(unit: TStatedUnit, heldLevelOf: (name: TRecordName) => AccessLevel | undefined): TUnitParts {
	const levelOf = (level: AccessLevel | TKeptLevelOf): AccessLevel => {
		if (typeof level === "string") return level;
		const { of, unheld } = level;
		const kept = heldLevelOf(of) ?? unheld;
		if (kept === undefined)
			throw new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: of.label, id: of.id } }, typeCollectionRemedy(of.label), heldLevelMissingRefusal(of));
		return kept;
	};
	return { ...unit, parts: unit.parts.map((part) => ({ ...part, fields: { ...part.fields, [LEVEL]: levelOf(part.fields[LEVEL]) } })) };
}

/** Whether `unit` writes only a record its store holds: an update, or a merge that keeps the held level and states none for a record the
 *  store doesn't hold. */
export const writesHeldRecord = ({ verb, record, parts }: TStatedUnit): boolean => {
	const level = parts.find(({ label, id }) => label === record.label && id === record.id)?.fields[LEVEL];
	return verb === WRITE_VERB.update || (typeof level === "object" && level.unheld === undefined);
};

/** The refusal of a unit whose parts don't hold the record it writes. */
export const unitWithoutRecordRefusal = (record: TRecordName): string => `the parts of the unit that writes ${curieOf(record)} don't include the record itself`;
/** Returns the record a unit wrote, with the level of its part among `parts` and the `version` its store holds it at once the unit is
 *  written. Throws where the parts don't hold the record. */
export function writtenRecordOf(record: TRecordName, parts: readonly TPart[], version: TReadVersion): TWrittenRecord {
	const written = parts.find((part) => part.label === record.label && part.id === record.id);
	if (written === undefined) throw new Error(unitWithoutRecordRefusal(record));
	return { id: record.id, accessLevel: written.fields[LEVEL], version };
}
