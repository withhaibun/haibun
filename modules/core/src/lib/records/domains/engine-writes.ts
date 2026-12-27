/**
 * The engine's write path. A type whose topology states `writtenByEngine` holds what an engine keeps to do its work, as the staleness
 * engine's invalidations and standing queries hold their verdicts and their queue's state, and as actuality's own records hold who performed
 * each activity. Its records are written only within `runEngineWrite`, which the engine's own code calls around its writes, and every store refuses
 * a write or a removal of one outside it: a generic create, update, merge, delete or import of such a record would state a verdict, a queue's
 * state or a performer that no engine recorded. The path is its own asynchronous context, apart from the call in force, so a step the engine
 * runs, as an evaluation's statement, writes outside it (`runOutsideEngineWrite`).
 *
 * The type can also be one whose records a check of authority or identity trusts, as a capability or a passkey is. The steps its declaration names then write its
 * records, each once it has checked what the record states, on a path that is open for the types it names alone (`runWritingOf`).
 *
 * A type that any caller writes can hold a property or an edge that such a check trusts, as a principal's public key is. Its declaration marks that one, and every store refuses a write that
 * changes it and a removal of a record that holds it, on the same paths. A write that states the value the record holds changes nothing, so a caller that sends the whole record can change the rest.
 *
 * The records of what wrote a record, which are activities and influences, have two narrower paths. A reading of a feature's line writes the line's links into the record of its step
 * alone, and the import of a document writes what the document states of other instances' activities, the source it states them in, and its influences (`runImporting`).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { INFLUENCE_LABEL, OUTSIDE_ACTIVITY_LABEL, SEQ_PATH_LABEL, SOURCE_VERSION_LABEL } from "../../domains/record-labels.js";
import { LinkRelations, PROVENANCE_RELS } from "../../domains/link-relations.js";
import type { TSignsAs, TWrittenByEngine } from "../../domains/domain-topology.js";
import { isServedHereOrUnknown } from "../../domains/capability-context.js";
import { actingParty, type TPartySource, type TPartyWorld } from "../../domains/acting-party.js";
import { fieldRefusal, REMEDY } from "../../domains/refusal-terms.js";
import { sourceFieldsOf, type TRecordIdentity } from "../../domains/record-identity.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { CausedRefusal, refusalError } from "../../transport/domains/rpc-wire.js";
import { NODE_KEY, referencedName, type TRemoval } from "./unit.js";

/** The types whose records the import of a document writes: what the document states of activities, the version of the document, and its influences. */
const IMPORTED: readonly string[] = [OUTSIDE_ACTIVITY_LABEL, SOURCE_VERSION_LABEL, INFLUENCE_LABEL];

/** What the write in progress may write of the types the engine alone writes: every record, copied from another of its stores where `copies` is set, the records of the types it names, as a
 *  document states them where `document` is set, or the record of one activity. */
type TWritePath = { readonly engine: true; readonly copies?: true } | { readonly only: readonly string[]; readonly document?: true } | { readonly activity: string } | undefined;

const writePath = new AsyncLocalStorage<TWritePath>();
/** The parties that the write in progress may name in a field marked `signsAs`, each a party its call acts as (`runWritingAs`). */
const partiesWritten = new AsyncLocalStorage<readonly string[]>();

/** Runs `within` on the engine's write path, where a store writes and removes records of a type the engine alone writes. */
export const runEngineWrite = <T>(within: () => T): T => writePath.run({ engine: true }, within);

/** Runs `within` on the engine's write path, where each record written is a copy of one another store of this instance holds, as an archive's is, and keeps the
 *  activities that store states wrote it. */
export const runEngineCopy = <T>(within: () => T): T => writePath.run({ engine: true, copies: true }, within);

/** Runs `within` off the engine's write path, as a step the engine runs does. */
export const runOutsideEngineWrite = <T>(within: () => T): T => partiesWritten.run([], () => writePath.run(undefined, within));

/** Runs `within` where a store writes and removes records of the type `label`, or of each type it lists where one transaction writes several, and no other record of a type the
 *  engine alone writes. */
export const runWritingOf = <T>(label: string | readonly string[], within: () => T): T => writePath.run({ only: [label].flat() }, within);

/** Runs `within` where a write may name the party that `source` gives the call in progress in a field that names who a later signature is made as (`signsAs`). */
export async function runWritingAs<T>(world: TPartyWorld, source: TPartySource, within: () => Promise<T>): Promise<T> {
	const party = await actingParty(world, source);
	return await partiesWritten.run([...(partiesWritten.getStore() ?? []), party], within);
}

/** Runs `within` where a store writes the record of the activity `id`, and no other record of a type the engine alone writes. */
export const runWritingActivity = <T>(id: string, within: () => T): T => writePath.run({ activity: id }, within);

/** Runs `within` as the import of a document, whose records keep the activity that the document states generated them, and which writes no other record of a type the engine alone writes
 *  than those of the types `IMPORTED` names. */
export const runImporting = <T>(within: () => T): T => writePath.run({ only: IMPORTED, document: true }, within);

/** Whether the write in progress copies records of another store of this instance (`runEngineCopy`). */
export function copiesRecords(): boolean {
	const path = writePath.getStore();
	return path !== undefined && "engine" in path && path.copies === true;
}

/** Whether the write in progress writes the records of a document. */
export function carriesDocument(): boolean {
	const path = writePath.getStore();
	return path !== undefined && "only" in path && path.document === true;
}

/** Whether the write in progress writes records as another store holds them: a copy of one of this instance's stores, or a document's records. A write that another
 *  instance's caller makes here isn't one, since its nodes state what that caller chose. */
export const keepsRecords = (): boolean => copiesRecords() || carriesDocument();

/** Why a document's record that names a step of this instance is refused. */
export const DOCUMENT_STEP_ISSUE = "step-of-this-instance";
/** Throws where the write in progress writes a document's records and `edges`, those of a `label` record, reach the record of a step: nothing in a document proves what this instance did. */
export function refuseDocumentStep(label: string, edges: readonly { readonly rel: string; readonly label: string }[]): void {
	const named = carriesDocument() ? edges.find((edge) => edge.label === SEQ_PATH_LABEL) : undefined;
	if (named === undefined) return;
	throw refusalError(
		fieldRefusal(named.rel, DOCUMENT_STEP_ISSUE),
		`a ${label} of a document names a ${SEQ_PATH_LABEL} through ${named.rel}, and a ${SEQ_PATH_LABEL} records what this instance did. Name the activity as an ${OUTSIDE_ACTIVITY_LABEL}, or leave ${named.rel} out`,
	);
}

/** Whether the write in progress may write the `label` record `id`, whose type the engine alone writes. */
function writesHere(label: string, id: string | undefined): boolean {
	const path = writePath.getStore();
	if (path === undefined) return false;
	if ("engine" in path) return true;
	if ("only" in path) return path.only.includes(label);
	return label === SEQ_PATH_LABEL && path.activity === id;
}

/** Why a write of a record of a type the engine alone writes is refused outside the engine's path, and one of a type the steps its declaration names write. */
export const ENGINE_WRITE_ISSUE = "written-by-engine";
export const STEPS_WRITE_ISSUE = "written-by-its-steps";

/** What a type's declaration states of who alone writes its records, or one of their properties or edges, and of the step that removes a record. */
type TEngineWritten = {
	readonly writtenByEngine?: TWrittenByEngine;
	readonly engineFields?: Readonly<Record<string, TWrittenByEngine>>;
	readonly removedBy?: string;
	readonly identity?: TRecordIdentity;
};

// C-DECISION: a mark of a type and a mark of a property or an edge are one rule over two scopes, so one function decides both, and the store states what the write changes.
/** Throws for a write or a removal of the `label` record `id` outside the paths that write it, where its type's declaration states `writtenByEngine`, or states it of one of the properties and
 *  edges `changed` names, which the write changes or the removal removes. Where the declaration names the steps that write it, the refusal names each and the remedy calls the first. The remedy
 *  A field that states only the source of a record's name goes with the record, since whoever writes the name again states its source by the same rule. The remedy
 *  otherwise opens the type's records, which a reader reads. Where the write removes the record whole (`removes`) and the type declares a step that removes one, the refusal names that step. */
export function refuseEngineWrite(declaration: TEngineWritten | undefined, label: string, id: string | undefined, changed: readonly string[], removes = false): void {
	const kept = removes ? sourceFieldsOf(declaration?.identity ?? []) : [];
	const field = declaration?.writtenByEngine === undefined ? changed.find((each) => declaration?.engineFields?.[each] !== undefined && !kept.includes(each)) : undefined;
	const writers = field === undefined ? declaration?.writtenByEngine : declaration?.engineFields?.[field];
	if (writers === undefined || writesHere(label, id)) return;
	const record = `a ${label}${id === undefined ? "" : ` "${id}"`}`;
	const [refusedOf, instead] =
		field === undefined
			? [record, `Read ${label} records, and change what the engine reads`]
			: [`the ${field} of ${record}`, `Leave ${field} out, or state it as the record holds it`];
	const refused = (issue: string) => ({ cause: REFUSAL_CAUSE.invalid, field: field ?? NODE_KEY.type, issue });
	const remover = removes ? declaration?.removedBy : undefined;
	if (remover !== undefined)
		throw new CausedRefusal(
			refused(STEPS_WRITE_ISSUE),
			{ do: REMEDY.call, step: remover },
			`${record} is removed only by the step that also removes what the instance keeps for it, so another removal of it is refused. Call ${remover} instead`,
		);
	if (writers === true)
		throw new CausedRefusal(
			refused(ENGINE_WRITE_ISSUE),
			typeCollectionRemedy(label),
			`${refusedOf} is written by the engine that keeps it alone, so another write or a removal of it is refused. ${instead}`,
		);
	throw new CausedRefusal(
		refused(STEPS_WRITE_ISSUE),
		{ do: REMEDY.call, step: writers[0] },
		`${refusedOf} is written only by the steps that check what it states, so another write or a removal of it is refused. Call ${writers.join(" or ")} instead`,
	);
}

/** Why a write that has a record read more widely than it was prepared for is refused. */
export const LEVEL_BEYOND_ISSUE = "level-beyond-bound";

/** Why a write that names a party to sign as is refused unless the call acts as that party. */
export const SIGNER_STATED_ISSUE = "signer-stated";

/** The party that a field names, which a later signature is made as. */
export type TSignerNamed = { readonly field: string; readonly did: string };

/** Returns each party that the fields `marked` marks `signsAs` name, among the values `valuesOf` returns of each: a text, or a reference to the party's record. A field that may name anyone
 *  names one where this instance could serve the address. */
export const signersNamed = (marked: Readonly<Record<string, TSignsAs>> | undefined, valuesOf: (field: string) => unknown): TSignerNamed[] =>
	Object.entries(marked ?? {}).flatMap(([field, mark]) =>
		[valuesOf(field)]
			.flat()
			.flatMap((value) => (value === undefined || value === null ? [] : [{ field, did: referencedName(value)?.id ?? String(value) }]))
			.filter(({ did }) => mark === true || isServedHereOrUnknown(did)),
	);

/** Throws where a write changes `field` of the `label` record `id`, which names the party a later signature is made as, to `did`, and the write in progress isn't one that a call acting as `did`
 *  makes (`runWritingAs`) or a copy of a record another store of this instance holds. */
export function refuseUnprovedSigner(label: string, id: string, { field, did }: TSignerNamed): void {
	if (copiesRecords() || partiesWritten.getStore()?.some((party) => party === did)) return;
	throw refusalError(
		fieldRefusal(field, SIGNER_STATED_ISSUE),
		`the ${field} of a ${label} "${id}" names the party that a later signature is made as, and this write states ${did} without acting as it. Act as that party in the call that writes the record`,
	);
}

/** The refusal of a write that has a record read at a level its type's `boundsLevel` property doesn't reach. */
export const levelBeyondRefusal = (label: string, id: string, field: string, level: AccessLevel): string =>
	`the ${label} "${id}" isn't prepared to be read at ${level}, which its ${field} would state, so it stays at its level. Make a copy of it for ${level} by a step that writes ${field}`;

/** Throws where a write has the `label` record `id` read at `level`, and the property `field`, which states the widest level that the record was prepared for, doesn't reach it. A copy of a record that
 *  another store of this instance holds keeps its level. A document states what its writer chose, so its records are judged as any other write's are. */
export function refuseLevelBeyond(label: string, id: string, { field, level }: { readonly field: string; readonly level: AccessLevel }): void {
	if (!copiesRecords()) throw refusalError(fieldRefusal(field, LEVEL_BEYOND_ISSUE), levelBeyondRefusal(label, id, field, level));
}

/** Why a write that moves a record whose id states its level is refused. */
export const LEVEL_IDENTIFIES_ISSUE = "level-identifies";
/** The refusal of a write that moves the `label` record `id`, whose id states the level it is held at, to `level`. */
export const levelMovedRefusal = (label: string, id: string, level: AccessLevel): CausedRefusal =>
	refusalError(
		fieldRefusal(LinkRelations.ACCESS_LEVEL.rel, LEVEL_IDENTIFIES_ISSUE),
		`the level of a ${label} is a part of what identifies it, so "${id}" isn't moved to ${level}. Write a ${label} at ${level}, which is another record`,
	);

/** Why a create is refused that states an id which the store derives from fields the record doesn't state. */
export const UNDERIVED_ID_ISSUE = "underived-id";
/** Throws where a write creates the `label` record `id`, a content address that nothing in the record gives, outside the engine's path and a copy of a record that another store of this instance holds. */
export function refuseUnderivedId(label: string, id: string): void {
	if (writesHere(label, id)) return;
	throw refusalError(
		fieldRefusal(NODE_KEY.id, UNDERIVED_ID_ISSUE),
		`"${id}" is an id that a store derives from what a ${label} states, and this record doesn't state what gives it. Leave the id out, and the store makes one`,
	);
}

/** Why a write or a removal that states what wrote a record is refused. */
export const WRITER_STATED_ISSUE = "writer-stated";

/** The refusal of a write or a removal that states `rel` of a `label` record, through which a store states what wrote the record. */
const writerStatedRefusal = (label: string, rel: string): CausedRefusal =>
	refusalError(
		fieldRefusal(rel, WRITER_STATED_ISSUE),
		`the store states ${rel} of a ${label} itself, as what wrote the record, so a write or a removal that states it is refused. Leave ${rel} out, and state an activity whose outcome the record holds through ${LinkRelations.WAS_STATED_BY.rel}`,
	);

// C-DECISION: a document's record keeps the activity its own store states generated it: that activity is part of the record's history, and of what its key reads. What revised it there
// is left out, since `wasRevisedBy` names the writer of the version this store holds, which is the import, and so is each update there, which changed the records of that store. It keeps the influences its own store states too: each only restricts what a turn may
// do with the record, and names a model to a reader who may read that far.
/** Whether a write leaves out what its node states under `key`, as an import does of the activity that last wrote the record in the store its document is from. Throws where `key` states
 *  what wrote the record and the write doesn't carry a document's records. */
export function leavesWriterOut(label: string, key: string): boolean {
	if (!PROVENANCE_RELS.has(key) || copiesRecords()) return false;
	if (!keepsRecords()) throw writerStatedRefusal(label, key);
	if (key === LinkRelations.QUALIFIED_INFLUENCE.rel) return false;
	return key !== LinkRelations.WAS_GENERATED_BY.rel;
}

/** Why the removal of the link from a record to what it depends on is refused. */
export const DEPENDS_ISSUE = "depends-on-target";

/** What the check of a removal reads of a type's declaration: which edges reach what a record depends on (`TEdgeDef.dependent`). */
type TRemovalDeclaration = { readonly edges: Readonly<Record<string, { readonly dependent: boolean }>> };

/** Why the removal of the record that a record's link states a model's part by is refused. */
export const INFLUENCE_KEPT_ISSUE = "influence-kept";

/** Throws for a removal that no path makes: of a link that no caller removes alone, which is one to what wrote a record or the one to what a record depends on, through which a restriction
 *  or a removal of that target reaches the record, and of an influence, the engine's own removal included. */
// C-DECISION: a removal of a record removes the links to it, so a removal of an influence would leave each record a model took part in as one that no model did. One record for each model and
// level is all a store holds of them, so nothing needs to remove one.
export function refuseRemoval(declaration: TRemovalDeclaration | undefined, { label, id, edge }: TRemoval): void {
	if (edge === undefined) {
		if (label !== INFLUENCE_LABEL) return;
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: INFLUENCE_KEPT_ISSUE },
			typeCollectionRemedy(label),
			`the ${label} "${id}" states which model took part in each record that links it, so no path removes it`,
		);
	}
	if (PROVENANCE_RELS.has(edge.rel)) throw writerStatedRefusal(label, edge.rel);
	if (declaration?.edges[edge.rel]?.dependent === true)
		throw refusalError(
			fieldRefusal(edge.rel, DEPENDS_ISSUE),
			`the ${label} "${id}" holds what it states of the ${edge.to.label} it links to by ${edge.rel}, and is read no more widely than it, so the link alone isn't removed. Remove the ${label}`,
		);
}
