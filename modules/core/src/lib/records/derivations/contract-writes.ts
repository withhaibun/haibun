/**
 * The check of a unit's parts against the writes the contract of the step in progress allows. A record of a type the step's
 * products are written as is the step's product, and a record of another type changes only the fields the contract's `changes`
 * lists, an edge being a change of its relation. A relation that `changes` lists without a type is a change of any record. Every
 * part of a unit is checked, the records the unit owns included, and a Body that holds a record's content changes the record's
 * content fields. A record of a type, or an edge, whose declaration states that it records what actuality did isn't a change a
 * contract lists, since actuality writes it while any step is in progress. A record's first write states the time it was generated
 * as its provenance, which isn't a change a contract lists either.
 */
import { LinkRelations } from "../../domains/link-relations.js";
import type { TStepWrites } from "../../steps/domains/contract.js";
import type { TRecordName } from "../domains/unit.js";
import type { TPartDeclaration } from "./edge-declarations.js";
import type { TPart } from "./unit-parts.js";

/** A part's changes, as the store holding it computes them: its record, each field and relation that changes what it holds, whether its record's type records what actuality did, and what each
 *  changed field that names the party a later signature is made as (`signsAs`) names. */
export type TPartChanges = TRecordName & {
	readonly changed: readonly string[];
	readonly observesActuality?: true;
	readonly signers?: readonly { readonly field: string; readonly did: unknown }[];
};

/** The fields a record's first write states that a contract doesn't list. */
const FIRST_WRITE_FIELDS: ReadonlySet<string> = new Set([LinkRelations.GENERATED_AT_TIME.rel, LinkRelations.ACCESS_LEVEL.rel]);

/** Returns the changes of a part as a step's contract reads them, from the fields and relations `changed` names: a Body that holds
 *  a record's content changes the record's content fields `contentOf` names, where it changes at all, and another part changes its
 *  own. A record whose type records what actuality did doesn't change anything a contract lists, and the part states that its type
 *  records it. An edge whose declaration states it doesn't change anything a contract lists either, nor do the `generatedAtTime` and
 *  the level of a record's first write, where `firstWrite` is set. */
export function contractChangesOf(
	part: Pick<TPart, "label" | "id" | "fields" | "edges" | "contentOf">,
	changed: readonly string[],
	declarationOf: (label: string) => TPartDeclaration | undefined,
	firstWrite: boolean,
): TPartChanges {
	// X-DECISION: the time a writer states on a record's first write is provenance, which a contract doesn't list, as it doesn't list
	// the step a record names through prov:wasGeneratedBy. The level of a first write is the level every store gives a part as it receives
	// it, which the writer's bound limits. A change of a held record's time or level is a change a contract lists.
	const stated = firstWrite ? changed.filter((field) => !FIRST_WRITE_FIELDS.has(field)) : changed;
	const own =
		part.contentOf === undefined ? { label: part.label, id: part.id, changed: stated } : { ...part.contentOf, changed: stated.length === 0 ? [] : part.contentOf.changed };
	const declaration = declarationOf(own.label);
	if (declaration?.observesActuality === true) return { ...own, changed: [], observesActuality: true };
	const signers = (declaration?.signerFields ?? []).filter((field) => own.changed.includes(field));
	return {
		...own,
		changed: own.changed.filter((field) => declaration?.edges[field]?.observesActuality !== true),
		signers: signers.flatMap((field) =>
			[part.fields[field], ...part.edges.flatMap(({ rel, id }) => (rel === field ? [id] : []))].flatMap((did) => (did == null ? [] : [{ field, did }])),
		),
	};
}

/** Returns each change of a part that `writes` doesn't allow, as `Type.field`. */
export function writesOutside({ label, changed }: TPartChanges, writes: TStepWrites): string[] {
	if (writes.products.includes(label)) return [];
	const listed = new Set(writes.changes.flatMap((change) => ("relation" in change ? [change.relation] : change.persistedAs === label ? [change.key] : [])));
	return [...new Set(changed)].filter((field) => !listed.has(field)).map((field) => `${label}.${field}`);
}
