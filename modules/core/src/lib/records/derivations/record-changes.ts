/**
 * What a write changes of the records a store holds, and what the store states of it. A change of a record is a change of one of its fields or of one of its edges, an edge's removal
 * included (`changedKeys`), and a change of a record it owns, whichever write makes it: what a record owns is part of its content. So a write of an owned record alone, as of a
 * Body or of an Event's Schedule, is a write of each record above it. It needs what a write of each needs, and each is edited, linked to its writer and refused as one is.
 *
 * From the one set of changes a store derives, for each record a write changes:
 * - the refusal of the write, where the record's type is written once (`THypermediaTopology.writtenOnce`);
 * - the time of the edit, and a Revision of each part whose fields the write changes, where the type keeps its revisions;
 * - the link to the activity that wrote it: `prov:wasGeneratedBy` for its first write, and `hbn:wasRevisedBy`, in place of the one before, for each later one;
 * - the influence of each model whose turn the write comes from, beside those the store holds.
 * - the collection a record it creates is in, where the bound of the writer names one, as the bound of a conversation's turn does.
 * The links a store states itself aren't a change of a record, and nor is a reference that states a record's id alone.
 *
 * The record of an activity of this instance, and what it owns, take no link to an activity: the record states who performed it, and a link from its own Body would hold it past its
 * retention as a citation does.
 */
import { type TWriteBound, writtenAt } from "../../domains/actions.js";
import {
	BODY_DIGEST,
	BODY_LABEL,
	INFLUENCE_LABEL,
	type AccessLevel,
	LinkRelations,
	placesInCollection,
	readMoreWidely,
	PROVENANCE_RELS,
	SEQ_PATH_LABEL,
} from "../../domains/resources.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { EXCEEDED_BOUND } from "../../domains/refusal.js";
import { boundRefusal, fieldRefusal } from "../../domains/refusal-terms.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { copiesRecords, refuseDocumentStep, refuseEngineWrite } from "../domains/engine-writes.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { bodyIdOf, formsByKind } from "./bodies.js";
import { edgeWriteOf, type TPartDeclaration } from "./edge-declarations.js";
import { activityLink, influenceLinks, keepsItsGeneration } from "./provenance.js";
import { ownerAttribution, type TWritingCall } from "./recall.js";
import { HELD_OTHERWISE_ISSUE, heldOtherwiseRefusal, revisionOf, UNEDITED_FIELDS, UPDATED, WRITTEN_ONCE_ISSUE, writtenOnceRefusal } from "./record-edits.js";
import { changedFieldsIn, changedKeys, statesOnlyId, UNDECLARED_ID_FIELD, type TEdgeName, type THeldContent, type TPart, type TUnitEdge } from "./unit-parts.js";
import { levelBreachRefused } from "./level-bounds.js";
import { answeredByHeld, isAnswered, readsHeld, statesLink, type TNeedsHeld, unreadLevelRefused, unreadOwnerRefused } from "./write-levels.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;
const TIME = LinkRelations.GENERATED_AT_TIME.rel;

/** What the changes of a write read of its store: each part's declaration, what the store holds of a part's record, the bound of the writer, the call that writes, the time of the write, read only where the write
 *  edits a record, and a part the store doesn't hold, as the store's write holds it. */
export type TChangeReads<T extends { readonly part: TPart }> = {
	readonly declarationOf: (label: string) => TPartDeclaration | undefined;
	readonly heldOf: (stated: T) => THeldContent | undefined;
	readonly bound: () => TWriteBound;
	readonly call: () => TWritingCall;
	readonly unheld: (part: TPart) => T;
	readonly at: () => string;
};

/** An owning edge a store holds: its relation, the record it reaches, the record that holds it, as a part that states nothing of it (`heldPart`), the principals that one names as its maker
 *  (`attributingRelsOf`), and whether the writer reads it. */
export type TOwner<T> = { readonly rel: string; readonly owned: TRecordName; readonly owner: T; readonly makers: readonly string[]; readonly read: boolean };

/** The most records above an owned one that a write of it reaches, over which the write is refused. A chain or a cycle of owners ends, since each is reached once. */
// U-DECISION: each step up a chain is a read of the store, and the deepest chain that a declared type makes has two: an assertion's result, and the pointer of the result.
export const OWNERS_BOUND = 100;

/** Why a write of the record `name` is refused where more records than the bound are above it. */
export const ownersBoundRefusal = ({ label }: TRecordName, reached: number) => boundRefusal(EXCEEDED_BOUND.records, reached, OWNERS_BOUND, typeCollectionRemedy(label));

/** Why a write that makes a part of one record a part of another as well is refused. */
export const SECOND_OWNER_ISSUE = "owned-by-another";
/** The refusal of a write by which a second record owns `name` through `rel`. */
export const secondOwnerRefusal = ({ label, id }: TRecordName, rel: string): string =>
	`the ${label} "${id}" is part of another record, and a part has one owner, so this write's ${rel} to it is refused. Write a ${label} of its own for this record`;

/** Returns the part of a record a store holds at `level` that states nothing of it. */
export const heldPart = ({ label, id }: TRecordName, accessLevel: AccessLevel): TPart => ({ label, id, fields: { accessLevel }, edges: [] });

const secondOwnerRefused = (name: TRecordName, rel: string): Error => refusalError(fieldRefusal(rel, SECOND_OWNER_ISSUE), secondOwnerRefusal(name, rel));

/** A part of a write, with what the store holds of its record, whether the writer reads that, and what the write changes of it. */
type TChange<T> = {
	readonly written: T;
	readonly held: THeldContent | undefined;
	readonly read: boolean;
	readonly changed: readonly string[];
	readonly edited: boolean;
	readonly opened: boolean;
};

// C-DECISION: a changed edge sets no time of an edit and leaves no Revision, since a Revision keeps the earlier fields of a record. Its writer is linked, so a reader reads that the record
// was changed and by whom.
// C-DECISION: a record names the writer of its first version and of its latest, and each Revision of a type that keeps them names the edit that kept it. A store holds no other version, so
// a link to each writer between them would add a link for every write of a record that a ticker writes for as long as it runs. A record links one influence for each model and level, so
// each model that took part between them stays stated.
// C-DECISION: an influence's own record links nothing that wrote it. It states a model and a level that many turns share, and the first of them is no more its writer than a later one.
// C-DECISION: the removal of a record whole isn't a change of the records that hold an edge to it, other than its owners: they state what they stated, of a record that is gone.
export class RecordChanges<T extends { readonly part: TPart }> {
	private readonly changes: TChange<T>[] = [];
	/** The first change of each record, by its typed CURIE. */
	private readonly changeOf = new Map<string, TChange<T>>();
	/** The records above each record, by the typed CURIEs of both: those that own it. */
	private readonly above = new Map<string, Set<string>>();
	/** The typed CURIEs `upFrom` returned for each record, which are read once every owner is stated. */
	private readonly up = new Map<string, ReadonlySet<string>>();
	/** The record the write states through which each record above it is reached, by the typed CURIE of the one above. */
	private readonly reachedFrom = new Map<string, TRecordName>();
	private unread: TRecordName[];
	/** The records that the write states with the record that owns each, through an edge the store holds, by their typed CURIEs. The write states each owner of them. */
	private readonly placed = new Set<string>();
	/** The owner that the write states of each record it makes a part of another, by the typed CURIEs of both, with the relation. */
	private readonly adopted = new Map<string, { readonly owner: string; readonly rel: string }>();
	/** How many records above those the write states the store has stated. */
	private reached = 0;

	/** `stated` are the parts a write states, and `removed` is the record that it removes whole. */
	constructor(
		stated: readonly T[],
		private readonly reads: TChangeReads<T>,
		private readonly removed?: TRecordName,
	) {
		for (const part of stated) this.add(part);
		this.refuseUnread((part) => answeredByHeld(part, reads.declarationOf(part.label), this.isContent));
		// The owners of a record that the writer doesn't read are asked whether or not the write changes it, so the answer is the same.
		const changed = this.changes.filter(({ written: { part }, held, read, changed: keys }) => held !== undefined && (!read || keys.length > 0) && !this.placed.has(curieOf(part)));
		this.unread = copiesRecords() ? [] : [...changed.map(({ written }) => written.part), ...this.adoptions(), ...(removed === undefined ? [] : [removed])];
	}

	/** Whether the write states `owned` as a Body that a content field of its owner gives. */
	private readonly isContent = (owned: TRecordName): boolean => this.changeOf.get(curieOf(owned))?.written.part.contentOf !== undefined;

	/** Returns the records that the write makes a part of another by an edge the store doesn't hold, other than a record the write creates. */
	private adoptions(): TRecordName[] {
		return this.changes.flatMap(({ written: { part }, held }) =>
			part.edges.flatMap((edge) => {
				if (edge.owns !== true || held?.holds(edge) === true) return [];
				const [owned, owner] = [curieOf(edge), curieOf(part)];
				const target = this.changeOf.get(owned);
				const other = this.adopted.get(owned);
				if (other !== undefined && other.owner !== owner) throw secondOwnerRefused(edge, edge.rel);
				this.adopted.set(owned, { owner, rel: edge.rel });
				return target !== undefined && target.held === undefined ? [] : [{ label: edge.label, id: edge.id }];
			}),
		);
	}

	/** Returns the changed records whose owners the store hasn't stated yet (`ownedBy`), and none once the owners of each are stated. */
	unownedYet(): readonly TRecordName[] {
		return this.unread;
	}

	/** Takes the owners a store holds of the records `unownedYet` returned. Refuses the write where its caller may not write one of them, where it makes the part of one record a part of
	 *  another, and where it reaches more owners than the bound. */
	ownedBy(owners: readonly TOwner<T>[]): void {
		const found = new Map<string, TRecordName>();
		const drops = new Map<string, { owner: T; edges: TEdgeName[] }>();
		for (const { rel, owned, owner: held, makers, read } of owners) {
			const curie = curieOf(held.part);
			const adopting = this.adopted.get(curieOf(owned));
			if (adopting !== undefined && adopting.owner !== curie) throw read ? secondOwnerRefused(owned, adopting.rel) : unreadOwnerRefused(owned);
			this.own(owned, held.part);
			const [change, stated] = [this.changeOf.get(curieOf(owned)), this.changeOf.get(curie)];
			// C-DECISION: a store that holds an owned record more widely than its owner, as a write of it alone could leave it before this bound, keeps it so until a write states its level beside
			// its owner's or opens it. A write that restricts the owner restricts it too.
			const [level, target] = [change?.written.part.fields[LEVEL], (stated?.written ?? held).part.fields[LEVEL]];
			const breaches = change?.opened === true && level !== undefined && readMoreWidely(level, target);
			if (breaches && (read || stated !== undefined)) throw levelBreachRefused({ part: owned, level, edge: { rel, ...held.part }, target, read: true, owner: true });
			if (stated !== undefined) continue;
			const from = this.reachedFrom.get(curieOf(owned)) ?? owned;
			this.reachedFrom.set(curie, from);
			if (!read) throw unreadOwnerRefused(from);
			const owner = this.writtenOwner(held, makers, this.fieldsHolding(held.part, rel, owned));
			found.set(curie, owner.part);
			const { edges } = drops.get(curie) ?? { edges: [] };
			drops.set(curie, { owner, edges: this.removed !== undefined && curieOf(owned) === curieOf(this.removed) ? [...edges, { rel, ...owned }] : edges });
		}
		for (const { owner, edges } of drops.values()) this.add(edges.length === 0 ? owner : { ...owner, part: { ...owner.part, drops: edges } });
		this.unread = [...found.values()];
		this.reached += found.size;
		const [first] = this.unread;
		if (first !== undefined && this.reached > OWNERS_BOUND) throw refusalError(ownersBoundRefusal(this.reachedFrom.get(curieOf(first)) ?? first, this.reached));
	}

	/** Returns the edge and the fields of `owner` that hold the record `owned`: its edge `rel`, and for a Body each content field whose text the Body holds. */
	private fieldsHolding(owner: TPart, rel: string, owned: TRecordName): string[] {
		const kinds = owned.label === BODY_LABEL ? [...formsByKind(owner.label, this.reads.declarationOf(owner.label)?.contents ?? [])] : [];
		return [rel, ...kinds.flatMap(([kind, forms]) => (bodyIdOf(owner, kind) === owned.id ? forms.map(({ field }) => field) : []))];
	}

	/** Returns the held record `owner`, whose fields or edges `changed` a write of what it owns changes, as a write of it by the caller states its maker, and refuses the write where the caller
	 *  may not write the owner: its type or one of `changed` is the engine's, another principal made it, or its level is past the caller's bound. */
	private writtenOwner(owner: T, makers: readonly string[], changed: readonly string[]): T {
		const { part } = owner;
		const declaration = this.reads.declarationOf(part.label);
		refuseEngineWrite(declaration, part.label, part.id, changed);
		writtenAt(part.fields.accessLevel, undefined, this.reads.bound());
		return { ...owner, part: { ...part, fields: ownerAttribution(part, declaration, makers, this.reads.call()) } };
	}

	private own(owned: TRecordName, owner: TRecordName): void {
		const curie = curieOf(owned);
		this.above.set(curie, (this.above.get(curie) ?? new Set()).add(curieOf(owner)));
	}

	private add(stated: T): void {
		const { label } = stated.part;
		const declaration = this.reads.declarationOf(label);
		const idField = declaration === undefined ? UNDECLARED_ID_FIELD : declaration.id;
		const held = this.reads.heldOf(stated);
		// A record that is written once keeps the time it was first written at.
		const keepsTime = declaration?.writtenOnce === true && held !== undefined && stated.part.fields[TIME] !== undefined;
		const written = keepsTime ? { ...stated, part: { ...stated.part, fields: { ...stated.part.fields, [TIME]: held.fields[TIME] } } } : stated;
		const { part } = written;
		refuseDocumentStep(part.label, part.edges);
		const isReference = held === undefined && statesOnlyId(part);
		const changed = changedKeys(part, held, idField).filter((key) => !PROVENANCE_RELS.has(key) && !(isReference && key === LEVEL));
		const edited = held !== undefined && changedFieldsIn(part, held, idField).some((field) => !UNEDITED_FIELDS.has(field));
		const { accessLevel } = part.fields;
		const read = held === undefined || copiesRecords() || readsHeld(this.reads.bound(), label, held.level);
		const change = { written, held, read, changed, edited, opened: held !== undefined && readMoreWidely(accessLevel, held.level) };
		this.changes.push(change);
		if (!this.changeOf.has(curieOf(part))) this.changeOf.set(curieOf(part), change);
		for (const edge of part.edges.filter(({ owns }) => owns === true)) {
			this.own(edge, part);
			if (held?.holds(edge) === true) this.placed.add(curieOf(edge));
		}
	}

	/** Returns the typed CURIEs of a record and of each record above it. */
	private upFrom(name: TRecordName): ReadonlySet<string> {
		const from = curieOf(name);
		const known = this.up.get(from);
		if (known !== undefined) return known;
		const up = new Set([from]);
		for (const curie of up) for (const owner of this.above.get(curie) ?? []) up.add(owner);
		this.up.set(from, up);
		return up;
	}

	/** Refuses a write into a held record that the writer doesn't read, where `needsHeld` states that the answer needs what the writer isn't told of the record, whether or not the values match. */
	private refuseUnread(needsHeld: (part: TPart) => TNeedsHeld): void {
		const unread = this.changes.find(({ written: { part }, held, read }) => held !== undefined && !read && !isAnswered(held.level, needsHeld(part)));
		if (unread !== undefined) throw unreadLevelRefused(unread.written.part);
	}

	/** Whether the record a part is of, or one it is part of, is held and written once. */
	private isWrittenOnce(part: TPart): boolean {
		const above = [...this.upFrom(part)].map((curie) => this.changeOf.get(curie));
		return above.some((change) => change?.held !== undefined && this.reads.declarationOf(change.written.part.label)?.writtenOnce === true);
	}

	/** Refuses a write that names a held record by fields that the record doesn't state, which is another record under the id those fields give. */
	private refuseHeldOtherwise(): void {
		// The content fields of a record are in the Bodies it owns, each compared by its digest.
		const contents = Map.groupBy(
			this.changes.filter(({ written: { part }, changed }) => part.contentOf !== undefined && changed.includes(BODY_DIGEST)),
			({ written: { part } }) => curieOf(part.contentOf ?? part),
		);
		for (const { written, held, changed } of this.changes) {
			const { givenBy, ...part } = written.part;
			if (held === undefined || givenBy === undefined) continue;
			const { fields, generated } = givenBy;
			const others = [...changed, ...(contents.get(curieOf(part)) ?? []).flatMap((content) => content.written.part.contentOf?.changed ?? [])];
			const other = generated !== undefined && !held.holds(generated) ? generated.rel : others.find((key) => fields.includes(key));
			if (other !== undefined) throw refusalError(fieldRefusal(other, HELD_OTHERWISE_ISSUE), heldOtherwiseRefusal(part, other));
		}
	}

	/** Refuses a write that changes a held record of a type whose records are written once, or what it owns, or that opens one of them to more readers. */
	private refuseWrittenOnce(): void {
		const refused = new Map<string, string[]>();
		for (const { written, held, changed, opened } of this.changes) {
			const { part } = written;
			const stated = held === undefined ? [] : changed.filter((key) => !UNEDITED_FIELDS.has(key));
			const keys = [...(part.contentOf !== undefined && stated.length > 0 ? part.contentOf.changed : stated), ...(opened ? [LEVEL] : [])];
			if (keys.length === 0) continue;
			for (const curie of this.upFrom(part)) {
				const above = this.changeOf.get(curie);
				if (above?.held === undefined || this.reads.declarationOf(above.written.part.label)?.writtenOnce !== true) continue;
				refused.set(curie, [...(refused.get(curie) ?? []), ...keys]);
			}
		}
		for (const [curie, keys] of refused) {
			const [first, name] = [keys[0], this.changeOf.get(curie)?.written.part];
			if (first !== undefined && name !== undefined) throw refusalError(fieldRefusal(first, WRITTEN_ONCE_ISSUE), writtenOnceRefusal(name, [...new Set(keys)]));
		}
	}

	/** Returns the parts as the store writes them: each stated part and each owner a change reaches, stamped and linked, and then the Revisions the write leaves. `activity` returns the
	 *  record name of the activity in progress. */
	written(activity: () => string): T[] {
		this.refuseUnread((part) => (this.isWrittenOnce(part) ? { fields: true, links: statesLink(part, this.isContent) } : { fields: false, links: false }));
		this.refuseHeldOtherwise();
		this.refuseWrittenOnce();
		const keeping = new Set(
			this.changes.map(({ written: { part } }) => part).flatMap((part) => (this.reads.declarationOf(part.label)?.keepsRevisions === true ? [curieOf(part)] : [])),
		);
		const kept = this.changes.filter(({ written, edited }) => edited && [...this.upFrom(written.part)].some((curie) => keeping.has(curie)));
		const stamped = new Set(kept.flatMap(({ written }) => [...this.upFrom(written.part)]).filter((curie) => keeping.has(curie)));
		const at = kept.length === 0 ? undefined : this.reads.at();
		const revisions = at === undefined ? [] : kept.flatMap(({ written, held }) => (held === undefined ? [] : [this.reads.unheld(revisionOf(written.part, held, at))]));
		const stamp = ({ written }: TChange<T>): T =>
			stamped.has(curieOf(written.part)) ? { ...written, part: { ...written.part, fields: { ...written.part.fields, [UPDATED]: at } } } : written;
		if (copiesRecords()) return [...this.changes.map(stamp), ...revisions];
		const changed = new Set(this.changes.flatMap(({ written, changed: keys }) => (keys.length === 0 ? [] : [...this.upFrom(written.part)])));
		return [
			...this.changes.map((change) => (changed.has(curieOf(change.written.part)) ? this.linked(stamp(change), change.held !== undefined, activity) : stamp(change))),
			...revisions.map((revision) => this.linked(revision, false, activity)),
		];
	}

	/** Returns a changed part with the links to what wrote it. */
	private linked(written: T, held: boolean, activity: () => string): T {
		const { part } = written;
		if (part.label === INFLUENCE_LABEL) return written;
		const reference = !held && statesOnlyId(part);
		// The step that states the links of a record the store doesn't hold isn't the one that creates it, whose write is the record's first.
		const edges = reference ? part.edges.filter(({ rel }) => rel !== LinkRelations.WAS_GENERATED_BY.rel) : part.edges;
		const collection = this.collectionOf(part, held || reference);
		const writers = this.linksActivity(part) ? [activityLink(activity(), held || reference || keepsItsGeneration(part))] : [];
		return { ...written, part: { ...part, edges: [...edges, ...collection, ...writers, ...influenceLinks(part, held)] } };
	}

	/** Returns the edge that places a record the write creates in the first collection that the writer's bound names, and none where the record states one, is a part of another or the bound names
	 *  no collection. A bound that names a collection reads its members, so the caller reads the record it created. */
	// X-DECISION: a record that a step writes after it read a value its call isn't returned takes no such edge, since the record can state the value, as a variable set from a step's result does.
	private collectionOf(part: TPart, held: boolean): TUnitEdge[] {
		if (held || this.above.has(curieOf(part)) || !this.linksActivity(part) || part.edges.some(({ rel }) => placesInCollection(rel))) return [];
		const { records = [], withholds } = this.reads.bound();
		const collection =
			withholds === true ? undefined : records.find(({ label, id }) => !(label === part.label && id === part.id) && this.reads.declarationOf(label)?.collection === true);
		return collection === undefined ? [] : [{ rel: LinkRelations.CONTEXT.rel, ...collection, ...edgeWriteOf({ reference: false, functional: false }) }];
	}

	/** Whether a part takes a link to the activity that writes it, which the record of an activity of this instance and what it owns don't. */
	private linksActivity(part: TPart): boolean {
		return ![...this.upFrom(part)].some((curie) => this.changeOf.get(curie)?.written.part.label === SEQ_PATH_LABEL);
	}
}
