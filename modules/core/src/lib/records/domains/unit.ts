/**
 * Declares what a caller writes and removes. A caller states a record as one JSON-LD node: `@type` names the record's type, a
 * key names a field of the type or an edge its topology declares, and an edge the type declares `owns` holds the node of each
 * record it owns, embedded, so a node states a record with what it owns, transitively. A store derives the unit's parts from the
 * type declarations, and writes the unit through one of three verbs, whole or not at all: `create` refuses a record the store
 * holds, `update` refuses a record that changed since the version its caller read, and `merge` applies the node's fields without
 * depending on a read. `remove` removes a record with what it owns.
 */
import * as z from "zod";
import { RefusalError, type TCausedRefusal } from "../../domains/refusal-terms.js";
import { AccessLevelSchema, type AccessLevel } from "../../domains/access-levels.js";
import { isRecord } from "../../domains/json-text.js";
import { IndividualAddressSchema } from "../../domains/references.js";

/** The JSON-LD keywords a node states: the type of its record, and the id of a record a reference names. */
export const NODE_KEY = { type: "@type", id: "@id" } as const;

/** The fields of a record as a write states them: its fields, a null removing a field, and the level its record is written at. */
export type TLeveledFields = Readonly<Record<string, unknown>> & { readonly accessLevel: AccessLevel };

/** A record as a caller states it: one JSON-LD node, which states the level its record is written at. A field holds its value, and a
 *  null removes the field; a field that holds the id of a record an edge field of the type's schema reaches is written as that edge as
 *  well. An edge holds a reference to each record it reaches, whose `@id` is the record's typed CURIE (`referenceTo`), and an edge the
 *  type declares `owns` holds the node of each record it owns, which states its own level. A caller that read a record states the
 *  level it read, and a level that differs from the held one changes the record's level. */
export type TNode = TLeveledFields & { readonly [NODE_KEY.type]: string };

/** The level of a merge that changes a record and not its level: the level the store holds the record at as it writes, whatever the level was
 *  when the caller read it. `unheld` is the level of a record the store doesn't hold; without it, the store refuses such a merge. */
export const KeptLevelSchema = z.strictObject({ kept: z.literal(true), unheld: AccessLevelSchema.optional() });
export type TKeptLevel = Readonly<z.infer<typeof KeptLevelSchema>>;

/** Returns the level that keeps a held record's own, or is `unheld` where the store doesn't hold the record. */
export const keptLevel = (unheld?: AccessLevel): TKeptLevel => (unheld === undefined ? { kept: true } : { kept: true, unheld });

/** A record as a merge states it: at a level of its own, or at the level the store holds the record at (`keptLevel`). */
export type TMergeNode = Readonly<Record<string, unknown>> & { readonly accessLevel: AccessLevel | TKeptLevel; readonly [NODE_KEY.type]: string };

/** The verbs that write a node to a store. */
export const WRITE_VERB = { create: "create", update: "update", merge: "merge" } as const;
export type TWriteVerb = (typeof WRITE_VERB)[keyof typeof WRITE_VERB];

/** The version of a record that a caller read: the version a store returned for it, or null where the store didn't hold it. */
export const ReadVersionSchema = z.string().nullable();
export type TReadVersion = z.infer<typeof ReadVersionSchema>;

/** A record a caller read with its version, which an update of the record states. */
export type TVersionedRead<T> = { readonly record: T | undefined; readonly version: TReadVersion };

/** A record by its type and its id. */
export type TRecordName = { readonly label: string; readonly id: string };

/** The key of a record in a map or a set, which its type and its id name together, since records of two types can have one id. A type's label holds no null
 *  character, so two records never share a key. */
export const recordKey = ({ label, id }: TRecordName): string => `${label}\0${id}`;

/** A typed CURIE: a type's label, a colon and a record's id, which isn't an absolute IRI's `//`. The prefix carries the record's
 *  type, so one IRI names a record's type and its id. */
const TYPED_CURIE = /^([A-Za-z][\w-]*):(?!\/\/)(.+)$/s;

/** Returns the typed CURIE that names a record. */
export const curieOf = ({ label, id }: TRecordName): string => `${label}:${id}`;

/** Returns the record a typed CURIE names, or undefined where the value isn't a typed CURIE. */
export function recordOfCurie(curie: unknown): TRecordName | undefined {
	const named = typeof curie === "string" ? TYPED_CURIE.exec(curie) : null;
	return named?.[1] === undefined || named[2] === undefined ? undefined : { label: named[1], id: named[2] };
}

/** A reference to a record, as an edge of a node holds it: a node that states only its target's typed CURIE. */
export type TReference = { readonly [NODE_KEY.id]: string };
/** Returns whether a value is a reference: an object of an `@id` and nothing else. */
export const isReference = (value: unknown): value is TReference => isRecord(value) && Object.keys(value).length === 1 && typeof value[NODE_KEY.id] === "string";

/** Returns the reference to the `label` record `id`. */
export const referenceTo = (label: string, id: string): TReference => ({ [NODE_KEY.id]: curieOf({ label, id }) });

/** Returns the records the references of a record's key name, as a read states its edge: a reference or a list of values, of which
 *  the literals aren't references. */
export const referencedNames = (value: unknown): TRecordName[] => [value].flat().flatMap((one) => [referencedName(one)].flatMap((name) => (name === undefined ? [] : [name])));

/** Returns the ids of the records an edge's key names, as a read states the edge: each reference's id, and each text, since an edge field holds
 *  its target's id beside the edge. */
export const referencedIds = (value: unknown): string[] => [value].flat().flatMap((one) => (typeof one === "string" ? [one] : referencedNames(one).map(({ id }) => id)));

/** Returns the record a reference names by its typed CURIE, or undefined where the value isn't a reference. */
export function referencedName(value: unknown): TRecordName | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const keys = Object.keys(value);
	return keys.length === 1 && keys[0] === NODE_KEY.id ? recordOfCurie((value as TReference)[NODE_KEY.id]) : undefined;
}

/** Returns the records that the references of a node name, those of the records it embeds among them. */
export const namesWithin = (value: unknown): TRecordName[] => {
	const name = referencedName(value);
	if (name !== undefined) return [name];
	return typeof value === "object" && value !== null ? Object.values(value).flatMap(namesWithin) : [];
};

/** The record a value under an edge names, where its caller's words state which: an address as a step returns it, a typed CURIE, or the id of a record of the edge's one range. */
function meantBy(ranges: readonly string[], value: unknown): TRecordName | undefined {
	const address = IndividualAddressSchema.strict().safeParse(value);
	if (address.success) return { label: address.data.persistedAs, id: address.data.id };
	const [range, ...others] = ranges;
	if (typeof value !== "string" || value.trim() === "") return undefined;
	return recordOfCurie(value) ?? (range === undefined || others.length > 0 ? undefined : { label: range, id: value });
}
/** The text of each reference that states what `value` names under an edge that reaches `ranges`, which a caller sends in its place, or of the form of one where `value` doesn't name a record the edge reaches. */
export function referenceSaid(ranges: readonly string[], value: unknown): string {
	const meant = [value].flat().map((one) => meantBy(ranges, one));
	const reached = meant.flatMap((name) => (name !== undefined && (ranges.length === 0 || ranges.includes(name.label)) ? [name] : []));
	const said = (name: TRecordName) => JSON.stringify(referenceTo(name.label, name.id));
	if (reached.length > 0 && reached.length === meant.length) return reached.map(said).join(", ");
	return (ranges.length === 0 ? ["Type"] : ranges).map((label) => said({ label, id: "the record's id" })).join(" or ");
}

/** Returns the id of the record `value` references, or `value` where it isn't a reference, as a store compares an edge by the id it reaches. */
export function referencedId(value: unknown): unknown {
	const named = referencedName(value);
	return named === undefined ? value : named.id;
}

/** The texts that name the record `name` in a comparison: its id, and its typed CURIE, which a relation of any type of record needs. */
export const namesOf = (name: TRecordName): string[] => [name.id, curieOf(name)];

/** The field that marks a reference: a record a store holds by its type, its id and its level alone, in place of a record it
 *  doesn't hold yet. A node that states its `@type`, its `@id` and its level alone writes one where the store doesn't hold the
 *  record. A read of records leaves a reference out, and a write of the record replaces it in place, so each edge that reaches it
 *  then reaches the record. Only an edge declared a reference reaches a reference; one that requires a held target refuses it. */
export const REFERENCE_MARK = "_reference";

/** Whether a quad marks its subject as a reference. A read doesn't return it, and a write of the record removes it. */
export const marksReference = ({ predicate }: { readonly predicate: string }): boolean => predicate === REFERENCE_MARK;

/** What `remove` removes: the record a name names with what it owns, or its edge of a relation to the record `to` names, which
 *  keeps both records. `reference` removes the record only where the store holds it as a reference that no edge reaches, so a record
 *  a write replaced the reference with, and a reference another record still reaches, stay. */
export type TRemoval = TRecordName & { readonly edge?: { readonly rel: string; readonly to: TRecordName }; readonly reference?: true };

/** How a store reads the node of a write before it writes it, for a caller that derives a keyed id from the node. Neither reads what the store holds, and neither writes. A store
 *  without them is attributed elsewhere, as one that another instance serves is, so a caller reads the node as stated. */
export type TWrittenNodePort = {
	/** Returns `node` attributed to its writer. Throws where the caller may not write it. */
	attributed(verb: TWriteVerb, node: TMergeNode): TMergeNode;
	/** Returns `node` as its type's keys read it on a create: with the step in progress as what generated it. */
	generated(node: TMergeNode): Readonly<Record<string, unknown>>;
};

/** The writes a store makes through its verbs. A write without a verb doesn't type-check, so each write states whether it creates
 *  a record, updates the version it read, or merges fields into what the store holds. */
export type TWritePort = {
	/** Writes a record the store doesn't hold, with what it owns, and returns its id. Refuses a record the store holds. */
	create(node: TNode): Promise<string>;
	/** Writes the node's fields into the record its caller read at `version`, and returns its id. Refuses a record that changed
	 *  since that read. */
	update(node: TNode, version: TReadVersion): Promise<string>;
	/** Writes the node's fields into what the store holds of the record, or writes the record where it doesn't hold it, and
	 *  returns its id. */
	merge(node: TMergeNode): Promise<string>;
	/** Writes each unit through its verb, and returns how each ended in their order. A unit the store refuses, or whose write
	 *  fails, isn't written, and the other units are written. A store with transactions writes the units in one. */
	writeMany(units: readonly TUnitWrite[]): Promise<TUnitWritten[]>;
	/** Removes what `removal` names: a record with what it owns, or one of its edges. */
	remove(removal: TRemoval): Promise<void>;
	/** Removes what each removal names, and returns how each ended in their order. A removal the store refuses, or that fails,
	 *  isn't made, and the others are. A store with transactions makes the removals in one. */
	removeMany(removals: readonly TRemoval[]): Promise<TUnitRemoved[]>;
};

/** How one removal of a batch ended: made, or why the store didn't make it. */
export type TUnitRemoved = { removed: TRecordName } | TUnitRefused;

/** One unit a batch writes: its verb and its node, and for an update the version its caller read. */
export type TUnitWrite =
	| { verb: typeof WRITE_VERB.create; node: TNode }
	| { verb: typeof WRITE_VERB.merge; node: TMergeNode }
	| { verb: typeof WRITE_VERB.update; node: TNode; version: TReadVersion };

/** Why the store didn't write one unit of a batch, or make one removal of it, where it is the cause, that the unit's record changed since the version its update
 *  states, and the cause and the remedy of a refusal the store stated as data, such as the refusal of an attribution. */
export type TUnitRefused = { refused: string; changedSinceRead?: true; caused?: TCausedRefusal };
/** A record a store wrote: its id, the level the store wrote it at, the version the store holds it at once the unit is written, which a
 *  later update of the record states as an `If-Match` request states an `ETag`, and whether the unit created it. A reference to a record the store doesn't hold creates none. */
export type TStoredRecord = { id: string; accessLevel: AccessLevel; version: TReadVersion; created: boolean };
/** A record a store wrote, as its writer is answered: the version is null where the writer doesn't read the record (`answeredRecord`). */
export type TWrittenRecord = { id: string; version: TReadVersion };
/** How one unit of a batch ended: the record the store wrote, or why the store didn't write it. */
export type TUnitWritten = TWrittenRecord | TUnitRefused;

/** Returns whether one unit of a batch was written, with the id of its record and the version its store holds it at. */
export const isWritten = (outcome: TUnitWritten): outcome is TWrittenRecord => "id" in outcome;

/** The version a refused write states of its record's read, with the version the store holds. A write that states that the store didn't hold the record, as a `create` does, has read no
 *  version of it, so its refusal states none: its writer may not read the record. */
export const VersionChangeSchema = z.union([z.strictObject({ read: z.null() }), z.strictObject({ read: z.string(), held: ReadVersionSchema })]);
export type TVersionChange = z.infer<typeof VersionChangeSchema>;

/** The refusal of a unit whose record isn't the one its writer read, as `change` states it. */
export const changedSinceReadRefusal = ({ label, id }: TRecordName, change: TVersionChange): string =>
	change.read === null
		? `the store holds ${label} "${id}" already, and the write states that it didn't. Write the record with another id, or update the held one from a read of it`
		: `${label} "${id}" changed since it was read: the write states version ${change.read}, and ${change.held === null ? "the store doesn't hold it" : `the store holds version ${change.held}`}. Read the record again and write from what the store holds`;

/** The refusal of a unit whose record changed since its caller read it, or of a `create` of a record the store holds. */
export class ChangedSinceRead extends Error {
	constructor(
		readonly record: TRecordName,
		readonly change: TVersionChange,
	) {
		super(changedSinceReadRefusal(record, change));
	}
}

/** Returns the version a verb states of its record's read: null for `create`, the read version for `update`, and undefined for
 *  `merge`, which doesn't depend on a read. */
export const statedVersion = (verb: TWriteVerb, version: TReadVersion | undefined): TReadVersion | undefined =>
	verb === WRITE_VERB.create ? null : verb === WRITE_VERB.update ? version : undefined;

/**
 * Refuses the unit whose record `record` names where the version its verb states isn't the version the store holds. A create
 * of a record the store holds is refused as `NotUnique` where `taken` returns the values of a set the type declares unique that
 * the create states and the held record holds: those values are taken, as a place in a status list is taken by the issuance that
 * holds it, and a caller that draws a value again retries on `NotUnique`.
 */
export function assertReadVersion(record: TRecordName, read: TReadVersion | undefined, held: TReadVersion, taken: () => Record<string, unknown> | undefined): void {
	if (read === undefined || read === held) return;
	const values = read === null ? taken() : undefined;
	if (values !== undefined) throw new NotUnique(record, values);
	throw new ChangedSinceRead(record, read === null ? { read } : { read, held });
}

/** Returns the values of the first of `sets` that `stated` states and `held` holds alike. Returns undefined where `stated` and `held` differ in each set. */
export function takenValues(sets: readonly (readonly string[])[], stated: (field: string) => unknown, held: (field: string) => unknown): Record<string, unknown> | undefined {
	for (const fields of sets) {
		const values = uniqueValuesOf(fields, stated);
		if (values !== undefined && fields.every((field) => held(field) === values[field])) return values;
	}
	return undefined;
}

/** The message for a unit that writes outside the contract of its step: it names the step and each write the contract doesn't list. */
export const outsideContractRefusal = (step: string, outside: readonly string[]): string =>
	`${step} writes ${outside.join(", ")}, which its contract's products and changes don't list, so the store doesn't write the unit. List each field in the step's contract's changes, or write it from a step whose contract lists it`;

/** The refusal of a unit that writes outside the contract of the step in progress. */
export class WriteOutsideContract extends Error {
	constructor(
		readonly step: string,
		readonly outside: readonly string[],
	) {
		super(outsideContractRefusal(step, outside));
	}
}

/** The refusal of a unit that gives its record the values of a set of properties its type declares unique, naming the values it gives. */
export const notUniqueRefusal = (record: TRecordName, values: Readonly<Record<string, unknown>>): string =>
	`${record.label} "${record.id}" isn't written: another ${record.label} holds ${Object.entries(values)
		.map(([field, value]) => `${field} ${JSON.stringify(value)}`)
		.join(" and ")}, which its type declares unique. Write the record with other values`;
/** The refusal of a unit that gives its record the values of a set of properties its type declares unique, which another record
 *  of the type holds. The caller writes the record with other values. */
export class NotUnique extends Error {
	constructor(
		readonly record: TRecordName,
		readonly values: Readonly<Record<string, unknown>>,
	) {
		super(notUniqueRefusal(record, values));
	}
}

/** Returns the values a record holds of a set of fields, or undefined where it doesn't state every field of the set. */
export function uniqueValuesOf(fields: readonly string[], held: (field: string) => unknown): Record<string, unknown> | undefined {
	const values = fields.map((field) => [field, held(field)] as const);
	return values.every(([, value]) => value !== undefined && value !== null) ? Object.fromEntries(values) : undefined;
}

/** The refusal of a unit a write threw `caught` for, stating where the cause is a record that changed since its read. */
export const unitRefusal = (caught: unknown, detail: string): TUnitRefused =>
	caught instanceof ChangedSinceRead
		? { refused: detail, changedSinceRead: true }
		: caught instanceof RefusalError
			? { refused: detail, caused: { refused: caught.refused, remedy: caught.remedy } }
			: { refused: detail };
