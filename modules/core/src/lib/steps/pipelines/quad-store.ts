/**
 * The in-memory store of quads, which routes each named graph to a backing store where one is registered for it. A write
 * reaches the store that holds its named graph, and a read merges this store's own layer with every backing store's.
 *
 * It holds actuality in one process, a report's records and a test's records. Its own layer is indexed by graph, by
 * subject and by predicate, so a write, a read of a subject and a read of a predicate read only those quads. A read of
 * a type's records reads every quad of that type and then narrows, so a limit bounds the result rather than the work. A
 * store with a query engine behind it reads the same records from an index, and actuality too large to hold in memory
 * reads its records through such a store.
 */
import { audienceWrites, openedParts } from "../../records/derivations/audience-writes.js";
import * as z from "zod";
import { unwrapToShape } from "../../domains/zod-unwrap.js";
import { heldValue, RecordSchema, recordOf, schemaRecord } from "../../domains/json-text.js";
import { itemAt } from "../../domains/item-at.js";
import { JSON_LD_KEYWORD } from "../../domains/hypermedia.js";
import {
	SHARED_GRAPH,
	assertRegisteredSchema,
	matchesQuadPattern,
	typedRecord,
	type TCluster,
	type TClusteredQuads,
	type TClusteredQuadsOpts,
	type TDensityQuery,
	type TDensityResult,
	type TDistinctValues,
	type TGraphQuery,
	type TQuad,
	type TQuadPattern,
	type TRecordsPage,
	type TRecordType,
} from "../domains/quad-types.js";
import type { IQuadLayer, IQuadStore, TFederatedGraphSource, TStoreLevels } from "../ports.js";
import { Access, AccessLevelSchema, AccessQuery, BODY_LABEL, HELD_BY, LinkRelations, withinAccess, type AccessLevel, type AccessQueryLevel } from "../../domains/resources.js";
import { formsOfBody, keptBodyFields, storedFieldsOf } from "../../records/derivations/bodies.js";
import { withBodies, withOwnerLevels } from "../../records/derivations/unit-bodies.js";
import { anchorWrites, assertAnchorsCurrent, heldDigestIn } from "../../records/pipelines/anchor-digests.js";
import { heldOutsideAudience, outsideAudience, seenAt, visibleInAudience, widenedInAudience, writesAtEveryLevel, writtenAt } from "../../domains/actions.js";
import {
	distinctOf,
	offeredLinksOf,
	ownedEdges,
	readFromRecords,
	recordsOfQuads,
	type THeldRecord,
	type TReadDeclaration,
	type TReadDeclarations,
} from "../../records/derivations/read-records.js";
import { quadsOfRead, readUpTo, type TRecordReader } from "../../records/pipelines/record-reads.js";
import { densityOverQuadStore } from "../../records/pipelines/record-density.js";
import { QuadLayer } from "../../records/machines/quad-layer.js";
import { sliceQuadsPerType } from "../derivations/quad-sample.js";
import { HYPERMEDIA } from "../../domains/protocol.js";
import {
	curieOf,
	NODE_KEY,
	NotUnique,
	takenValues,
	uniqueValuesOf,
	WRITE_VERB,
	type TNode,
	type TReadVersion,
	type TRecordName,
	type TRemoval,
	type TUnitWrite,
	type TUnitRemoved,
	type TUnitWritten,
	type TWriteVerb,
	unitRefusal,
} from "../../records/domains/unit.js";
import { removeEach, writeRouted, type TRoutedUnit } from "../../records/pipelines/write-many.js";
import { errorDetail } from "../../domains/util.js";
import { EDGE_TARGET, edgeWriteOf } from "../../records/derivations/edge-declarations.js";
import {
	changedFields,
	nodeOf,
	partDeclarationOf,
	statesOnlyId,
	unitParts,
	wholeFields,
	UNDECLARED_ID_FIELD,
	type TPart,
	type TUnitEdge,
	type TUnitParts,
} from "../../records/derivations/unit-parts.js";
import { RecordVersions } from "../../records/pipelines/record-versions.js";
import { assertWritesWithin } from "../../records/pipelines/step-writes.js";
import { contractChangesOf, type TPartChanges } from "../../records/derivations/contract-writes.js";
import { withProvenance, type TProvenance } from "../../records/derivations/provenance.js";
import { editedParts } from "../../records/derivations/record-edits.js";
import { callWriteLevel } from "../../domains/capability-context.js";
import {
	ACCESS_KIND,
	ACCESS_RING_CAPACITY,
	ACCESS_SCOPE,
	STORE_ACCESS_FIELD,
	STORE_ACCESS_LABEL,
	type TAccessEntry,
	type TAccessScope,
	type TRecentAccessOpts,
} from "../../records/domains/access-ring.js";
import { AccessRing } from "../../records/machines/access-ring.js";

/**
 * The backing stores and federated peers that a chain of stores shares by reference. Each store of a scenario and a
 * feature is built with its predecessor's chain, so a registration exists in one place and its removal removes it from
 * every store of the chain at once. A copy per store let a registration outlive its engine: a closed engine's store
 * stayed registered in an earlier copy and the next feature's reads read it.
 */
type TStoreChain = {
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

/** Throws where a fact a write sets on a record of a declared type isn't a field its schema parses or an edge its topology
 *  declares, so a fact set alone fits the type as a whole record's write does. */
function declaredField(schema: z.ZodType, { surface }: TReadDeclaration, { namedGraph, predicate, object }: Omit<TQuad, "timestamp">): void {
	// A JSON-LD keyword, such as the `@id` a page holds a served record by, isn't a field of the type.
	if (predicate in surface.references || predicate.startsWith(JSON_LD_KEYWORD)) return;
	const field = fieldSchemaOf(schema, predicate);
	if (field === undefined)
		throw new Error(`${namedGraph} doesn't declare the field ${predicate}, so a ${namedGraph} record doesn't hold it. Declare the field in the type's schema.`);
	schemaRecord(field, namedGraph, { [predicate]: object }, true);
}

/** Each type's schema of one field, by the type's schema and the field, built once: a write of a fact parses it through it. */
const fieldSchemas = new WeakMap<z.ZodType, Map<string, z.ZodType | undefined>>();

/** The schema that parses one field of a type's schema, or undefined where the type doesn't declare the field. */
function fieldSchemaOf(schema: z.ZodType, predicate: string): z.ZodType | undefined {
	let fields = fieldSchemas.get(schema);
	if (fields === undefined) {
		fields = new Map();
		fieldSchemas.set(schema, fields);
	}
	if (!fields.has(predicate)) {
		const field = unwrapToShape(schema)?.[predicate];
		fields.set(predicate, field === undefined ? undefined : z.object({ [predicate]: field }));
	}
	return fields.get(predicate);
}

/** Returns a record of a declared type as a store writes it: the stored fields its schema parsed, apart from the content fields its
 *  Bodies hold, and the edges its topology declares, which the schema doesn't state. */
function declaredRecord(schema: z.ZodType, { surface, contents }: TReadDeclaration, label: string, data: unknown): Record<string, unknown> {
	const edges = Object.entries(recordOf(data, `a ${label} record`)).filter(([field]) => field in surface.references);
	return { ...schemaRecord(storedFieldsOf(schema, contents, label), label, data, true), ...Object.fromEntries(edges) };
}

/** Returns a record a read returns with the links of the calls its type offers, under `_links`, as a store that writes records
 *  attaches them. A reference, which doesn't hold the record's id field, doesn't offer a call. */
function withOfferedLinks(vertex: Record<string, unknown>, declarations: TReadDeclarations): Record<string, unknown> {
	const declaration = declarations.of(String(vertex[NODE_KEY.type]));
	const id = declaration === undefined ? undefined : vertex[declaration.id];
	if (declaration?.links === undefined || id === undefined) return vertex;
	const links = offeredLinksOf(declaration.links, id, vertex);
	return Object.keys(links).length === 0 ? vertex : { ...vertex, [HYPERMEDIA.LINKS]: links };
}

/** A change of this store's own layer: it removes the quads of a subject that `replaces` selects, and then holds `holds`. */
type TChange = { namedGraph: string; subject: string; replaces: (held: TQuad) => boolean; holds?: Omit<TQuad, "timestamp"> };

/** Returns the change that holds a quad, after it removes the quads of its subject that `replaces` selects. */
const holding = (quad: Omit<TQuad, "timestamp">, replaces: (held: TQuad) => boolean): TChange => ({ namedGraph: quad.namedGraph, subject: quad.subject, replaces, holds: quad });

/** Refuses a unit whose record holds an edge to a record the store doesn't hold, where the edge isn't declared a reference. */
function unheldTarget(record: TRecordName, edge: TUnitEdge): never {
	throw new Error(
		`${record.label} "${record.id}" holds an edge ${edge.rel} to ${curieOf(edge)}, which the store doesn't hold. Write the target first, or declare the edge a reference`,
	);
}

/** Doesn't select a quad, for a change that only adds one. */
const keepsEvery = (): boolean => false;

/** The key of a record of type `label` and id `id` among the records a read reaches, which a type and an id name together. */
const subjectKey = (label: string, id: string): string => JSON.stringify([label, id]);

/** Returns `quad` as the part of a unit that writes it: its subject, and its edge where the quad states one. */
const quadPart = (quad: TQuad): TPart => ({
	label: quad.namedGraph,
	id: quad.subject,
	fields: {},
	edges:
		quad.objectType === undefined ? [] : [{ rel: quad.predicate, label: String(quad.objectType), id: String(quad.object), ...edgeWriteOf({ reference: true, functional: false }) }],
});

export class QuadStore implements IQuadStore {
	private readonly quads: IQuadLayer;
	private readonly versions = new RecordVersions();

	/**
	 * `chain` holds the backing stores and peers this store shares with its chain. `levels` classifies what this store writes
	 * and bounds what it reads for the call in progress; a store without levels holds a copy of what a site served, which
	 * was bounded where it was served, and doesn't classify a record. `declarations` returns the declarations of the types
	 * this store's own layer reads; a store without them doesn't read its layer by type. `derived` reads the records core
	 * derives from the declarations: each type whose declaration states `heldBy: declarations`.
	 */
	constructor(
		private readonly chain: TStoreChain,
		private readonly levels?: TStoreLevels,
		private readonly declarations?: () => TReadDeclarations,
		private readonly derived?: TRecordReader,
		layer?: IQuadLayer,
	) {
		this.quads = layer === undefined ? new QuadLayer() : layer;
	}

	/** Returns the reader of derived records where core derives a type's records from the declarations and this store holds
	 *  that reader. A store without the reader holds the records it was given, as a page holds a copy of what a site served. */
	private derivedReaderOf(label: string): TRecordReader | undefined {
		return this.derived && this.declarations?.().of(label)?.heldBy === HELD_BY.declarations ? this.derived : undefined;
	}

	/** Throws for a write of a type whose records this store derives from the declarations. */
	private refuseDerived(label: string): void {
		if (this.derivedReaderOf(label))
			throw new Error(`${label} records are derived from the declarations, so a write of a ${label} record is rejected. Change the declaration of the type it describes.`);
	}

	/** Returns what reads a type's records: the reader of derived records, or the backing store registered for it. */
	private readerOf(label: string): TRecordReader | undefined {
		return this.derivedReaderOf(label) ?? this.storeFor(label);
	}

	/** The field that identifies a record of a type: the one its declaration states, or `id` for a type it doesn't declare. */
	private idFieldOf(label: string): string {
		const declared = this.declarations?.().of(label)?.id;
		return declared === undefined ? UNDECLARED_ID_FIELD : declared;
	}

	/** The named graphs of the quads this store's own layer holds. A backing store's graphs aren't read. */
	ownGraphs(): string[] {
		return this.quads.graphs();
	}

	/** The chain this store shares. The next store of the chain is built with it. */
	storeChain(): TStoreChain {
		return this.chain;
	}

	/** Merges a federated peer's clustered reads into this store's graph view. `unfederate` reverses it. */
	federate(source: TFederatedGraphSource): void {
		for (const f of this.chain.federated) {
			if (f.site === source.site) throw new Error(`a source for site ${source.site} is already federated; unfederate it before federating another`);
		}
		this.chain.federated.add(source);
	}

	unfederate(source: TFederatedGraphSource): void {
		this.chain.federated.delete(source);
	}

	/**
	 * Removes every connection to another instance: each federated peer and each remote backing store. A connection lasts
	 * as long as its peer, so a peer torn down as a feature ends doesn't leave a registration that the next feature's reads
	 * read at a closed port. A local backing store, such as an engine this instance owns, stays registered.
	 */
	dropRemoteConnections(): void {
		this.chain.federated.clear();
		for (const [ng, store] of [...this.chain.routing]) if (store.isRemote) this.chain.routing.delete(ng);
	}

	/** Registers a backing store for named graphs. A write of those graphs reaches it, and a read merges it. The quads this
	 *  store's own layer holds of those graphs move into the backing store as whole records, so a later write reads them there. */
	async registerStore(store: IQuadStore, namedGraphs: string[]): Promise<void> {
		const bySubject = new Map<string, { ng: string; record: Record<string, unknown> }>();
		for (const ng of namedGraphs)
			for (const q of this.quads.ofGraph(ng)) {
				const key = `${ng}\u0000${q.subject}`;
				const entry = bySubject.get(key);
				if (entry === undefined) bySubject.set(key, { ng, record: { [this.idFieldOf(ng)]: q.subject, [q.predicate]: q.object } });
				else entry.record[q.predicate] = q.object;
			}
		for (const ng of namedGraphs) this.chain.routing.set(ng, store);
		// A store that refuses a record this one holds isn't registered: this one keeps every record it holds, so the
		// next write of one of them reads it here, and the caller receives the store's refusal.
		try {
			for (const { ng, record } of bySubject.values()) await store.merge(nodeOf(ng, record));
		} catch (err) {
			this.unregisterStore(store);
			throw err;
		}
		for (const ng of namedGraphs) this.quads.removeWhere(this.quads.ofGraph(ng), () => true);
	}

	/**
	 * Removes every graph routed to `store`, the inverse of registerStore. The owner calls this when it closes its engine,
	 * and because the chain shares its routing, the registration leaves every store of the chain at once.
	 */
	unregisterStore(store: IQuadStore): void {
		for (const [ng, s] of [...this.chain.routing]) {
			if (s === store) this.chain.routing.delete(ng);
		}
	}

	/**
	 * Copies every quad of this store's own layer into the target store, except the variables. FeatureVariables writes the
	 * variables of the next scope from the ones it carries, with the steps that set each. The facts are held only in this
	 * layer, so the next scenario's store holds them through this copy. The chain is shared through the constructor, so a
	 * backing registration isn't copied.
	 */
	carryNonVariableQuadsTo(target: QuadStore): void {
		for (const q of this.quads) {
			if (q.namedGraph === SHARED_GRAPH) continue;
			target.quads.add({ ...q });
		}
	}

	private storeFor(namedGraph: string): IQuadStore | undefined {
		return this.chain.routing.get(namedGraph);
	}

	private get allStores(): IQuadStore[] {
		return [...new Set(this.chain.routing.values())];
	}

	/** Holds a batch of quads a site served: each quad replaces any prior quad with the same subject, predicate and named graph,
	 *  so caching a batch keeps one row per fact rather than appending. A quad of a declared type is a field its schema parses
	 *  or an edge its topology declares. The client's store does the same in one transaction. */
	// biome-ignore lint/suspicious/useAwait: a write, so a refused level rejects rather than throws, as every write here does
	async setMany(quads: TQuad[]): Promise<void> {
		const audience = this.levels?.writeBound().audience;
		if (audience !== undefined) this.assertWritesInAudience(audienceWrites(quads.map(quadPart), audience, this.ownsEdge));
		// A quad that states its level writes its record's field at that level, so a quad of a private record of an audience doesn't open it.
		this.assertOpensOutsideAudiences(
			quads.flatMap(({ namedGraph, subject, accessLevel }) => {
				if (accessLevel === undefined) return [];
				const part: TPart = { label: namedGraph, id: subject, fields: { [LinkRelations.ACCESS_LEVEL.rel]: accessLevel }, edges: [] };
				return [{ part, held: this.holds(part) }];
			}),
		);
		const changes = quads.map(({ timestamp: _, ...quad }) => {
			this.refuseDerived(quad.namedGraph);
			const declaration = this.declarations?.().of(quad.namedGraph);
			if (declaration?.schema !== undefined) declaredField(declaration.schema, declaration, quad);
			return holding(this.classified(quad), (q) => q.predicate === quad.predicate);
		});
		this.apply(changes);
		for (const { namedGraph, subject } of changes) this.versions.changed({ label: namedGraph, id: subject });
	}

	create(node: TNode): Promise<string> {
		return this.writeUnit(WRITE_VERB.create, node, undefined, (store) => store.create(node));
	}

	update(node: TNode, version: TReadVersion): Promise<string> {
		return this.writeUnit(WRITE_VERB.update, node, version, (store) => store.update(node, version));
	}

	merge(node: TNode): Promise<string> {
		return this.writeUnit(WRITE_VERB.merge, node, undefined, (store) => store.merge(node));
	}

	/** Writes each unit through its verb, in their order, and returns how each ended. Each consecutive run of units one backing store
	 *  holds is written through that store's writeMany, in one transaction where the store offers one. A unit of this store's own
	 *  layer is written after the units before it. */
	writeMany(units: readonly TUnitWrite[]): Promise<TUnitWritten[]> {
		return writeRouted(units.map((write) => this.writeRouteOf(write)));
	}

	/** A unit of a batch with the backing store that holds it, or this store's own write of it, or why this store refuses it. */
	private writeRouteOf(write: TUnitWrite): TRoutedUnit {
		try {
			const unit = this.unitOf(write.verb, write.node, write.verb === WRITE_VERB.update ? write.version : undefined);
			const backing = this.backingOf(unit);
			return backing === undefined ? { own: () => this.writeOwn(unit) } : { write, through: backing };
		} catch (caught) {
			return { refused: unitRefusal(caught, errorDetail(caught)) };
		}
	}

	/** Makes each removal, one after another, and returns how each ended. */
	removeMany(removals: readonly TRemoval[]): Promise<TUnitRemoved[]> {
		return removeEach(this, removals);
	}

	/** What a write reads of a type's declaration: its id field, its schema's fields and its edges, or the id field alone for a type
	 *  the store's declarations don't name. */
	private readonly partDeclaration = (label: string) => {
		const declaration = this.declarations?.().of(label);
		return declaration === undefined ? undefined : partDeclarationOf(declaration);
	};

	/** Returns the one backing store of every part of a unit, or undefined where this store's own layer holds them. Refuses a unit
	 *  whose parts more than one store holds, since a write reaches one store and a unit is written whole. */
	private backingOf({ record, parts }: TUnitParts): IQuadStore | undefined {
		const stores = new Set(parts.map(({ label }) => this.storeFor(label)));
		if (stores.size === 1) return this.storeFor(record.label);
		const held = parts.map(({ label }) => `${label} (${this.storeFor(label) === undefined ? "this store" : "a backing store"})`);
		throw new Error(`${record.label} "${record.id}" owns records that different stores hold: ${held.join(", ")}. Register one store for every type of the unit`);
	}

	/** Writes the unit a verb writes from a node: through the one backing store of its parts, or into this store's own layer. */
	private async writeUnit(verb: TWriteVerb, node: TNode, version: TReadVersion | undefined, through: (store: IQuadStore) => Promise<string>): Promise<string> {
		const unit = this.unitOf(verb, node, version);
		const backing = this.backingOf(unit);
		return backing === undefined ? await this.writeOwn(unit) : await through(backing);
	}

	/** The unit a verb writes from a node, with its bodies. Throws where a part is of a type whose records this store derives. */
	private unitOf(verb: TWriteVerb, node: TNode, version: TReadVersion | undefined): TUnitParts {
		const unit = withBodies(unitParts(verb, node, version, this.partDeclaration, this.levels?.currentStep()), this.partDeclaration);
		for (const part of unit.parts) this.refuseDerived(part.label);
		return unit;
	}

	/**
	 * Writes a unit into this store's own layer, and returns the id of its record. Each change of the unit is computed and checked
	 * first, against the verb's version, the step's contract and the types' unique sets, and then applied without an await, so a
	 * reader, a carry at a scenario's end or a backing registration during the write never reads a unit that is half written.
	 */
	private async writeOwn(unit: TUnitParts): Promise<string> {
		const anchors = anchorWrites(unit);
		if (anchors.length > 0) await assertAnchorsCurrent(unit, anchors, (bodyId) => heldDigestIn(this, bodyId));
		const audience = this.levels?.writeBound().audience;
		if (audience !== undefined) {
			// An update names a record it doesn't create, so a confined update of a record this store doesn't hold is refused as one outside
			// the audience is. The check precedes the version check, whose refusal names whether the record is held.
			if (unit.verb === WRITE_VERB.update && !this.holds(unit.record)) throw new Error(outsideAudience(unit.record.label, unit.record.id, audience));
			this.assertWritesInAudience(audienceWrites(unit.parts, audience, this.ownsEdge));
		}
		// A target a backing store holds is read there, so a unit whose targets this layer holds is applied without an await.
		for (const edge of this.unheldTargets(unit)) if ((await this.storeFor(edge.label)?.versionOf(edge)) === null) unheldTarget(unit.record, edge);
		const recordPart = unit.parts.find(({ label, id }) => label === unit.record.label && id === unit.record.id);
		const sets = this.declarations?.().of(unit.record.label)?.unique;
		const taken = () =>
			recordPart === undefined || sets === undefined
				? undefined
				: takenValues(
						sets,
						(field) => recordPart.fields[field],
						(field) => this.propertyQuad(unit.record, field)?.object,
					);
		this.versions.check([{ name: unit.record, version: unit.version, held: this.holds(unit.record), taken }]);
		const parts = withOwnerLevels(
			unit.parts.map((part) => ({ part: this.keepingForms(part), held: this.holds(part) })),
			({ part }) => this.writtenLevelOf(part),
		);
		this.assertOpensOutsideAudiences(parts);
		if (this.levels)
			assertWritesWithin(
				parts.map(({ part }) => this.partChanges(part)),
				this.levels.stepWrites(),
			);
		// A store with levels holds its records as their record, and stamps their edits. A store without them, a page's or another
		// instance's copy, holds each record as it was served.
		const { levels } = this;
		const edited =
			levels === undefined
				? parts
				: editedParts(unit.record, parts, {
						declarationOf: this.partDeclaration,
						heldFieldsOf: ({ part, held }) => (held ? this.heldFields(part) : undefined),
						levelOf: ({ part }) => part.fields[LinkRelations.ACCESS_LEVEL.rel] ?? this.writtenLevelOf(part),
						unheld: (part) => ({ part, held: false }),
						at: () => levels.recordTime(),
					});
		const provenance: TProvenance | undefined = this.levels && { generatedAtTime: this.levels.recordTime(), step: this.levels.currentStep() };
		const changes = edited.map(({ part, held }) => {
			const stated = provenance === undefined ? part : withProvenance(part, held, this.timeFieldOf(part.label), provenance);
			return { name: { label: part.label, id: part.id }, changes: this.changesOf(stated, held) };
		});
		for (const { name, changes: of } of changes) this.assertUnique(name, of);
		this.apply(changes.flatMap(({ changes: of }) => of));
		for (const { name } of changes) this.versions.changed(name);
		return unit.record.id;
	}

	/** Refuses a unit with an edge to a record that the unit doesn't write and this store's own layer doesn't hold, where the edge
	 *  isn't declared a reference and a backing store doesn't hold the record's type. Returns the edges whose records a backing
	 *  store may hold. */
	private unheldTargets({ record, parts }: TUnitParts): TUnitEdge[] {
		const unheld = parts
			.flatMap(({ edges }) => edges)
			.filter((edge) => edge.target !== EDGE_TARGET.reference && !parts.some(({ label, id }) => label === edge.label && id === edge.id) && !this.holds(edge));
		for (const edge of unheld) if (this.storeFor(edge.label) === undefined) unheldTarget(record, edge);
		return unheld;
	}

	/** Returns the field that places a type's records in time where its schema holds it, or undefined for a type that doesn't
	 *  declare its schema's time field. */
	private timeFieldOf(label: string): string | undefined {
		const declaration = this.partDeclaration(label);
		const field = this.declarations?.().of(label)?.defaultSort;
		return field === undefined || declaration?.fields?.has(field) === false ? undefined : field;
	}

	/** Returns the fields and relations a part changes in this store's own layer: each field whose value differs from the held
	 *  value, and each relation of an edge the layer doesn't hold. */
	private partChanges(part: TPart): TPartChanges {
		const held = [...this.quads.ofSubject(part.label, part.id)];
		const fields = this.heldFields(part);
		const edges = part.edges.filter(({ rel, id }) => !held.some((q) => q.objectType !== undefined && q.predicate === rel && q.object === id)).map(({ rel }) => rel);
		return contractChangesOf(part, [...changedFields(part, held.length === 0 ? undefined : fields, this.idFieldOf(part.label)), ...edges], this.partDeclaration);
	}

	/** Returns the level of the record `name` that this store's own layer holds, or undefined where it doesn't hold the record. */
	private heldLevelOf({ label, id }: TRecordName): AccessLevel | undefined {
		const [held] = this.quads.ofSubject(label, id);
		return held?.accessLevel;
	}

	/** Returns the level of a part's record as this store writes it: the level the part states, else the level of the record this
	 *  store's own layer holds, else the level the call writes at, else the level its type declares, within the caller's write bound. A store without levels doesn't
	 *  state one. */
	private writtenLevelOf(part: TPart): AccessLevel | undefined {
		const stated = part.fields.accessLevel;
		const level = stated === undefined || stated === null ? (this.heldLevelOf(part) ?? callWriteLevel()) : AccessLevelSchema.parse(stated);
		return this.levels ? writtenAt(level, this.levels.declared(part.label), this.levels.writeBound()) : level;
	}

	/** Returns a Body part as it writes over the Body this store's own layer holds: it keeps each held form the part doesn't state.
	 *  A write of one form of a Body of several then keeps the others. Any other part is returned as it is. */
	private keepingForms(part: TPart): TPart {
		if (part.label !== BODY_LABEL || !this.holds(part)) return part;
		const held = Object.fromEntries([...this.quads.ofSubject(part.label, part.id)].filter((q) => !q.objectType).map((q) => [q.predicate, q.object]));
		return { ...part, fields: keptBodyFields(part.fields, formsOfBody(held), `Body "${part.id}"`) };
	}

	/** Returns the version of a record's fields: in the backing store of its type, or in this store's own layer. */
	async versionOf(name: TRecordName): Promise<TReadVersion> {
		this.refuseDerived(name.label);
		const backing = this.storeFor(name.label);
		if (backing) return await backing.versionOf(name);
		return this.versions.of(name, this.holds(name));
	}

	/** Refuses the changes where they give the record `name` names the values of a set of properties its type declares unique,
	 *  which another record of the type in this store's own layer holds. */
	private assertUnique(name: TRecordName, changes: readonly TChange[]): void {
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
	private propertyQuad({ label, id }: TRecordName, field: string): TQuad | undefined {
		return [...this.quads.ofSubject(label, id)].find((q) => q.predicate === field && !q.objectType);
	}

	/** Returns whether this store's own layer holds the record `name` names: a field of it. A subject of which the layer holds
	 *  only edges is a reference, which a write of the record replaces, as a store that keeps edges strictly holds one. */
	/** The fields this store's own layer holds of a part's record. */
	private heldFields({ label, id }: TRecordName): Record<string, unknown> {
		return Object.fromEntries([...this.quads.ofSubject(label, id)].filter((q) => !q.objectType).map((q) => [q.predicate, q.object]));
	}

	private holds({ label, id }: TRecordName): boolean {
		return [...this.quads.ofSubject(label, id)].some(({ objectType }) => objectType === undefined);
	}

	/** Applies changes in order inside an atomic layer transaction when supported. */
	private apply(changes: readonly TChange[]): void {
		const timestamp = Date.now();
		const run = () => {
			const recorded = new Set<string>();
			for (const { namedGraph, subject, replaces, holds } of changes) {
				this.quads.removeWhere(this.quads.ofSubject(namedGraph, subject), replaces);
				if (holds !== undefined) {
					this.quads.add({ ...holds, timestamp });
					const key = `${namedGraph}\0${subject}`;
					if (!recorded.has(key)) {
						recorded.add(key);
						const level = holds.accessLevel === undefined ? this.levels?.bound().ceiling : holds.accessLevel;
						if (level !== undefined) this.chain.accessRing.record({ kind: ACCESS_KIND.write, label: namedGraph, id: subject, accessLevel: level, at: timestamp });
					}
				}
			}
		};
		if (this.quads.transact) this.quads.transact(run);
		else run();
	}

	/** Returns the changes one part's record and edges make in this store's own layer: the record whole where the layer doesn't
	 *  hold it, or else each field it states. Throws for a record its type refuses. */
	private changesOf(part: TPart, held: boolean): TChange[] {
		const { label, id } = part;
		const records = held ? this.fieldChanges(label, id, part.fields) : statesOnlyId(part) ? [] : this.recordChanges(part);
		// An edge of a record the unit writes is held at the record's level, which the store doesn't hold before the unit is applied.
		const written = records.find(({ holds }) => holds?.accessLevel !== undefined)?.holds?.accessLevel;
		const level = written === undefined ? {} : { accessLevel: written };
		// A record's quads are held at one level, so a read at a level reads the record whole. A part that moves a held record to
		// another level moves each quad of the record, and the part's own changes then replace the quads they write.
		const moved =
			held && written !== undefined && written !== this.heldLevelOf(part)
				? [...this.quads.ofSubject(label, id)].map(({ timestamp: _timestamp, ...q }) =>
						holding({ ...q, accessLevel: written }, (h) => h.predicate === q.predicate && h.object === q.object && h.objectType === q.objectType),
					)
				: [];
		const edges = part.edges.map(({ rel, label: toLabel, id: toId, replaces }): TChange => {
			// objectType states the target's type, so the quad reads back as an edge rather than a literal property.
			const quad = this.classified({ subject: id, predicate: rel, object: toId, namedGraph: label, objectType: toLabel, ...level });
			// An edge replaces edges alone: an edge field holds its target's id as a field beside the edge.
			return holding(quad, (q) => q.objectType !== undefined && q.predicate === rel && (replaces || q.object === toId));
		});
		return [...moved, ...records, ...edges];
	}

	/**
	 * Returns the changes of a record this store's own layer doesn't hold. A record states its level, as every persisted type's
	 * record does, and each of its quads is held at that level. A type that declares its schema writes the fields its schema
	 * parsed and the edges its topology declares; a type a store holds without a declaration, such as a test's own, is a record
	 * of fields. A null states a field the record doesn't hold.
	 */
	private recordChanges(part: TPart): TChange[] {
		const { label, id } = part;
		const fields = wholeFields(part, this.idFieldOf(label));
		const declared = this.levels?.declared(label);
		const parsedLevel = fields.accessLevel === undefined || fields.accessLevel === null ? undefined : AccessLevelSchema.parse(fields.accessLevel);
		// A record this layer doesn't hold that doesn't state its level is written at the level its call writes at, where a call states one.
		const accessLevel = this.levels ? writtenAt(parsedLevel ?? callWriteLevel(), declared, this.levels.writeBound()) : parsedLevel;
		const stated = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
		const leveled = declared ? { ...stated, accessLevel } : stated;
		const declaration = this.declarations?.().of(label);
		const validated = declaration?.schema === undefined ? RecordSchema.parse(leveled) : declaredRecord(declaration.schema, declaration, label, leveled);
		const level = accessLevel ? { accessLevel } : {};
		return Object.entries(validated)
			.filter(([, value]) => value !== undefined && value !== null)
			.map(([predicate, object]) => holding({ subject: id, predicate, object: heldValue(object), namedGraph: label, ...level }, keepsEvery));
	}

	/** Returns the changes of fields of a record: a value replaces the field, and a null removes it. Each field is held at the
	 *  level the fields state, else at the record's. A field of a declared type is one its schema parses or an edge its topology
	 *  declares, so a field written alone fits the type as a whole record does. */
	private fieldChanges(label: string, id: string, fields: Readonly<Record<string, unknown>>): TChange[] {
		const declaration = this.declarations?.().of(label);
		const level = fields.accessLevel === undefined || fields.accessLevel === null ? {} : { accessLevel: AccessLevelSchema.parse(fields.accessLevel) };
		// The level a type's schema doesn't declare as a field is the level of the quads alone, as a whole record's is.
		const levelField = declaration?.schema === undefined || fieldSchemaOf(declaration.schema, LinkRelations.ACCESS_LEVEL.rel) !== undefined;
		return Object.entries(fields).flatMap(([predicate, object]): TChange[] => {
			if (object === undefined || (predicate === LinkRelations.ACCESS_LEVEL.rel && !levelField)) return [];
			// A field replaces the field alone, and an edge the part writes beside it replaces the edges of its relation.
			const replaces = (q: TQuad): boolean => q.predicate === predicate && q.objectType === undefined;
			if (object === null) return [{ namedGraph: label, subject: id, replaces }];
			const quad = { subject: id, predicate, object: heldValue(object), namedGraph: label, ...level };
			if (declaration?.schema !== undefined) declaredField(declaration.schema, declaration, quad);
			return [holding(this.classified(quad), replaces)];
		});
	}

	/**
	 * A quad as this store holds it: at the level `writtenAt` determines, as every store writes. A quad about a subject
	 * this store already holds is written into that subject, and states its level; a quad about a new one takes the level
	 * its type declares, where the writer may write there.
	 */
	private classified(quad: Omit<TQuad, "timestamp">): Omit<TQuad, "timestamp"> {
		if (!this.levels) return quad;
		const [first] = this.quads.ofSubject(quad.namedGraph, quad.subject);
		const accessLevel = writtenAt(quad.accessLevel === undefined ? first?.accessLevel : quad.accessLevel, this.levels.declared(quad.namedGraph), this.levels.writeBound());
		return { ...quad, accessLevel };
	}

	/** Whether a read at `asked` returns a quad this store holds, by the rule of every store. A read that doesn't state a
	 *  level reads at the caller's ceiling, and the instance's own read returns every level. */
	private seen(asked: AccessLevel | undefined): (q: TQuad) => boolean {
		if (!this.levels) return () => true;
		const { ceiling, audience } = this.levels.bound();
		const level = asked === undefined ? ceiling : seenAt(asked, ceiling);
		const within = level === undefined ? () => true : (q: TQuad) => withinAccess(q.accessLevel, level);
		if (audience === undefined) return within;
		// A read reads the audience's records at the first private record it checks, so a read of public records skips them.
		let members: Set<string> | undefined;
		const posted = (q: TQuad) => {
			members = members === undefined ? this.audienceMembers(audience) : members;
			return members.has(subjectKey(q.namedGraph, q.subject));
		};
		return (q) => within(q) && visibleInAudience(q.accessLevel, audience, () => posted(q));
	}

	/** The records this store's own layer holds that are posted in `audience`, by their type and id: each record whose audience edge
	 *  reaches it, and each record those own, transitively, as a Note owns its Body. */
	private audienceMembers(audience: string): Set<string> {
		return this.postedIn((target) => target === audience);
	}

	/** Refuses a unit that opens a private record of an audience: a part held at private that states opened or public, where an
	 *  audience holds its record. */
	private assertOpensOutsideAudiences(parts: readonly { part: TPart; held: boolean }[]): void {
		const opened = openedParts(parts, ({ part, held }) => (held ? this.heldLevelOf(part) : undefined));
		if (opened.length === 0) return;
		const posted = this.postedIn(() => true);
		const inAudience = opened.find(({ held: { part } }) => posted.has(subjectKey(part.label, part.id)));
		if (inAudience !== undefined) throw new Error(widenedInAudience(inAudience.held.part.label, inAudience.held.part.id, inAudience.level));
	}

	/** The records this store's own layer holds that are posted in an audience `posted` admits, by their type and id: each record
	 *  whose audience edge reaches such an audience, and each record those own, transitively. */
	private postedIn(posted: (audience: string) => boolean): Set<string> {
		const members = new Set<string>();
		const pending = [...this.quads.candidates({ predicate: LinkRelations.AUDIENCE.rel })]
			.filter((q) => posted(String(q.object)))
			.map((q) => ({ label: q.namedGraph, id: q.subject }));
		for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
			const key = subjectKey(next.label, next.id);
			if (members.has(key)) continue;
			members.add(key);
			const owning = this.declarations === undefined ? [] : ownedEdges(this.declarations(), next.label);
			for (const q of this.quads.ofSubject(next.label, next.id))
				if (q.objectType !== undefined && owning.includes(q.predicate)) pending.push({ label: String(q.objectType), id: String(q.object) });
		}
		return members;
	}

	/** Refuses the removal of a quad the caller may not write at, or of a record outside the caller's audience. Removing a fact
	 *  is written into its subject, as adding one is. */
	private removable(quads: TQuad[]): TQuad[] {
		this.assertWritesInAudience(quads.map((q) => ({ label: q.namedGraph, id: q.subject })));
		return this.removableAtLevels(quads);
	}

	/** Refuses the removal of a quad at a level that the caller doesn't write. */
	private removableAtLevels(quads: TQuad[]): TQuad[] {
		const bound = this.levels?.writeBound();
		if (bound && !writesAtEveryLevel(bound)) for (const q of quads) if (q.accessLevel) writtenAt(q.accessLevel, undefined, bound);
		return quads;
	}

	/** Refuses a write into a record of this layer outside the caller's audience. A caller confined to an audience writes that
	 *  audience's records and records outside every other audience. A record that this layer doesn't hold yet is new, and the write
	 *  proceeds. */
	private assertWritesInAudience(names: readonly TRecordName[]): void {
		const audience = this.levels?.writeBound().audience;
		if (audience === undefined) return;
		const outside = this.firstOutside(names, audience);
		if (outside !== undefined) throw new Error(outsideAudience(outside.label, outside.id, audience));
	}

	/** Returns the first of `names` outside `audience`, or undefined where each is in it: a private record of this layer that
	 *  `audience` doesn't hold, or a record of this layer that another audience holds, at any level. */
	private firstOutside(names: readonly TRecordName[], audience: string): TRecordName | undefined {
		const distinct = new Map(names.map((name) => [subjectKey(name.label, name.id), name]));
		let members: Set<string> | undefined;
		let others: Set<string> | undefined;
		for (const [key, name] of distinct) {
			others = others === undefined ? this.postedIn((target) => target !== audience) : others;
			if (others.has(key)) return name;
			if (!this.holdsPrivate(name.label, name.id)) continue;
			members = members === undefined ? this.audienceMembers(audience) : members;
			if (!visibleInAudience(Access.private, audience, () => members?.has(key) === true)) return name;
		}
		return undefined;
	}

	/** Refuses a confined removal of `name` where a private record of this layer outside `audience` holds an edge to it. The refusal doesn't
	 *  name that record, because the caller doesn't read it. The layer doesn't index quads by their object, so this reads each quad. */
	private assertHoldersInAudience(name: TRecordName, audience: string): void {
		const holders: TRecordName[] = [];
		for (const q of this.quads) if (q.objectType === name.label && q.object === name.id) holders.push({ label: q.namedGraph, id: q.subject });
		if (this.firstOutside(holders, audience) !== undefined) throw new Error(heldOutsideAudience(name.label, name.id, audience));
	}

	/** Whether an edge `rel` of a record of `label` owns its target, as the type declares it. */
	private readonly ownsEdge = (label: string, rel: string): boolean => this.declarations?.().of(label)?.edges[rel]?.owns === true;

	/** Whether this store's own layer holds a private quad of the record `label` `id`. */
	private holdsPrivate(label: string, id: string): boolean {
		for (const q of this.quads.ofSubject(label, id)) if (q.accessLevel === Access.private) return true;
		return false;
	}

	get(subject: string, predicate: string, namedGraph?: string): Promise<unknown | undefined> {
		if (namedGraph) {
			const backing = this.storeFor(namedGraph);
			if (backing) return backing.get(subject, predicate, namedGraph);
		}
		// This store's own layer is read first, through its smallest index of the pattern, the most recent quad first. That index
		// can hold quads of every graph, so each quad is matched against the whole pattern.
		const seen = this.seen(undefined);
		const pattern = { subject, predicate, ...(namedGraph === undefined ? {} : { namedGraph }) };
		const candidates = [...this.quads.candidates(pattern)];
		for (let i = candidates.length - 1; i >= 0; i--) {
			const q = itemAt(candidates, i);
			if (matchesQuadPattern(q, pattern) && seen(q)) return Promise.resolve(q.object);
		}
		// A read that doesn't name a graph then reads each backing store.
		return namedGraph === undefined ? this.getFromBackingStores(subject, predicate) : Promise.resolve(undefined);
	}

	private async getFromBackingStores(subject: string, predicate: string): Promise<unknown | undefined> {
		for (const store of this.allStores) {
			const result = await store.get(subject, predicate);
			if (result !== undefined) return result;
		}
		return undefined;
	}

	async query(pattern: TQuadPattern): Promise<TQuad[]> {
		if (pattern.namedGraph) {
			const backing = this.storeFor(pattern.namedGraph);
			if (backing) return backing.query(pattern);
			return this.localQuery(pattern);
		}
		// A query that doesn't name a graph merges this store's own layer and every backing store.
		const local = this.localQuery(pattern);
		const backingResults = await Promise.all(this.allStores.map((s) => s.query(pattern)));
		return [...local, ...backingResults.flat()].sort((a, b) => a.timestamp - b.timestamp);
	}

	private localQuery(pattern: TQuadPattern): TQuad[] {
		const seen = this.seen(undefined);
		return [...this.quads.candidates(pattern)].filter((q) => matchesQuadPattern(q, pattern) && seen(q));
	}

	// biome-ignore lint/suspicious/useAwait: a write, so a refused level rejects rather than throws, as setQuad states
	async clear(namedGraph?: string): Promise<void> {
		if (namedGraph) {
			// A backing store holds what persists, so a clear removes only what this store's own layer holds.
			if (this.chain.routing.has(namedGraph)) return;
			for (const q of this.removable([...this.quads.ofGraph(namedGraph)])) this.quads.delete(q);
		} else {
			this.removable([...this.quads]);
			this.quads.clear();
		}
	}

	/** Removes what `removal` names from the backing store of its type, or from this store's own layer: a record with each record
	 *  it owns, transitively, or one of its edges. */
	async remove(removal: TRemoval): Promise<void> {
		const { label, id, edge } = removal;
		this.refuseDerived(label);
		const backing = this.storeFor(label);
		if (backing) return await backing.remove(removal);
		const held = [...this.quads.ofSubject(label, id)];
		if (edge !== undefined) {
			const { to } = edge;
			for (const q of this.removable(held.filter((q) => q.predicate === edge.rel && q.objectType === to.label && q.object === to.id))) this.quads.delete(q);
			return;
		}
		// The audience of the record and of each record it owns is checked before any of them is removed. The owner's audience edge
		// places what it owns in its audience, so a check after the owner's removal would read them as outside it.
		const audience = this.levels?.writeBound().audience;
		// A confined removal of a record this store doesn't hold is refused as one outside the audience is.
		if (audience !== undefined && held.length === 0) throw new Error(outsideAudience(label, id, audience));
		this.assertWritesInAudience(this.ownedClosure({ label, id }));
		if (audience !== undefined) this.assertHoldersInAudience({ label, id }, audience);
		await this.removeOwning({ label, id });
	}

	/** Returns `name` and each record of this store's own layer that it owns, transitively. */
	private ownedClosure(name: TRecordName): TRecordName[] {
		const closure = new Map<string, TRecordName>();
		for (let pending = [name], next = pending.pop(); next !== undefined; next = pending.pop()) {
			const key = subjectKey(next.label, next.id);
			if (closure.has(key) || this.storeFor(next.label)) continue;
			closure.set(key, next);
			pending.push(...this.ownedBy(next));
		}
		return [...closure.values()];
	}

	/** Returns the records that the record `name` of this store's own layer owns. */
	private ownedBy({ label, id }: TRecordName): TRecordName[] {
		const owns = this.declarations?.().of(label)?.edges;
		return [...this.quads.ofSubject(label, id)]
			.filter((q) => q.objectType !== undefined && owns?.[q.predicate]?.owns === true)
			.map((q) => ({ label: String(q.objectType), id: String(q.object) }));
	}

	/** Removes the record `name` and each record it owns, after `remove` checked their audience. A backing store removes a record it holds. */
	private async removeOwning(name: TRecordName): Promise<void> {
		const backing = this.storeFor(name.label);
		if (backing) return await backing.remove(name);
		const owned = this.ownedBy(name);
		for (const q of this.removableAtLevels([...this.quads.ofSubject(name.label, name.id)])) this.quads.delete(q);
		this.versions.removed(name);
		for (const part of owned) await this.removeOwning(part);
	}

	async all(): Promise<TQuad[]> {
		const local = [...this.quads].filter(this.seen(undefined));
		const backingResults = await Promise.all(this.allStores.map((s) => s.all()));
		return [...local, ...backingResults.flat()].sort((a, b) => a.timestamp - b.timestamp);
	}

	/**
	 * Reads a page from the store that holds the read's records: the store of its label, of the record a reference read
	 * names, the reader of the records core derives from the declarations, or the one store that holds every type a term
	 * reads. Throws for a term whose types more than one store holds. This store's own layer reads through
	 * `readFromRecords`, which doesn't search text. A read of the records one of its records references reads each
	 * record that another store holds from that store.
	 */
	async readRecords(query: TGraphQuery): Promise<TRecordsPage> {
		if (query.label === STORE_ACCESS_LABEL) return await this.readStoreAccess(query);
		const routed = this.routeOf(query);
		if (routed) return await routed.readRecords(query);
		return this.ownRecords(query, true);
	}

	/** Serves `StoreAccess` queries from the bounded in-memory access ring without recording self-reads. */
	private async readStoreAccess(query: TGraphQuery): Promise<TRecordsPage> {
		const filters = query.filters === undefined ? [] : query.filters;
		let scope: TAccessScope = ACCESS_SCOPE.both;
		let since: number | undefined;
		for (const filter of filters) {
			if (filter.predicate === STORE_ACCESS_FIELD.accessKind && filter.operator === "eq") {
				if (filter.value === ACCESS_KIND.read) scope = ACCESS_SCOPE.reads;
				else if (filter.value === ACCESS_KIND.write) scope = ACCESS_SCOPE.writes;
			} else if (filter.predicate === STORE_ACCESS_FIELD.generatedAtTime && (filter.operator === "gte" || filter.operator === "gt")) {
				const parsed = Date.parse(String(filter.value));
				if (Number.isFinite(parsed)) since = filter.operator === "gt" ? parsed + 1 : parsed;
			}
		}
		const limit = query.limit === undefined ? ACCESS_RING_CAPACITY : query.limit;
		const accessLevel = query.accessLevel === undefined ? AccessQuery.all : query.accessLevel;
		const entries = await this.recentAccess({ limit, since, scope, accessLevel });
		const vertices = entries.map((entry, idx) => ({
			"@type": STORE_ACCESS_LABEL,
			[STORE_ACCESS_FIELD.id]: `${entry.kind}:${entry.label}:${entry.id}:${entry.at}:${idx}`,
			[STORE_ACCESS_FIELD.accessKind]: entry.kind,
			[STORE_ACCESS_FIELD.accessedLabel]: entry.label,
			[STORE_ACCESS_FIELD.accessedId]: entry.id,
			[STORE_ACCESS_FIELD.generatedAtTime]: new Date(entry.at).toISOString(),
			[STORE_ACCESS_FIELD.accessLevel]: entry.accessLevel,
		}));
		return { vertices, total: vertices.length, saturated: false, order: [] };
	}

	/** Reads a page of this store's own layer. A held record crosses into code only where its type's schema parses it: here, where
	 *  `parsed` holds, and in a typed read, which parses the record it returns, so a record is parsed once. */
	private async ownRecords(query: TGraphQuery, parsed: boolean): Promise<TRecordsPage> {
		const declarations = this.declarations;
		if (!declarations) throw new Error("this store doesn't hold the declarations of its types, so it doesn't read records by type; build it with the declarations it reads");
		const declared = declarations();
		const held = recordsOfQuads(
			await quadsOfRead(
				query,
				(pattern) => Promise.resolve(this.localQuery(pattern)),
				(label) => ownedEdges(declared, label),
			),
		);
		const elsewhere = await this.referencedElsewhere(held, query);
		if (parsed)
			for (const { label, fields } of held) {
				const declaration = declared.of(label);
				const isRef =
					declaration !== undefined && Object.keys(fields).every((key) => key === this.idFieldOf(label) || key === LinkRelations.ACCESS_LEVEL.rel || key in declaration.edges);
				if (declaration?.schema !== undefined && !isRef) schemaRecord(storedFieldsOf(declaration.schema, declaration.contents, label), label, fields, false);
			}
		const page = readFromRecords([...held, ...elsewhere], query, declared);
		const vertices = page.vertices.map((vertex) => withOfferedLinks(vertex, declared));
		if (parsed && query.label !== undefined) {
			const now = Date.now();
			const idField = this.idFieldOf(query.label);
			for (const vertex of vertices) {
				const id = vertex[idField];
				if (typeof id !== "string" && typeof id !== "number") continue;
				const rawLevel = vertex[LinkRelations.ACCESS_LEVEL.rel];
				const level = AccessLevelSchema.safeParse(rawLevel);
				const effective = level.success ? level.data : this.levels?.bound().ceiling;
				if (effective !== undefined) this.chain.accessRing.record({ kind: ACCESS_KIND.read, label: query.label, id: String(id), accessLevel: effective, at: now });
			}
		}
		return { ...page, vertices };
	}

	async readRecord<S extends z.ZodType>(type: TRecordType<S>, id: string, accessLevel?: AccessQueryLevel): Promise<z.output<S> | undefined> {
		const backing = this.storeFor(type.label);
		if (backing) return await backing.readRecord(type, id, accessLevel);
		assertRegisteredSchema(this.declarations?.(), type);
		const derived = this.derivedReaderOf(type.label);
		const record = await typedRecord(type, id, accessLevel, (query) => (derived ? derived.readRecords(query) : this.ownRecords(query, false)));
		if (record !== undefined) {
			const rawLevel = (record as Record<string, unknown>)[LinkRelations.ACCESS_LEVEL.rel];
			const level = AccessLevelSchema.safeParse(rawLevel);
			const effective = level.success ? level.data : this.levels?.bound().ceiling;
			if (effective !== undefined) this.chain.accessRing.record({ kind: ACCESS_KIND.read, label: type.label, id, accessLevel: effective, at: Date.now() });
		}
		return record;
	}

	/**
	 * Reads the records that the records of a `referencedBy` or `reachedFrom` read of this store's own layer reference and another
	 * store holds, from that store, at the read's level. Throws where that store returns a record without its id field.
	 */
	private async referencedElsewhere(held: readonly THeldRecord[], query: TGraphQuery): Promise<THeldRecord[]> {
		const { referencedBy, reachedFrom, accessLevel } = query;
		const reaching = referencedBy ? { records: [referencedBy], via: referencedBy.via } : reachedFrom;
		if (!reaching) return [];
		const named = new Map<string, Set<string>>();
		const edges = held.filter((record) => reaching.records.some(({ label, id }) => record.label === label && record.id === id)).flatMap((source) => source.edges);
		for (const edge of edges) {
			if (reaching.via && !reaching.via.includes(edge.rel)) continue;
			if (this.readerOf(edge.label) === undefined) continue;
			const ids = named.get(edge.label);
			if (ids === undefined) named.set(edge.label, new Set([edge.id]));
			else ids.add(edge.id);
		}
		const read = await Promise.all(
			[...named].map(async ([label, ids]) => {
				const reader = this.readerOf(label);
				if (!reader) throw new Error(`the store that holds ${label} records was removed during the read; read again once a store holds them`);
				const idField = this.declarations?.().of(label)?.id;
				if (!idField) throw new Error(`${label} isn't a declared type, so a record it names can't be read by its id; declare the type`);
				const vertices = await readUpTo(reader, { label, named: [...ids], ...(accessLevel ? { accessLevel } : {}) }, ids.size);
				return vertices.map(({ "@id": _iri, "@type": _type, ...fields }): THeldRecord => {
					const id = fields[idField];
					if (typeof id !== "string" && typeof id !== "number") throw new Error(`a ${label} record read from another store doesn't state its id field ${idField}`);
					return { id: String(id), label, fields, edges: [], level: fields[LinkRelations.ACCESS_LEVEL.rel] };
				});
			}),
		);
		return read.flat();
	}

	/** Returns the store or reader that holds a read's records, or undefined where this store's own layer holds them. Throws for a
	 *  `reachedFrom` read whose records more than one store holds. */
	private routeOf(query: TGraphQuery): TRecordReader | undefined {
		const label = query.label ?? query.references?.label ?? query.referencedBy?.label;
		if (label !== undefined) return this.readerOf(label);
		if (query.reachedFrom) {
			const types = [...new Set(query.reachedFrom.records.map((record) => record.label))];
			const readers = [...new Set(types.map((type) => this.readerOf(type)))];
			if (readers.length > 1)
				throw new Error(
					`a reachedFrom read follows the records of one store, and the types ${types.join(", ")} are held by ${readers.length} stores: read each store's records in its own read`,
				);
			return readers[0];
		}
		if (query.textQuery === undefined) return undefined;
		const stores = query.types ? [...new Set(query.types.map((type) => this.storeFor(type)))] : this.allStores;
		if (stores.length > 1)
			throw new Error(
				`a term reads the types of one store, and ${query.types ? `the types ${query.types.join(", ")}` : "the types this store routes"} are held by ${stores.length} stores: name the types of one store in types`,
			);
		return stores[0];
	}

	/**
	 * Reads a sample of each type. Every backing store samples its own records, through its engine's query. This store's
	 * own layer samples each requested type in memory, reading only that type's quads. A store doesn't read every quad to
	 * slice a sample.
	 */
	async getClusteredQuads(opts: TClusteredQuadsOpts): Promise<TClusteredQuads> {
		const allQuads: TQuad[] = [];
		const clustersByType = new Map<string, TCluster>();
		const mergeCluster = (c: TCluster) => {
			const existing = clustersByType.get(c.type);
			if (!existing) {
				clustersByType.set(c.type, { ...c, sampledSubjects: [...c.sampledSubjects], displayLabels: { ...c.displayLabels }, ...(c.sites ? { sites: { ...c.sites } } : {}) });
				return;
			}
			existing.sampledSubjects = [...new Set([...existing.sampledSubjects, ...c.sampledSubjects])];
			existing.sampledCount = existing.sampledSubjects.length;
			existing.totalCount = Math.max(existing.totalCount, c.totalCount, existing.sampledCount);
			existing.omittedCount = Math.max(0, existing.totalCount - existing.sampledCount);
			existing.displayLabels = { ...existing.displayLabels, ...c.displayLabels };
			if (c.saturated) existing.saturated = true;
			if (c.sites) existing.sites = { ...existing.sites, ...c.sites };
			if (c.omittedUnder) existing.omittedUnder = { ...existing.omittedUnder, ...c.omittedUnder };
		};

		// Federated peers and remote backing stores merge beside local backing stores; each states the site of its subjects
		// (TCluster.sites), so a merged cluster states which site served each subject. A read scoped "own" reads what this
		// instance is authoritative for, so it skips both: their records are the serving site's own.
		const own = opts.scope === "own";
		const backing = own ? this.allStores.filter((s) => !s.isRemote) : this.allStores;
		const peers = own ? [] : [...this.chain.federated];
		const backingResults = await Promise.all([...backing.map((s) => s.getClusteredQuads(opts)), ...peers.map((f) => f.getClusteredQuads(opts))]);
		for (const r of backingResults) {
			allQuads.push(...r.quads);
			for (const c of r.clusters) mergeCluster(c);
		}

		const seen = this.seen(opts.accessLevel);
		const held = opts.types === undefined ? [...this.quads] : opts.types.flatMap((type) => [...this.quads.ofGraph(type)]);
		const localClustered = sliceQuadsPerType(held.filter(seen), opts.perTypeLimit, allQuads, (type) => this.declarations?.().of(type));
		allQuads.push(...localClustered.quads);
		for (const c of localClustered.clusters) mergeCluster(c);

		allQuads.sort((a, b) => a.timestamp - b.timestamp);
		return { quads: allQuads, clusters: [...clustersByType.values()] };
	}

	density(query: TDensityQuery): Promise<TDensityResult> {
		return densityOverQuadStore(this, query);
	}

	async distinctPropertyValues(label: string, property: string): Promise<TDistinctValues> {
		const backing = this.storeFor(label);
		if (backing) return backing.distinctPropertyValues(label, property);
		const quads = await this.query({ predicate: property, namedGraph: label });
		return distinctOf(quads.map((q) => String(q.object)));
	}

	async recentAccess(opts: TRecentAccessOpts): Promise<TAccessEntry[]> {
		const level = opts.accessLevel === AccessQuery.all ? this.levels?.bound().ceiling : this.levels ? seenAt(opts.accessLevel, this.levels.bound().ceiling) : opts.accessLevel;
		// The ring of recent reads doesn't hold a record's audience, so a read confined to an audience reads its public and opened entries alone.
		const confined = this.levels?.bound().audience !== undefined;
		const seeing = ([Access.private, Access.opened, Access.public] as const).filter(
			(candidate) => (level === undefined || withinAccess(candidate, level)) && !(confined && candidate === Access.private),
		);
		const own = this.chain.accessRing.recent({ limit: opts.limit, since: opts.since, scope: opts.scope, seeing });
		const backing = await Promise.all(this.allStores.map((store) => (store.recentAccess ? store.recentAccess(opts) : Promise.resolve([]))));
		return [...own, ...backing.flat()].sort((a, b) => b.at - a.at).slice(0, opts.limit);
	}

	close(): Promise<void> {
		this.quads.close?.();
		return Promise.resolve();
	}
}
