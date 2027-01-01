/**
 * The check of a unit's parts against the writes the contract of the step in progress allows. A record of a type the step's
 * products are written as is the step's product, and a record of another type changes only the fields the contract's `changes`
 * lists, an edge being a change of its relation. A relation that `changes` lists without a type is a change of any record. Every
 * part of a unit is checked, the records the unit owns included, and a Body that holds a record's content changes the record's
 * content fields. A record of a type, or an edge, whose declaration states that it records what actuality did isn't a change a
 * contract lists, since actuality writes it while any step is in progress. A record's first write states the time it was generated
 * as its provenance, which isn't a change a contract lists either.
 */
import { Access, AccessLevelSchema, readMoreWidely, type AccessLevel } from "../../domains/access-levels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { NAMED_INFORMATION_SHA256 } from "../../domains/content-address.js";
import { derivingForms, readsLevel, type TRecordIdentity } from "../../domains/record-identity.js";
import type { TStepWrites } from "../../steps/domains/contract.js";
import { signersNamed, type TSignerNamed } from "../domains/engine-writes.js";
import { referenceTo, type TRecordName } from "../domains/unit.js";
import type { TPartDeclaration } from "./edge-declarations.js";
import { identifiedBy } from "./record-id.js";
import { changedKeys, statedKeys, statesOnlyId, type THeldContent, type TPart } from "./unit-parts.js";

/** A part's changes, as the store holding it computes them: its record, each field and relation that changes what it holds, whether its record's type records what actuality did, and what each
 *  changed field that names the party a later signature is made as (`signsAs`) names. */
export type TPartChanges = TRecordName & {
	readonly changed: readonly string[];
	readonly observesActuality?: true;
	readonly signers?: readonly TSignerNamed[];
	/** The level a write has the record read at that its type's `boundsLevel` property doesn't reach. */
	readonly beyond?: { readonly field: string; readonly level: AccessLevel };
	/** The level that a write moves a held record to where the record's id states the level it is held at (`readsLevel`). */
	readonly moved?: AccessLevel;
	/** Set where a first write states a content address as the id of a record and none of the fields it is made from (`takesDerivedId`). */
	readonly underived?: true;
};

/** The fields a record's first write states that a contract doesn't list. */
const FIRST_WRITE_FIELDS: ReadonlySet<string> = new Set([LinkRelations.GENERATED_AT_TIME.rel, LinkRelations.ACCESS_LEVEL.rel]);

/** Returns the level a write has a record read at where the property `bound` of the written record doesn't reach it, or undefined where it does, the type marks none, or the write neither changes the
 *  property nor has the record read more widely than it is held. A reference to a record the store doesn't hold states no record, and a Body that holds a
 *  record's content is read at the level of the record, whose own part states it. */
function levelBeyondBound(part: Pick<TPart, "fields" | "contentOf">, bound: string | undefined, held: THeldContent | undefined): TPartChanges["beyond"] {
	const level = part.fields[LinkRelations.ACCESS_LEVEL.rel];
	if (bound === undefined || part.contentOf !== undefined || (held === undefined && statesOnlyId(part))) return undefined;
	const reached = AccessLevelSchema.safeParse(part.fields[bound] === undefined ? held?.fields[bound] : part.fields[bound]);
	const widens = held === undefined || part.fields[bound] !== undefined || readMoreWidely(level, held.level);
	return widens && readMoreWidely(level, reached.success ? reached.data : Access.confidential) ? { field: bound, level } : undefined;
}

/** Whether a record a write creates, of a type that takes a stated id where the record states no form's fields, has an id that the store derives from fields the record doesn't state. It would hold
 *  that id against the record that states them. */
const takesDerivedId = ({ label, id, fields, edges }: Pick<TPart, "label" | "id" | "fields" | "edges">, identity: TRecordIdentity): boolean =>
	id.startsWith(NAMED_INFORMATION_SHA256) &&
	derivingForms(identity).length > 0 &&
	identity.some((form) => "made" in form) &&
	identifiedBy(label, identity, { ...fields, ...Object.fromEntries(edges.map((edge) => [edge.rel, referenceTo(edge.label, edge.id)])) }) === undefined;

/** Returns the changes of a part as a step's contract reads them, from the fields and relations it changes, which are all it states where its writer doesn't read the held record (`read`): a Body that holds
 *  a record's content changes the record's content fields `contentOf` names, where it changes at all, and another part changes its
 *  own. A record whose type records what actuality did doesn't change anything a contract lists, and the part states that its type
 *  records it. An edge whose declaration states it doesn't change anything a contract lists either, nor do the `generatedAtTime` and
 *  the level of a record's first write, where the store holds nothing of it (`held`). */
export function contractChangesOf(
	part: TPart,
	idField: string,
	declarationOf: (label: string) => TPartDeclaration | undefined,
	held: THeldContent | undefined,
	read: boolean,
): TPartChanges {
	const changed = held === undefined || read ? changedKeys(part, held, idField) : statedKeys(part, idField);
	const firstWrite = held === undefined;
	// X-DECISION: the time a writer states on a record's first write is provenance, which a contract doesn't list, as it doesn't list
	// the step a record names through prov:wasGeneratedBy. The level of a first write is the level every store gives a part as it receives
	// it, which the writer's bound limits. A change of a held record's time or level is a change a contract lists.
	const stated = firstWrite ? changed.filter((field) => !FIRST_WRITE_FIELDS.has(field)) : changed;
	const own =
		part.contentOf === undefined ? { label: part.label, id: part.id, changed: stated } : { ...part.contentOf, changed: stated.length === 0 ? [] : part.contentOf.changed };
	const declaration = declarationOf(own.label);
	const level = part.fields[LinkRelations.ACCESS_LEVEL.rel];
	const moved = held !== undefined && held.level !== level && part.contentOf === undefined && declaration !== undefined && readsLevel(declaration.identity) ? { moved: level } : {};
	if (declaration?.observesActuality === true) return { ...own, ...moved, changed: [], observesActuality: true };
	const creates = firstWrite && part.contentOf === undefined && !statesOnlyId(part) && declaration !== undefined;
	const beyond = levelBeyondBound(part, declaration?.levelBound, held);
	return {
		...own,
		...moved,
		...(creates && takesDerivedId(part, declaration.identity) ? { underived: true as const } : {}),
		...(beyond === undefined ? {} : { beyond }),
		changed: own.changed.filter((field) => declaration?.edges[field]?.observesActuality !== true),
		signers: signersNamed(declaration?.signerFields, (field) =>
			own.changed.includes(field) ? [part.fields[field], ...part.edges.flatMap(({ rel, id }) => (rel === field ? [id] : []))].flat() : undefined,
		),
	};
}

/** Returns each change of a part that `writes` doesn't allow, as `Type.field`. */
export function writesOutside({ label, changed }: TPartChanges, writes: TStepWrites): string[] {
	if (writes.products.includes(label)) return [];
	const listed = new Set(writes.changes.flatMap((change) => ("relation" in change ? [change.relation] : change.persistedAs === label ? [change.key] : [])));
	return [...new Set(changed)].filter((field) => !listed.has(field)).map((field) => `${label}.${field}`);
}
