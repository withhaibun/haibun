/**
 * The engine's write path. A type whose topology states `writtenByEngine` holds what an engine keeps to do its work, as the staleness
 * engine's invalidations and standing queries hold their verdicts and their queue's state, and as actuality's own records hold who performed
 * each activity. Its records are written only within `runEngineWrite`, which the engine's own code calls around its writes, and every store refuses
 * a write or a removal of one outside it: a generic create, update, merge, delete or import of such a record would state a verdict, a queue's
 * state or a performer that no engine recorded. The path is its own asynchronous context, apart from the call in force, so a step the engine
 * runs, as an evaluation's statement, writes outside it (`runOutsideEngineWrite`).
 *
 * The type can also be one whose records a check of authority or identity trusts, as a capability or a passkey is. The steps its declaration names then write its
 * records, each once it has checked what the record states, on a path that is open for that type alone (`runWritingOf`).
 *
 * The records of activities have two narrower paths. A reading of a feature's line writes the line's links into the record of its step alone, and a
 * write that carries another instance's records here writes those of its activities that `carriedActivities` allows.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { LinkRelations, WRITING_ACTIVITY_RELS } from "../../domains/link-relations.js";
import type { TWrittenByEngine } from "../../domains/domain-topology.js";
import { fieldRefusal, REMEDY } from "../../domains/refusal-terms.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { CausedRefusal, refusalError } from "../../transport/domains/rpc-wire.js";
import { NODE_KEY, type TRemoval } from "./unit.js";

/** The activities of another instance a write carries here: each one's id, with whether this store held it when the write was allowed, and whether the
 *  records the write carries keep what their own store states generated them, as the records of a document do. */
export type TCarried = { readonly activities: ReadonlyMap<string, boolean>; readonly keepsGeneration: boolean };

/** What the write in progress may write of the types the engine alone writes: every record, copied from another of its stores where `copies` is set, the records of one type, the record
 *  of one activity, or the activities it carries. */
type TWritePath = { readonly engine: true; readonly copies?: true } | { readonly only: string } | { readonly activity: string } | TCarried | undefined;

const writePath = new AsyncLocalStorage<TWritePath>();

/** Runs `within` on the engine's write path, where a store writes and removes records of a type the engine alone writes. */
export const runEngineWrite = <T>(within: () => T): T => writePath.run({ engine: true }, within);

/** Runs `within` on the engine's write path, where each record written is a copy of one another store of this instance holds, as an archive's is, and keeps the
 *  activities that store states wrote it. */
export const runEngineCopy = <T>(within: () => T): T => writePath.run({ engine: true, copies: true }, within);

/** Runs `within` off the engine's write path, as a step the engine runs does. */
export const runOutsideEngineWrite = <T>(within: () => T): T => writePath.run(undefined, within);

/** Runs `within` where a store writes and removes records of the type `label`, and no other record of a type the engine alone writes. */
export const runWritingOf = <T>(label: string, within: () => T): T => writePath.run({ only: label }, within);

/** Runs `within` where a store writes the record of the activity `id`, and no other record of a type the engine alone writes. */
export const runWritingActivity = <T>(id: string, within: () => T): T => writePath.run({ activity: id }, within);

/** Runs `within` where a store writes the records of the activities `carried` names, and no other record of a type the engine alone writes. */
export const runCarrying = <T>(carried: TCarried, within: () => T): T => writePath.run(carried, within);

/** The activities the write in progress carries, or undefined where it carries none. */
function carriedNow(): TCarried | undefined {
	const path = writePath.getStore();
	return path !== undefined && "activities" in path ? path : undefined;
}

/** Whether the write in progress copies records of another store of this instance (`runEngineCopy`). */
export function copiesRecords(): boolean {
	const path = writePath.getStore();
	return path !== undefined && "engine" in path && path.copies === true;
}

/** Whether the write in progress writes records as another store holds them: a copy of one of this instance's stores, or a document's records. A write that another
 *  instance's caller makes here isn't one, since its nodes state what that caller chose. */
export const keepsRecords = (): boolean => copiesRecords() || carriedNow()?.keepsGeneration === true;

/** Whether this store held the activity `id` when the write in progress was allowed to carry it, or undefined where the write doesn't carry it. */
export const heldWhenCarried = (id: string): boolean | undefined => carriedNow()?.activities.get(id);

/** Whether the write in progress may write the `label` record `id`, whose type the engine alone writes. */
function writesHere(label: string, id: string | undefined): boolean {
	const path = writePath.getStore();
	if (path === undefined) return false;
	if ("engine" in path) return true;
	if ("only" in path) return path.only === label;
	if (label !== SEQ_PATH_LABEL || id === undefined) return false;
	return "activity" in path ? path.activity === id : path.activities.has(id);
}

/** Why a write of a record of a type the engine alone writes is refused outside the engine's path, and one of a type the steps its declaration names write. */
export const ENGINE_WRITE_ISSUE = "written-by-engine";
export const STEPS_WRITE_ISSUE = "written-by-its-steps";

/** Throws for a write or a removal of the `label` record `id` outside the paths that write it, where its type's declaration states
 *  `writtenByEngine`. Where the declaration names the steps that write it, the refusal names each and the remedy calls the first. The remedy otherwise opens the
 *  type's records, which a reader reads. */
export function refuseEngineWrite(declaration: { readonly writtenByEngine?: TWrittenByEngine } | undefined, label: string, id: string | undefined): void {
	const writers = declaration?.writtenByEngine;
	if (writers === undefined || writesHere(label, id)) return;
	const record = `a ${label}${id === undefined ? "" : ` "${id}"`}`;
	const refused = (issue: string) => ({ cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue });
	if (writers === true)
		throw new CausedRefusal(
			refused(ENGINE_WRITE_ISSUE),
			typeCollectionRemedy(label),
			`${record} is written by the engine that keeps it alone, so a write or a removal of one is refused. Read ${label} records, and change what the engine reads`,
		);
	throw new CausedRefusal(
		refused(STEPS_WRITE_ISSUE),
		{ do: REMEDY.call, step: writers[0] },
		`${record} is written only by the steps that check what it states, so another write or a removal of one is refused. Call ${writers.join(" or ")} instead`,
	);
}

/** Why a write or a removal that states what wrote a record is refused. */
export const WRITER_STATED_ISSUE = "writer-stated";

/** The refusal of a write or a removal that states `rel` of a `label` record, through which a store states the activity that wrote the record. */
const writerStatedRefusal = (label: string, rel: string): CausedRefusal =>
	refusalError(
		fieldRefusal(rel, WRITER_STATED_ISSUE),
		`the store states ${rel} of a ${label} itself, as an activity that wrote the record, so a write or a removal that states it is refused. Leave ${rel} out, and state an activity whose outcome the record holds through ${LinkRelations.WAS_STATED_BY.rel}`,
	);

// C-DECISION: a document's record keeps the activity its own store states generated it: that activity is part of the record's history, and of what its key reads. What revised it there
// is left out, since `wasRevisedBy` names the writer of the version this store holds, which is the import, and so is each update there, which changed the records of that store.
/** Whether a write leaves out what its node states under `key`, as an import does of the activity that wrote the record in the store its document is from. Throws where `key` states
 *  what wrote the record and the write doesn't carry a document's records. */
export function leavesWriterOut(label: string, key: string): boolean {
	if (!WRITING_ACTIVITY_RELS.has(key) || copiesRecords()) return false;
	if (!keepsRecords()) throw writerStatedRefusal(label, key);
	return key !== LinkRelations.WAS_GENERATED_BY.rel || label === SEQ_PATH_LABEL;
}

/** Why the removal of the link from a record to what it depends on is refused. */
export const DEPENDS_ISSUE = "depends-on-target";

/** What the check of a removal reads of a type's declaration: which edges reach what a record depends on (`TEdgeDef.dependent`). */
type TRemovalDeclaration = { readonly edges: Readonly<Record<string, { readonly dependent: boolean }>> };

/** Throws for the removal of a link that no caller removes alone: the one to the activity that wrote a record, and the one to what a record depends on, through which a restriction
 *  or a removal of that target reaches the record. */
export function refuseUnlinked(declaration: TRemovalDeclaration | undefined, { label, id, edge }: TRemoval): void {
	if (edge === undefined) return;
	if (WRITING_ACTIVITY_RELS.has(edge.rel)) throw writerStatedRefusal(label, edge.rel);
	if (declaration?.edges[edge.rel]?.dependent === true)
		throw refusalError(
			fieldRefusal(edge.rel, DEPENDS_ISSUE),
			`the ${label} "${id}" holds what it states of the ${edge.to.label} it links to by ${edge.rel}, and is read no more widely than it, so the link alone isn't removed. Remove the ${label}`,
		);
}
