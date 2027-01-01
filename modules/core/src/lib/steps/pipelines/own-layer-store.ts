/**
 * The layer of quads a quad store holds itself, apart from its backing stores: what it holds of a record, the changes a write makes
 * to it, the level each of its quads is held at, and what a read at a level and in an audience reads of it. `QuadStore` extends it
 * with the routing of each named graph to a backing store.
 */
import { openedParts } from "../../records/derivations/audience-writes.js";
import * as z from "zod";
import { heldValue, RecordSchema, recordOf, schemaRecord } from "../../domains/json-text.js";
import { JSON_LD_KEYWORD } from "../../domains/hypermedia.js";
import { matchesQuadPattern, subjectKey, type TQuad, type TQuadPattern } from "../domains/quad-types.js";
import type { IQuadLayer, IQuadStore, TFederatedGraphSource, TStoreLevels } from "../ports.js";
import {
	Access,
	AccessQuery,
	BODY_LABEL,
	isReadable,
	LinkRelations,
	placesInCollection,
	readableBy,
	readsEveryRecord,
	readMoreWidely,
	statedLevel,
	type AccessLevel,
	type AccessQueryLevel,
	type TReadable,
} from "../../domains/resources.js";
import { formsOfBody, keptBodyFields, storedFieldsOf } from "../../records/derivations/bodies.js";
import { heldOutsideAudience, outsideAudience, outsideNamedRecords, widenedInAudience, writesAtEveryLevel, writtenAt } from "../../domains/actions.js";
import { fieldsRead, namedByEdges, requiredReferencesOf, typesNamedBy } from "../../records/derivations/named-records.js";
import { ownedEdges, recordsOfQuads, returnedFields, type THeldRecord, type TReadDeclaration, type TReadDeclarations } from "../../records/derivations/read-records.js";
import { QuadLayer } from "../../records/machines/quad-layer.js";
import { curieOf, NotUnique, recordKey, REFERENCE_MARK, uniqueValuesOf, type TRecordName } from "../../records/domains/unit.js";
import {
	heldContentOf,
	partDeclarationIn,
	restatesHeld,
	statesEdge,
	statesOnlyId,
	wholeFields,
	UNDECLARED_ID_FIELD,
	type THeldContent,
	type TPart,
} from "../../records/derivations/unit-parts.js";
import { readsHeld, unheldWrite } from "../../records/derivations/write-levels.js";
import { contractChangesOf, type TPartChanges } from "../../records/derivations/contract-writes.js";
import { callAssuming, readsHostFields } from "../../domains/capability-context.js";
import type { TBatchCommits } from "../../records/pipelines/write-many.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { composedQuads, readsAssertions, replacedRecords } from "../../records/derivations/assumed-assertions.js";
import { ACCESS_KIND, ACCESS_RING_CAPACITY } from "../../records/domains/access-ring.js";
import { AccessRing } from "../../records/machines/access-ring.js";
import { RecordStore } from "./record-store.js";

/**
 * The backing stores and federated peers that a chain of stores shares by reference. Each store of a scenario and a
 * feature is built with its predecessor's chain, so a registration exists in one place and its removal removes it from
 * every store of the chain at once. A copy per store let a registration outlive its engine: a closed engine's store
 * stayed registered in an earlier copy and the next feature's reads read it.
 */
export type TStoreChain = {
	/** Each named graph's backing store. It holds the store's writes and pattern reads. */
	routing: Map<string, IQuadStore>;
	/** The federated peers, which only getClusteredQuads reads: a peer serves its sample within an access level, and doesn't
	 *  serve a write or a pattern read. */
	federated: Set<TFederatedGraphSource>;
	/** Bounded in-memory ring buffer of recent reads and writes on this store's own layer. */
	accessRing: AccessRing;
	/** Named stores registered on this actuality, keyed by store name. */
	named: Map<string, IQuadStore>;
};

/** A chain of stores without a backing store or a federated peer. The first store of actuality starts one. */
export const newStoreChain = (): TStoreChain => ({ routing: new Map(), federated: new Set(), accessRing: new AccessRing(ACCESS_RING_CAPACITY), named: new Map() });

/** Returns a record of a declared type as a store writes it: the stored fields its schema parsed, apart from the content fields its
 *  Bodies hold, and the edges its topology declares, which the schema doesn't state. */
function declaredRecord(schema: z.ZodType, { surface, contents }: TReadDeclaration, label: string, data: unknown): Record<string, unknown> {
	const edges = Object.entries(recordOf(data, `a ${label} record`)).filter(([field]) => Object.hasOwn(surface.references, field));
	return { ...schemaRecord(storedFieldsOf(schema, contents, label), label, data, true), ...Object.fromEntries(edges) };
}

/** A change of this store's own layer: it removes the quads of a subject that `replaces` selects, and then holds `holds`. */
export type TChange = { namedGraph: string; subject: string; replaces: (held: TQuad) => boolean; holds?: Omit<TQuad, "timestamp"> };

/** Returns the change that holds a quad, after it removes the quads of its subject that `replaces` selects. */
export const holding = (quad: Omit<TQuad, "timestamp">, replaces: (held: TQuad) => boolean): TChange => ({
	namedGraph: quad.namedGraph,
	subject: quad.subject,
	replaces,
	holds: quad,
});

/** Doesn't select a quad, for a change that only adds one. */
const keepsEvery = (): boolean => false;

/** Whether a quad marks its subject as a reference. A read doesn't return it, and a write of the record removes it. */
export const marksReference = (quad: Pick<TQuad, "predicate">): boolean => quad.predicate === REFERENCE_MARK;

export abstract class OwnLayerStore extends RecordStore {
	protected readonly quads: IQuadLayer;

	constructor(
		protected readonly chain: TStoreChain,
		protected readonly levels?: TStoreLevels,
		protected readonly declarations?: () => TReadDeclarations,
		layer?: IQuadLayer,
	) {
		super();
		this.quads = layer === undefined ? new QuadLayer() : layer;
	}

	/** The field that identifies a record of a type: the one its declaration states, or `id` for a type it doesn't declare. */
	idField(label: string): string {
		const declared = this.declarations?.().of(label)?.id;
		return declared === undefined ? UNDECLARED_ID_FIELD : declared;
	}

	/** The levels of the call, since a store that classifies what it writes attributes it to its writer. */
	protected writing(): TStoreLevels | undefined {
		return this.levels;
	}

	protected accesses(): AccessRing {
		return this.chain.accessRing;
	}

	/** What a write reads of a type's declaration: its id field, its schema's fields and its edges, or the id field alone for a type
	 *  the store's declarations don't name. */
	protected readonly partDeclaration = (label: string) => (this.declarations === undefined ? undefined : partDeclarationIn(this.declarations(), label));

	/** Returns the fields that name records and that a type's schema requires, which a read leaves out where its caller doesn't read the record they name. */
	readonly requiredReferences = (label: string): readonly string[] => requiredReferencesOf(this.partDeclaration(label));

	/** What this store's own layer holds of a part's record, or undefined where it holds neither the record nor a reference to it. */
	protected heldContent(part: TPart): THeldContent | undefined {
		return heldContentOf(part, [...this.quads.ofSubject(part.label, part.id)]);
	}

	/** Returns the fields and relations a part changes in this store's own layer (`changedKeys`), as a step's contract states them. */
	protected partChanges(part: TPart): TPartChanges {
		const held = this.heldContent(part);
		return contractChangesOf(part, this.idField(part.label), this.partDeclaration, held, this.readsLevel(part.label, held?.level));
	}

	/** Whether a part states nothing this store's own layer doesn't hold of its record. */
	protected restatesHeld(part: TPart): boolean {
		return restatesHeld(part, [...this.quads.ofSubject(part.label, part.id)], this.idField(part.label));
	}

	/** Whether the caller reads a record of the type `label` that this store holds at `level`. A record it doesn't hold leaves nothing to read of, and a store without levels bounds no caller. */
	protected readsLevel(label: string, level: AccessLevel | undefined): boolean {
		return this.levels === undefined || level === undefined || readsHeld(this.levels.writeBound(), label, level);
	}

	/** Returns the level of the record `name` that this store's own layer holds, or undefined where it doesn't hold the record. */
	protected heldLevelOf({ label, id }: TRecordName): AccessLevel | undefined {
		const [held] = this.quads.ofSubject(label, id);
		return held?.accessLevel;
	}

	/** Returns a Body part as it writes over the Body this store's own layer holds: it keeps each held form the part doesn't state.
	 *  A write of one form of a Body of several then keeps the others. Any other part is returned as it is. */
	protected keepingForms(part: TPart): TPart {
		if (part.label !== BODY_LABEL || !this.holds(part)) return part;
		const held = Object.fromEntries([...this.quads.ofSubject(part.label, part.id)].filter((q) => !q.objectType).map((q) => [q.predicate, q.object]));
		return { ...part, fields: { ...keptBodyFields(part.fields, formsOfBody(held), `Body "${part.id}"`), accessLevel: part.fields.accessLevel } };
	}

	/** Refuses the changes where they give the record `name` names the values of a set of properties its type declares unique,
	 *  which another record of the type in this store's own layer holds. */
	protected assertUnique(name: TRecordName, changes: readonly TChange[]): void {
		const sets = this.declarations?.().of(name.label)?.unique;
		for (const fields of sets === undefined ? [] : sets) {
			const values = uniqueValuesOf(fields, (field) => this.valueAfter(name, changes, field));
			if (values === undefined) continue;
			const [first] = fields;
			const holds = (subject: string) => subject !== name.id && fields.every((field) => this.propertyQuad({ label: name.label, id: subject }, field)?.object === values[field]);
			const held = this.quads.candidates({ namedGraph: name.label, predicate: first });
			if ([...held].some((q) => q.namedGraph === name.label && q.predicate === first && holds(q.subject))) throw new NotUnique(name, values);
		}
	}

	/** Returns the value of a property of the record `name` names once `changes` are applied, or undefined where it doesn't hold one. */
	private valueAfter(name: TRecordName, changes: readonly TChange[], field: string): unknown {
		const own = changes.filter(({ namedGraph, subject }) => namedGraph === name.label && subject === name.id);
		const written = own.flatMap(({ holds }) => (holds?.predicate === field && !holds.objectType ? [holds] : [])).at(-1);
		if (written !== undefined) return written.object;
		const held = this.propertyQuad(name, field);
		return held === undefined || own.some(({ replaces }) => replaces(held)) ? undefined : held.object;
	}

	/** Returns the quad of a property of the record `name` names in this store's own layer, or undefined where it doesn't hold one. */
	protected propertyQuad({ label, id }: TRecordName, field: string): TQuad | undefined {
		return [...this.quads.ofSubject(label, id)].find((q) => q.predicate === field && !q.objectType);
	}

	/** Returns whether this store's own layer holds the record `name` names: a field of it that `seen` accepts, other than the mark of a
	 *  reference. A read passes what its caller reads as `seen`. A subject of which the layer holds only edges, or a reference's mark, isn't a
	 *  record a write reads. */
	protected holds({ label, id }: TRecordName, seen: (q: TQuad) => boolean = () => true): boolean {
		return [...this.quads.ofSubject(label, id)].some((q) => q.objectType === undefined && !marksReference(q) && seen(q));
	}

	/** Runs `fn` in one transaction of this store's layer where the layer has transactions, so another process that writes the layer's
	 *  file reads none of its changes before they are all made, and writes nothing between its reads and its writes. */
	protected atomically<T>(fn: () => T): T {
		return this.quads.transact === undefined ? fn() : this.quads.transact(fn);
	}

	/** How a batch commits to this store's own layer, or undefined where the layer doesn't block its process in transactions. */
	protected batchCommits(): TBatchCommits | undefined {
		const pause = this.quads.pausing?.();
		return this.quads.transact === undefined || pause === undefined ? undefined : { transact: (fn) => this.atomically(fn), pause };
	}

	/** Removes `quads` from this store's own layer in one transaction of the layer (`atomically`). */
	protected removeQuads(quads: readonly TQuad[]): void {
		this.atomically(() => {
			for (const quad of quads) this.quads.delete(quad);
		});
	}

	/** Applies changes in order in one transaction of the layer (`atomically`). */
	protected apply(changes: readonly TChange[]): void {
		const timestamp = Date.now();
		const run = () => {
			const recorded = new Set<string>();
			for (const { namedGraph, subject, replaces, holds } of changes) {
				this.quads.removeWhere(this.quads.ofSubject(namedGraph, subject), replaces);
				if (holds !== undefined) {
					this.quads.add({ ...holds, timestamp });
					const key = recordKey({ label: namedGraph, id: subject });
					if (!recorded.has(key)) {
						recorded.add(key);
						this.chain.accessRing.record({ kind: ACCESS_KIND.write, label: namedGraph, id: subject, accessLevel: holds.accessLevel, at: timestamp });
					}
				}
			}
		};
		this.atomically(run);
	}

	/** Returns the changes one part's record and edges make in this store's own layer: the record whole where the layer doesn't
	 *  hold it, or else each field it states. Throws for a record its type refuses. */
	protected changesOf(part: TPart, held: boolean): TChange[] {
		const { label, id } = part;
		const { accessLevel } = part.fields;
		const records = held ? this.fieldChanges(part) : statesOnlyId(part) ? this.referenceChanges(part) : this.recordChanges(part);
		// A record's quads are held at one level, so a read at a level reads the record whole. A part that moves a held record to
		// another level moves each quad of the record, and the part's own changes then replace the quads they write.
		const moved =
			held && accessLevel !== this.heldLevelOf(part)
				? [...this.quads.ofSubject(label, id)].map(({ timestamp: _timestamp, ...q }) =>
						holding({ ...q, accessLevel }, (h) => h.predicate === q.predicate && h.object === q.object && h.objectType === q.objectType),
					)
				: [];
		const edges = part.edges.map(({ rel, label: toLabel, id: toId, replaces }): TChange => {
			// objectType states the target's type, so the quad reads back as an edge rather than a literal property.
			const quad = { subject: id, predicate: rel, object: toId, namedGraph: label, objectType: toLabel, accessLevel };
			// An edge replaces edges alone: an edge field holds its target's id as a field beside the edge.
			return holding(quad, (q) => q.objectType !== undefined && q.predicate === rel && (q.object === toId || (replaces && !statesEdge(part, q))));
		});
		const removed = (part.removes ?? []).map((rel): TChange => ({ namedGraph: label, subject: id, replaces: (q) => q.objectType !== undefined && q.predicate === rel }));
		const dropped = (part.drops ?? []).map((edge): TChange => ({ namedGraph: label, subject: id, replaces: (q) => statesEdge({ edges: [edge] }, q) }));
		return [...moved, ...records, ...removed, ...dropped, ...edges];
	}

	/** Returns the change that writes a reference in place of a record this store's own layer doesn't hold: the reference's mark at the
	 *  part's level. A reference the layer holds at a level as wide stays as it is, so a reference is held at the widest level a write of it states. */
	private referenceChanges({ label, id, fields }: TPart): TChange[] {
		const held = [...this.quads.ofSubject(label, id)].find(marksReference);
		if (held !== undefined && !readMoreWidely(fields.accessLevel, statedLevel(held.accessLevel))) return [];
		return [holding({ subject: id, predicate: REFERENCE_MARK, object: true, namedGraph: label, accessLevel: fields.accessLevel }, marksReference)];
	}

	/**
	 * Returns the changes of a record this store's own layer doesn't hold. A write of a record the layer holds a reference of replaces
	 * the reference's mark, so each edge that reached the reference reaches the record. A record states its level, and each of its quads is held at
	 * that level. A type that declares its schema writes the fields its schema parsed and the edges its topology declares; a type a
	 * store holds without a declaration, such as a test's own, is a record of fields. A null states a field the record doesn't hold.
	 */
	private recordChanges(part: TPart): TChange[] {
		const { label, id } = part;
		const { accessLevel } = part.fields;
		const held = Object.fromEntries(Object.entries(wholeFields(part, this.idField(label))).filter(([, value]) => value !== null));
		const declaration = this.declarations?.().of(label);
		const validated = declaration?.schema === undefined ? RecordSchema.parse(held) : declaredRecord(declaration.schema, declaration, label, held);
		const replaced: TChange = { namedGraph: label, subject: id, replaces: marksReference };
		return [
			replaced,
			...Object.entries(validated)
				.filter(([, value]) => value !== undefined && value !== null)
				.map(([predicate, object]) => holding({ subject: id, predicate, object: heldValue(object), namedGraph: label, accessLevel }, keepsEvery)),
		];
	}

	/** Returns the changes of the fields of a held record: a value replaces the field, and a null removes it. Each field is held at the
	 *  part's level. The record that a write of a declared type leaves fits its type, as a record written whole does. */
	private fieldChanges(part: TPart): TChange[] {
		const { label, id, fields } = part;
		const declaration = this.declarations?.().of(label);
		const declared = this.partDeclaration(label)?.fields;
		// The level a type's schema doesn't declare as a field is the level of the quads alone, as a whole record's is.
		const stated = Object.entries(fields).filter(([field, value]) => value !== undefined && (field !== LinkRelations.ACCESS_LEVEL.rel || declared?.has(field) !== false));
		if (declaration?.schema !== undefined) {
			// A JSON-LD keyword, such as the `@id` a page holds a served record by, isn't a field of the type.
			const left = Object.entries({ ...this.heldContent(part)?.fields, ...Object.fromEntries(stated) }).filter(
				([field, value]) => !field.startsWith(JSON_LD_KEYWORD) && value !== null,
			);
			declaredRecord(declaration.schema, declaration, label, Object.fromEntries(left));
		}
		return stated.map(([predicate, object]): TChange => {
			// A field replaces the field alone, and an edge the part writes beside it replaces the edges of its relation.
			const replaces = (q: TQuad): boolean => q.predicate === predicate && q.objectType === undefined;
			if (object === null) return { namedGraph: label, subject: id, replaces };
			return holding({ subject: id, predicate, object: heldValue(object), namedGraph: label, accessLevel: fields.accessLevel }, replaces);
		});
	}

	/** Whether a read that states the level `stated` returns a quad this store holds, by the rule of every store (`readableBy`). What it returns serves one read. */
	protected seen(stated: AccessQueryLevel): (q: TQuad) => boolean {
		const read = this.seenAtLevel(stated);
		const returned = returnedFields(this.declarations?.(), readsHostFields());
		// An edge names the record it reaches, so a read leaves out an edge to a record this layer holds and the caller doesn't read, whatever level it states.
		const [every, within] = [readsEveryRecord(this.readable(AccessQuery.all)), this.seenAtLevel(AccessQuery.all)];
		// Many edges reach one record, and the layer doesn't change within a read, so what a read finds of a target serves each edge to it.
		const targets = new Map<string, boolean>();
		const readsTarget = (target: TRecordName): boolean => {
			const key = recordKey(target);
			const found = targets.get(key);
			if (found !== undefined) return found;
			const reads = this.readsHeld(target, within);
			targets.set(key, reads);
			return reads;
		};
		const names = ({ objectType, object }: TQuad) => every || objectType === undefined || readsTarget({ label: objectType, id: String(object) });
		// A reference's mark isn't a fact of a record, so a read doesn't return it.
		return (q) => !marksReference(q) && returned(q.namedGraph, q.predicate) && read(q) && names(q);
	}

	/** Whether a read that returns the quads `within` accepts returns the record `name` names, or this layer doesn't hold it. */
	private readsHeld({ label, id }: TRecordName, within: (q: TQuad) => boolean): boolean {
		for (const held of this.quads.ofSubject(label, id)) if (!marksReference(held) && !within(held)) return false;
		return true;
	}

	/** The records a read that states the level `stated` returns to the caller in progress. A store without levels doesn't bound its reader. */
	protected readable(stated: AccessQueryLevel): TReadable {
		return readableBy(this.levels === undefined ? { ceiling: undefined } : this.levels.bound(), stated);
	}

	/** Whether a read that states the level `stated` returns a quad, by the level and the type of its record. */
	private seenAtLevel(stated: AccessQueryLevel): (q: TQuad) => boolean {
		const readable = this.readable(stated);
		// A read reads the audience's records at the first confidential record it checks, so a read of unrestricted records skips them.
		let members: Set<string> | undefined;
		const posted = (q: TQuad) => {
			const audience = readable.confined?.audience;
			if (members === undefined) members = audience === undefined ? new Set() : this.audienceMembers(audience);
			return members.has(subjectKey(q));
		};
		let named: Set<string> | undefined;
		const isNamed = (q: TQuad) => {
			named = named === undefined ? this.coveredBy(readable.confined?.records ?? []) : named;
			return named.has(subjectKey(q));
		};
		return (q) =>
			isReadable(
				readable,
				{ level: q.accessLevel, label: q.namedGraph },
				() => posted(q),
				() => isNamed(q),
			);
	}

	/** The records this store's own layer holds that are posted in `audience`, by their type and id: each record whose audience edge
	 *  reaches it, and each record those own, transitively, as a Note owns its Body. */
	private audienceMembers(audience: string): Set<string> {
		return this.postedIn((target) => target === audience);
	}

	/** Refuses a unit that opens a confidential record of an audience: a part held at confidential that states disclosed or unrestricted, where an
	 *  audience holds its record. */
	protected assertOpensOutsideAudiences(parts: readonly { part: TPart; held: boolean }[]): void {
		const opened = openedParts(parts, ({ part, held }) => (held ? this.heldLevelOf(part) : undefined));
		if (opened.length === 0) return;
		const posted = this.postedIn(() => true);
		const inAudience = opened.find(({ held: { part } }) => posted.has(recordKey(part)));
		if (inAudience !== undefined) throw new Error(widenedInAudience(inAudience.held.part.label, inAudience.held.part.id, inAudience.level));
	}

	/** The records this store's own layer holds that are posted in an audience `posted` admits, by their type and id: each record
	 *  whose audience edge reaches such an audience, and each record those own, transitively. */
	private postedIn(posted: (audience: string) => boolean): Set<string> {
		const reaching = [...this.quads.candidates({ predicate: LinkRelations.AUDIENCE.rel })].filter((q) => posted(String(q.object)));
		return this.ownedClosureOf(reaching.map((q) => ({ label: q.namedGraph, id: q.subject })));
	}

	/** The records that a bound which names `names` covers in this store's own layer, by their type and id: each of them, what it owns, and each record that states one of them as the collection
	 *  it is in, with what that owns, transitively. */
	private coveredBy(names: readonly TRecordName[]): Set<string> {
		return this.ownedClosureOf(names, (name) =>
			[...this.quads.edgesTo(name)].flatMap(({ namedGraph, subject, predicate }) => (placesInCollection(predicate) ? [{ label: namedGraph, id: subject }] : [])),
		);
	}

	/** The records `names` and each record that this store's own layer holds as one that they own, transitively, by their type and id, with those that
	 *  `membersOf` returns for each. */
	private ownedClosureOf(names: readonly TRecordName[], membersOf: (name: TRecordName) => readonly TRecordName[] = () => []): Set<string> {
		const members = new Set<string>();
		const pending = [...names];
		for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
			const key = recordKey(next);
			if (members.has(key)) continue;
			members.add(key);
			pending.push(...membersOf(next));
			const owning = this.declarations === undefined ? [] : ownedEdges(this.declarations(), next.label);
			for (const q of this.quads.ofSubject(next.label, next.id))
				if (q.objectType !== undefined && owning.includes(q.predicate)) pending.push({ label: String(q.objectType), id: String(q.object) });
		}
		return members;
	}

	/** Refuses the removal of a quad the caller may not write at, or of a record outside the caller's audience. Removing a fact
	 *  is written into its subject, as adding one is. */
	protected removable(quads: TQuad[]): TQuad[] {
		this.assertWritesInAudience(quads.map((q) => ({ label: q.namedGraph, id: q.subject })));
		return this.removableAtLevels(quads);
	}

	/** Refuses the removal of a quad at a level that the caller doesn't write. */
	protected removableAtLevels(quads: TQuad[]): TQuad[] {
		const bound = this.levels?.writeBound();
		if (bound && !writesAtEveryLevel(bound)) for (const q of quads) writtenAt(q.accessLevel, undefined, bound);
		return quads;
	}

	/** Refuses a write into a record of this layer outside the caller's audience. A caller confined to an audience writes that
	 *  audience's records and records outside every other audience. A record that this layer doesn't hold yet is new, and the write
	 *  proceeds. */
	protected assertWritesInAudience(names: readonly TRecordName[]): void {
		const { audience, records } = { ...this.levels?.writeBound() };
		if (records !== undefined) this.assertWritesNamed(names, records);
		if (audience === undefined) return;
		const outside = this.firstOutside(names, audience);
		if (outside !== undefined) throw unheldWrite(outside, outsideAudience(outside.label, outside.id, audience));
	}

	/** Refuses a write into a confidential record of this layer that `records` don't name and none of them owns. A record that this layer doesn't hold yet is new, and the write proceeds. */
	// X-DECISION: a caller whose bound names records doesn't read another confidential record, so it doesn't change one either: a merge would state fields beside those it can't read. The
	// refusal reads as the refusal of a record the store doesn't hold, so it doesn't state that the record exists.
	protected assertWritesNamed(names: readonly TRecordName[], records: readonly TRecordName[]): void {
		const held = names.filter((name) => this.holdsPrivate(name.label, name.id));
		if (held.length === 0) return;
		const named = this.coveredBy(records);
		const outside = held.find((name) => !named.has(recordKey(name)));
		if (outside !== undefined) throw unheldWrite(outside, outsideNamedRecords(outside.label, outside.id, records));
	}

	/** Returns the first of `names` outside `audience`, or undefined where each is in it: a confidential record of this layer that
	 *  `audience` doesn't hold, or a record of this layer that another audience holds, at any level. */
	private firstOutside(names: readonly TRecordName[], audience: string): TRecordName | undefined {
		const distinct = new Map(names.map((name) => [recordKey(name), name]));
		let members: Set<string> | undefined;
		let others: Set<string> | undefined;
		for (const [key, name] of distinct) {
			others = others === undefined ? this.postedIn((target) => target !== audience) : others;
			if (others.has(key)) return name;
			if (!this.holdsPrivate(name.label, name.id)) continue;
			members = members === undefined ? this.audienceMembers(audience) : members;
			if (!members.has(key)) return name;
		}
		return undefined;
	}

	/** Refuses a confined removal of `name` where a confidential record of this layer outside `audience` holds an edge to it, other than the records
	 *  `withIt` that the removal takes with it. The refusal doesn't name that record, because the caller doesn't read it. */
	protected assertHoldersInAudience(name: TRecordName, audience: string, withIt: readonly TRecordName[]): void {
		const taken = new Set(withIt.map(recordKey));
		const holders = [...this.quads.edgesTo(name)].map(({ namedGraph, subject }): TRecordName => ({ label: namedGraph, id: subject }));
		const outside = this.firstOutside(
			holders.filter((holder) => !taken.has(recordKey(holder))),
			audience,
		);
		if (outside !== undefined) throw new Error(heldOutsideAudience(name.label, name.id, audience));
	}

	/** Whether an edge `rel` of a record of `label` owns its target, as the type declares it. */
	protected readonly ownsEdge = (label: string, rel: string): boolean => this.declarations?.().of(label)?.edges[rel]?.owns === true;

	/** Whether this store's own layer holds a confidential quad of the record `label` `id`. */
	private holdsPrivate(label: string, id: string): boolean {
		for (const q of this.quads.ofSubject(label, id)) if (q.accessLevel === Access.confidential) return true;
		return false;
	}

	/** Returns the quads of this store's own layer that a read of `pattern` returns to the call: those it sees, as its caller reads them. */
	protected localQuery(pattern: TQuadPattern): Promise<TQuad[]> {
		return this.asRead(this.seenQuads(pattern));
	}

	/** Returns those of `names` that another store holds a record of and the call doesn't read there, by their typed CURIEs. */
	protected abstract unreadElsewhere(names: readonly TRecordName[]): Promise<ReadonlySet<string>>;

	/** Returns `records` of this store's own layer, each with the edges the call sees, as its caller reads them: without an edge to a record that another store holds
	 *  and the caller doesn't read there, and with the ids the edges it keeps name (`fieldsRead`). */
	protected async recordsRead(records: readonly THeldRecord[]): Promise<THeldRecord[]> {
		const readable = this.readable(AccessQuery.all);
		if (readsEveryRecord(readable)) return [...records];
		const unread = await this.unreadElsewhere(records.flatMap(({ edges }) => edges));
		return records.map((record) => {
			const edges = record.edges.filter((edge) => !unread.has(curieOf(edge)));
			return { ...record, edges, fields: fieldsRead(readable, record.fields, this.partDeclaration(record.label), namedByEdges(edges)) };
		});
	}

	/** Returns `quads`, each of which the call sees, as its caller reads them: a quad that names a record, which an edge does and a field that holds ids, states what
	 *  `recordsRead` returns of its subject. */
	protected async asRead(quads: readonly TQuad[]): Promise<TQuad[]> {
		if (readsEveryRecord(this.readable(AccessQuery.all))) return [...quads];
		const seen = this.seen(AccessQuery.all);
		const names = ({ objectType, namedGraph, predicate }: TQuad) => objectType !== undefined || typesNamedBy(this.declarations?.().of(namedGraph), predicate).length > 0;
		const subjects = new Map(quads.filter(names).map((quad) => [subjectKey(quad), quad]));
		const held = [...subjects.values()].flatMap(({ namedGraph, subject }) => [...this.quads.ofSubject(namedGraph, subject)].filter(seen));
		const records = new Map((await this.recordsRead(recordsOfQuads(held))).map((record) => [recordKey(record), record]));
		return quads.flatMap((quad) => {
			if (!names(quad)) return [quad];
			const record = records.get(subjectKey(quad));
			if (quad.objectType !== undefined)
				return record?.edges.some(({ rel, label, id }) => rel === quad.predicate && label === quad.objectType && id === String(quad.object)) === true ? [quad] : [];
			const object = record?.fields[quad.predicate];
			return object === undefined ? [] : [{ ...quad, object }];
		});
	}

	/** Returns the quads of this store's own layer that match `pattern` and that the call sees, each as the layer holds it. Under `assuming`, the read of EARL assertions
	 *  composes the call's assertion set (`composedQuads`). */
	protected seenQuads(pattern: TQuadPattern): TQuad[] {
		const seen = this.seen(AccessQuery.all);
		const matched = (at: TQuadPattern) => [...this.quads.candidates(at)].filter((q) => matchesQuadPattern(q, at) && seen(q));
		const held = matched(pattern);
		const assumed = callAssuming();
		if (assumed === undefined || !readsAssertions(pattern)) return held;
		const replaced = replacedRecords(assumed, matched, (id) => [...this.quads.ofSubject(EARL_LABEL.assertion, id)].filter(seen));
		return composedQuads(held, pattern, assumed, replaced);
	}
}
