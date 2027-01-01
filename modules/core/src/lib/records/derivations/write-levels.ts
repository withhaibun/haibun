/**
 * Checks the level each part of a unit states, where a store receives them. Every part states the level its record is written at:
 * the caller states it on each node it writes, and a Body a record's content fields derive states its record's level. A store checks
 * the stated level against the levels the part's type declares and the writer's bound (`writtenAt`), and doesn't compute one. A
 * stated level that differs from the level the store holds the record at changes the record's level, which only a writer that reads the
 * record does.
 */
import { writtenAt, type TWriteBound } from "../../domains/actions.js";
import { Access, AccessQuery, readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import { isReadable, readableBy } from "../../domains/readable.js";
import type { TTypeLevels } from "../../domains/domain-topology.js";
import { LinkRelations } from "../../domains/resources.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { CausedRefusal, refusalError } from "../../transport/domains/rpc-wire.js";
import { curieOf, WRITE_VERB, type TReadVersion, type TRecordName, type TStoredRecord, type TWrittenRecord } from "../domains/unit.js";
import type { TPartDeclaration } from "./edge-declarations.js";
import { statesOnlyId, type TKeptLevelOf, type TPart, type TStatedPart, type TStatedUnit, type TUnitParts } from "./unit-parts.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;

/** The rule a store checks the level of its parts by: the levels each type declares, and the bound of the writer. A store that holds
 *  what a site served doesn't declare levels and doesn't bound a writer. */
export type TLevelRule = { readonly declared: (label: string) => TTypeLevels | undefined; readonly bound: TWriteBound; readonly copies: boolean };

/** The rule of a store that holds what a site served: each record states its level, and the store doesn't bound it. Each record is a copy of one its site holds, at the level the site holds it at. */
export const SERVED_LEVELS: TLevelRule = { declared: () => undefined, bound: { ceiling: undefined, held: undefined, readsRecords: true }, copies: true };

/** The issue of a write that states `disclosed` for a record that its store doesn't hold as a confidential or a disclosed one. */
export const OPENED_ISSUE = "opened-without-private";
/** The message of `notOpenedRefused`. */
export const notOpenedRefusal = (name: TRecordName): string =>
	`${curieOf(name)} is being written at ${Access.disclosed}, which states that a record was ${Access.confidential} and was made ${Access.unrestricted}, and it isn't a ${Access.confidential} record this call reads. Write it at ${Access.unrestricted}, or make the call with an action that reads the record`;
/** The refusal of a write at `disclosed` of a record that the store doesn't hold at `confidential` or at `disclosed`, or that its writer doesn't read. It reads the same for each, so it doesn't reveal whether
 *  the store holds a confidential record. */
export const notOpenedRefused = (name: TRecordName): CausedRefusal => refusalError(fieldRefusal(LEVEL, OPENED_ISSUE), notOpenedRefusal(name));

/** Whether the writer `bound` states reads the record of the type `label` its store holds at `level`. A store refuses a confined writer the
 *  records outside its audience apart, so the audience isn't compared here. */
export const readsHeld = ({ ceiling, reads, readsRecords }: TWriteBound, label: string, level: AccessLevel): boolean =>
	readsRecords && isReadable(readableBy<never>({ ceiling, ...(reads === undefined ? {} : { reads }) }, AccessQuery.all), { level, label });

/** The refusal `detail` of a write into a record its writer doesn't reach. It states the cause that a record the store doesn't hold states, so it doesn't reveal whether the store holds one. */
export const unheldWrite = (name: TRecordName, detail: string): CausedRefusal =>
	new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: name.label, id: name.id } }, typeCollectionRemedy(name.label), detail);

/** The message of `unreadLevelRefused`. */
export const unreadLevelRefusal = (name: TRecordName): string =>
	`${curieOf(name)} isn't a record this call reads, so a write doesn't compare with what is held of it, keep its access level, or change it. Make the call with an action that reads the record`;

/** The refusal of a write that keeps or changes the level of a record its writer doesn't read, or that is answered by what the record holds. It reads the same for a record the store
 *  doesn't hold, so it doesn't reveal whether the store holds one. */
export const unreadLevelRefused = (name: TRecordName): CausedRefusal => unheldWrite(name, unreadLevelRefusal(name));

/** The message of `unreadOwnerRefused`. */
export const unreadOwnerRefusal = (name: TRecordName): string =>
	`${curieOf(name)} isn't a record this call changes by itself. Make the call with an action that reads the record and each record it is part of`;

/** The refusal of a change of an owned record whose owner the caller doesn't read. It states the cause that a record the store doesn't hold states, and doesn't name the owner. */
export const unreadOwnerRefused = (name: TRecordName): CausedRefusal => unheldWrite(name, unreadOwnerRefusal(name));

/**
 * Returns `unit` with the level each part is written at: the one it states, or the one its store holds the record at where a merge keeps
 * it. `heldLevelOf` reads the held level in the transaction that writes the unit, so a write between the caller's read and the merge keeps
 * the level it gave the record. A record the store doesn't hold takes the level the merge states for one.
 *
 * Refuses the first part whose level isn't one its type declares, or that the writer doesn't hold the write action of. A part written at a
 * level other than the held one changes the record's level, so its writer reads the record and holds the write action of the held level as
 * well. A merge that keeps the held level and states none for an absent record writes a held record alone, so its writer reads it too.
 *
 * Refuses a part written at `disclosed` whose record the store doesn't hold at `confidential` or at `disclosed`: a record is stored `disclosed` only by the change of a held confidential record. A part
 * the store doesn't hold, as the Body of a changed text is, is written at `disclosed` in a unit that writes such a record at `disclosed`. A store that copies the records of another (`copies`) takes each at the
 * level that store holds it at.
 */
// C-DECISION: a writer that doesn't read a record may write into it at the level it is held at, as a caller limited to unrestricted records writes
// a confidential one, and never changes its level: a change of level is what could open the record to its writer.
// It writes into one only where the answer states nothing of what the record holds: a write whose answer needs a comparison with the record is refused before it, whether or not the values match
// (`answeredByHeld`, `RecordChanges`, `misattributionRefusal`), a step's contract covers every field the write states, and the answer leaves out the level and the version (`answeredRecord`). That a caller who states every naming field of a
// record learns that it is held is accepted, since the fields give its id.
export function leveledUnit(unit: TStatedUnit, { declared, bound, copies }: TLevelRule, heldLevelOf: (name: TRecordName) => AccessLevel | undefined): TUnitParts {
	const keptLevelOf = ({ of, unheld }: TKeptLevelOf): AccessLevel => {
		const held = heldLevelOf(of);
		if (unheld !== undefined) return held ?? unheld;
		if (held === undefined || !readsHeld(bound, of.label, held)) throw unreadLevelRefused(of);
		return held;
	};
	const statedOf = (part: TStatedPart): AccessLevel => {
		const stated = part.fields[LEVEL];
		return writtenAt(typeof stated === "string" ? stated : keptLevelOf(stated), declared(part.label), bound);
	};
	const wasPrivate = (name: TRecordName): boolean => {
		const held = heldLevelOf(name);
		return (held === Access.confidential || held === Access.disclosed) && readsHeld(bound, name.label, held);
	};
	const parts = unit.parts.map((part) => ({ ...part, fields: { ...part.fields, [LEVEL]: statedOf(part) } }));
	const opened = parts.filter((part) => part.fields[LEVEL] === Access.disclosed);
	// X-DECISION: a unit's parts are its record and the records that one owns, so a part the store doesn't hold yet, such as the Body of a changed text, is written at `disclosed` where the unit
	// also writes at `disclosed` a record that was confidential.
	const opensHeld = opened.some(wasPrivate);
	const notOpened = copies ? undefined : opened.find((part) => !wasPrivate(part) && (heldLevelOf(part) !== undefined || !opensHeld));
	if (notOpened !== undefined) throw notOpenedRefused(notOpened);
	for (const part of parts) {
		const held = heldLevelOf(part);
		if (held === undefined || held === part.fields[LEVEL]) continue;
		if (!readsHeld(bound, part.label, held)) throw unreadLevelRefused(part);
		writtenAt(held, undefined, bound);
	}
	return { ...unit, parts };
}

/** Whether the version a unit states is compared with the version of the record its store holds at `held`, and not with that of an absent
 *  record. An update reads the record it changes, so one its writer doesn't read is absent to it, and the refusal doesn't reveal it. */
export const comparesHeld = ({ verb, record }: TStatedUnit, { bound }: TLevelRule, held: AccessLevel | undefined): boolean =>
	held !== undefined && (verb !== WRITE_VERB.update || readsHeld(bound, record.label, held));

/** Whether `unit` writes only a record its store holds: an update, or a merge that keeps the held level and states none for a record the
 *  store doesn't hold. */
export const writesHeldRecord = ({ verb, record, parts }: TStatedUnit): boolean => {
	const level = parts.find(({ label, id }) => label === record.label && id === record.id)?.fields[LEVEL];
	return verb === WRITE_VERB.update || (typeof level === "object" && level.unheld === undefined);
};

/** The refusal of a unit whose parts don't hold the record it writes. */
export const unitWithoutRecordRefusal = (record: TRecordName): string => `the parts of the unit that writes ${curieOf(record)} don't include the record itself`;
/** Returns the record a unit wrote, with the level of its part among `parts` and the `version` its store holds it at once the unit is
 *  written. `held` states whether the store held the record before the unit. Throws where the parts don't hold the record. */
export function writtenRecordOf(record: TRecordName, parts: readonly TPart[], version: TReadVersion, held: boolean): TStoredRecord {
	const written = parts.find((part) => part.label === record.label && part.id === record.id);
	if (written === undefined) throw new Error(unitWithoutRecordRefusal(record));
	return { id: record.id, accessLevel: written.fields[LEVEL], version, created: !held && !statesOnlyId(written) };
}

/** Returns what the writer `bound` states is told of the record of the type `label` its unit wrote: never the level, and no version where it doesn't read the record. */
export const answeredRecord = (written: TStoredRecord, label: string, bound: TWriteBound): TWrittenRecord => ({
	id: written.id,
	version: readsHeld(bound, label, written.accessLevel) ? written.version : null,
});

/** What the answer of a write into a held record needs of the record, as `isAnswered` reads it: a comparison with its fields, or with its links. */
export type TNeedsHeld = { readonly fields: boolean; readonly links: boolean };

// C-DECISION: everyone may read the fields of an unrestricted record, so a write is compared with them whatever its writer holds, as a step that names a shared Principal does. A record that an unrestricted one
// links or owns can be confidential, and a read leaves out a link to a record that its caller doesn't read, so a link is never compared for a writer that doesn't read the record that states it.
/** Whether a writer that doesn't read a record its store holds at `level` is told what its write needs of it. */
export const isAnswered = (level: AccessLevel, { fields, links }: TNeedsHeld): boolean => !links && (!fields || !readMoreWidely(Access.unrestricted, level));

/** Returns what the answer of a write of `part` needs of the held record, by what the part states: a record that its record owns, other than the Bodies its content fields give (`isContent`), or
 *  its fields, where it names the record by them, or states a field where the type checks its fields together, or some of a set of properties that no two records share. */
export function answeredByHeld(part: TPart, declaration: TPartDeclaration | undefined, isContent: (owned: TRecordName) => boolean): TNeedsHeld {
	const { unique = [], checkedTogether } = declaration ?? {};
	const states = (field: string) => part.fields[field] !== undefined;
	const together = !statesOnlyId(part) && (checkedTogether === true || unique.some((set) => set.some(states) && !set.every(states)));
	return { fields: part.givenBy !== undefined || together, links: part.edges.some((edge) => edge.owns === true && !isContent(edge)) };
}

/** Whether a write of `part` states a link, or that there is none, other than to the Bodies its content fields give (`isContent`), which are parts of their own. */
export const statesLink = ({ edges, drops = [], removes = [] }: TPart, isContent: (owned: TRecordName) => boolean): boolean =>
	removes.length > 0 || [...edges, ...drops].some((edge) => !isContent(edge));
