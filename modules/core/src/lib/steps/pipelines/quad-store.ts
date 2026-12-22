/**
 * The in-memory store of quads, which routes each named graph to a backing store where one is registered for it. A write
 * reaches the store that holds its named graph, and a read merges this store's own layer with every backing store's, and with the
 * store attached to its chain for the types that store holds, which no write reaches.
 *
 * It holds actuality in one process, a report's records and a test's records. Its own layer is indexed by graph, by
 * subject and by predicate, so a write, a read of a subject and a read of a predicate read only those quads. A read of
 * a type's records reads every quad of that type and then narrows, so a limit bounds the result rather than the work. A
 * store with a query engine behind it reads the same records from an index, and actuality too large to hold in memory
 * reads its records through such a store.
 */
import { actingFor, assumedWriteRefusal, attributedFor, callAssuming, callAttribution, inCall } from "../../domains/capability-context.js";
import { attributedWrite, attributingRelsOf, reattributionRefusal, recallRefusal, recallRelsOf, unattributedRefusal, writerOf } from "../../records/derivations/recall.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { automaticClaims, refuseCorrectedClaims } from "../../records/pipelines/corrections.js";
import { levelBoundBreach, levelBreachRefused } from "../../records/derivations/level-bounds.js";
import { audienceWrites } from "../../records/derivations/audience-writes.js";
import * as z from "zod";
import { schemaRecord } from "../../domains/json-text.js";
import { itemAt } from "../../domains/item-at.js";
import {
	SHARED_GRAPH,
	assertRegisteredSchema,
	matchesQuadPattern,
	statedQuery,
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
import { STORE_WIDE, type TStoreObserver } from "../../actuality/domains/feature-trace.js";
import { graphKeyOf, readKeysOf } from "../../actuality/derivations/store-keys.js";
import { Access, AccessLevelSchema, AccessQuery, HELD_BY, LinkRelations, withinAccess, type AccessLevel, type AccessQueryLevel } from "../../domains/resources.js";
import { storedFieldsOf } from "../../records/derivations/bodies.js";
import { withBodies } from "../../records/derivations/unit-bodies.js";
import { anchorWrites, assertAnchorsCurrent, heldDigestIn } from "../../records/pipelines/anchor-digests.js";
import { outsideAudience, seenAt } from "../../domains/actions.js";
import {
	distinctOf,
	idPrefixPageOf,
	mergedPageOf,
	mergedWindowOf,
	offeredLinksOf,
	readFromRecords,
	recordsOfQuads,
	type THeldRecord,
	type TReadDeclarations,
} from "../../records/derivations/read-records.js";
import { quadsOfRead, readUpTo, type TRecordReader } from "../../records/pipelines/record-reads.js";
import { densityOverQuadStore } from "../../records/pipelines/record-density.js";
import { declarationSnapshotFields } from "../derivations/snapshot-fields.js";
import { sliceOnlyPerType } from "../derivations/quad-sample.js";
import { HYPERMEDIA } from "../../domains/protocol.js";
import {
	curieOf,
	NODE_KEY,
	takenValues,
	WRITE_VERB,
	type TLeveledFields,
	type TNode,
	type TReadVersion,
	type TRecordName,
	type TRemoval,
	type TUnitWrite,
	type TUnitRemoved,
	type TUnitWritten,
	type TWrittenRecord,
	type TWriteVerb,
} from "../../records/domains/unit.js";
import { removeEach, writeRouted, writeRoutedOne, type TRoutedUnit } from "../../records/pipelines/write-many.js";
import { assertWrittenAt, SERVED_LEVELS, writtenRecordOf, type TLevelRule } from "../../records/derivations/write-levels.js";
import { EDGE_TARGET } from "../../records/derivations/edge-declarations.js";
import { nodeOf, unitParts, type TPart, type TUnitEdge, type TUnitParts } from "../../records/derivations/unit-parts.js";
import { refuseEngineWrite } from "../../records/domains/engine-writes.js";
import { refuseLocalFileIdentity } from "../../records/derivations/outside-identity.js";
import { RecordVersions } from "../../records/pipelines/record-versions.js";
import { assertWritesWithin } from "../../records/pipelines/step-writes.js";
import { withProvenance, type TProvenance } from "../../records/derivations/provenance.js";
import { editedParts } from "../../records/derivations/record-edits.js";
import { ACCESS_KIND, ACCESS_SCOPE, STORE_ACCESS_FIELD, type TAccessEntry, type TAccessScope, type TRecentAccessOpts } from "../../records/domains/access-ring.js";
import { marksReference, OwnLayerStore, subjectKey, type TAttachedStore, type TStoreChain } from "./own-layer-store.js";

export { newStoreChain } from "./own-layer-store.js";

/** The refusal of a second store attached to a chain, which reads one store beside its own. */
export const attachedTwiceRefusal = "a store is already attached to this chain to be read beside it; a chain reads one attached store";

/** Returns a record a read returns with the links of the calls its type offers, under `_links`, as a store that writes records
 *  attaches them. A reference, which doesn't hold the record's id field, doesn't offer a call. */
function withOfferedLinks(vertex: Record<string, unknown>, declarations: TReadDeclarations): Record<string, unknown> {
	const label = String(vertex[NODE_KEY.type]);
	const declaration = declarations.of(label);
	const id = declaration === undefined ? undefined : vertex[declaration.id];
	if (declaration?.links === undefined || id === undefined) return vertex;
	const links = offeredLinksOf(declaration.links, label, id, vertex);
	return Object.keys(links).length === 0 ? vertex : { ...vertex, [HYPERMEDIA.LINKS]: links };
}

/** The refusal of a record whose edge reaches a record the store doesn't hold, where the edge isn't declared a reference. */
export const unheldTargetRefusal = (record: TRecordName, rel: string, target: TRecordName): string =>
	`${record.label} "${record.id}" holds an edge ${rel} to ${curieOf(target)}, which the store doesn't hold. Write the target first, or declare the edge a reference`;
/** The name of a type's store in a refusal that names the stores a unit's types are held by: a backing store, or this one. */
export const heldByStoreLabel = (label: string, backed: boolean): string => `${label} (${backed ? "a backing store" : "this store"})`;
/** The refusal of a record whose parts more than one store holds, naming the store that holds each type. */
export const ownedByDifferentStoresRefusal = (record: TRecordName, held: readonly string[]): string =>
	`${record.label} "${record.id}" owns records that different stores hold: ${held.join(", ")}. Register one store for every type of the unit`;
/** The refusal of a second source for a site that is already federated. */
export const federatedSiteRefusal = (site: string): string => `a source for site ${site} is already federated; unfederate it before federating another`;
/** The refusal of a term whose types are held by more than one store, naming the types when the term states them. */
export const termSpansStoresRefusal = (types: readonly string[] | undefined, stores: number): string =>
	`a term reads the types of one store, and ${types ? `the types ${types.join(", ")}` : "the types this store routes"} are held by ${stores} stores: name the types of one store in types`;
/** Refuses a unit whose record holds an edge to a record the store doesn't hold, where the edge isn't declared a reference. */
function unheldTarget(record: TRecordName, edge: TUnitEdge): never {
	throw new Error(unheldTargetRefusal(record, edge.rel, edge));
}

/** A unit of a batch as a quad store routes it: through the backing store that holds it, or into its own layer at its levels. */
type TPlannedUnit = { write: TUnitWrite; through: IQuadStore } | { own: TUnitParts };

/** A record that a record of this store's own layer owns, with the backing store that holds it. */
type TBackedPart = { backing: IQuadStore; part: TRecordName };

export class QuadStore extends OwnLayerStore implements IQuadStore {
	private readonly versions = new RecordVersions();
	/** The trace of the feature in flight, in which this store records each read and write (L5), where a feature observes it. */
	private observer: TStoreObserver | undefined;

	/**
	 * `chain` holds the backing stores and peers this store shares with its chain. `levels` classifies what this store writes
	 * and bounds what it reads for the call in progress; a store without levels holds a copy of what a site served, which
	 * was bounded where it was served, and doesn't classify a record. `declarations` returns the declarations of the types
	 * this store's own layer reads; a store without them doesn't read its layer by type. `derived` reads the records core
	 * derives from the declarations: each type whose declaration states `heldBy: declarations`.
	 */
	constructor(
		chain: TStoreChain,
		levels?: TStoreLevels,
		declarations?: () => TReadDeclarations,
		private readonly derived?: TRecordReader,
		layer?: IQuadLayer,
	) {
		super(chain, levels, declarations, layer);
	}

	/** Records each read and write this store makes from now on in `observer`, the trace of the feature whose store this is. */
	observeWith(observer: TStoreObserver): void {
		this.observer = observer;
	}

	/** Records a read of `key` in the observer. */
	private observeRead(key: string): void {
		this.observer?.read(key);
	}

	/** Returns the reader of derived records where core derives a type's records from the declarations and this store holds
	 *  that reader. A store without the reader holds the records it was given, as a page holds a copy of what a site served. */
	private derivedReaderOf(label: string): TRecordReader | undefined {
		return this.derived && this.declarations?.().of(label)?.heldBy === HELD_BY.declarations ? this.derived : undefined;
	}

	/** Throws for a write of `label` `id` under `assuming`, since a hypothesis writes no record. Every write of this
	 *  store and of the backing stores it routes to passes it. */
	private refuseAssumedWrite(label: string, id: string | undefined): void {
		const assumed = callAssuming();
		if (assumed !== undefined) throw assumedWriteRefusal(assumed, label, id);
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
			if (f.site === source.site) throw new Error(federatedSiteRefusal(source.site));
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
		const bySubject = new Map<string, { ng: string; record: Record<string, unknown> & TLeveledFields }>();
		for (const ng of namedGraphs)
			for (const q of this.quads.ofGraph(ng)) {
				const key = `${ng}\u0000${q.subject}`;
				const entry = bySubject.get(key);
				if (entry === undefined) bySubject.set(key, { ng, record: { [this.idFieldOf(ng)]: q.subject, [q.predicate]: q.object, [LinkRelations.ACCESS_LEVEL.rel]: q.accessLevel } });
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

	/** Attaches `store` to this store's chain, to be read beside it for the records of `types`. A read of those types merges what
	 *  `store` holds of a record this chain's own layer doesn't hold, and no write reaches `store`. */
	attachReadOnly(store: IQuadStore, types: readonly string[]): void {
		if (this.chain.attached !== undefined) throw new Error(attachedTwiceRefusal);
		this.chain.attached = { store, types: new Set(types) };
	}

	/** The attached store where it holds records of `namedGraph` and no backing store does, or of some type where `namedGraph` is undefined. */
	private attachedOf(namedGraph: string | undefined): TAttachedStore | undefined {
		const { attached } = this.chain;
		if (attached === undefined || namedGraph === undefined) return attached;
		return attached.types.has(namedGraph) && this.storeFor(namedGraph) === undefined ? attached : undefined;
	}

	/** The types a pattern read of `namedGraph` reads from the attached store: that type where the store holds it, or else each type it holds that
	 *  no backing store does, so a read of a graph the attached store doesn't hold doesn't reach it. */
	private attachedGraphsOf(namedGraph: string | undefined): { store: IQuadStore; graphs: string[] } | undefined {
		const attached = this.attachedOf(namedGraph);
		if (attached === undefined) return undefined;
		const graphs = namedGraph === undefined ? [...attached.types].filter((type) => this.storeFor(type) === undefined) : [namedGraph];
		return { store: attached.store, graphs };
	}

	/** Returns the quads the attached store holds of `pattern`, apart from those of each record this store's own layer holds, which the
	 *  layer alone states. */
	private async attachedQuery(pattern: TQuadPattern): Promise<TQuad[]> {
		const attached = this.attachedGraphsOf(pattern.namedGraph);
		if (attached === undefined) return [];
		const read = await Promise.all(attached.graphs.map((namedGraph) => attached.store.query({ ...pattern, namedGraph })));
		return read.flat().filter((q) => !this.holds({ label: q.namedGraph, id: q.subject }));
	}

	/** Returns the quads of `pattern` this store's own layer holds, with those the attached store holds of the records the layer doesn't. */
	private async mergedQuery(pattern: TQuadPattern): Promise<TQuad[]> {
		const local = this.localQuery(pattern);
		const attached = await this.attachedQuery(pattern);
		return attached.length === 0 ? local : [...local, ...attached].sort((a, b) => a.timestamp - b.timestamp);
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

	create(node: TNode): Promise<string> {
		return this.writeOne({ verb: WRITE_VERB.create, node });
	}

	update(node: TNode, version: TReadVersion): Promise<string> {
		return this.writeOne({ verb: WRITE_VERB.update, node, version });
	}

	merge(node: TNode): Promise<string> {
		return this.writeOne({ verb: WRITE_VERB.merge, node });
	}

	/** Writes each unit through its verb, in their order, and returns how each ended. Each consecutive run of units one backing store
	 *  holds is written through that store's writeMany, in one transaction where the store offers one. A unit of this store's own
	 *  layer is written after the units before it, with the units beside it in one transaction where the layer has transactions. */
	async writeMany(units: readonly TUnitWrite[]): Promise<TUnitWritten[]> {
		return writeRouted(await this.routesOf(units), this.batchCommits());
	}

	/** Writes one unit as a batch of one, and returns the id of its record. Throws the unit's refusal. */
	private async writeOne(write: TUnitWrite): Promise<string> {
		const [route] = await this.routesOf([write]);
		if (route === undefined) throw new Error(`the write of ${String(write.node[NODE_KEY.type])} isn't routed`);
		return await writeRoutedOne(route);
	}

	/** Returns each unit of a batch with the store that writes it, or this store's own write of it, or what its refusal threw. A unit's
	 *  target may be written by an earlier unit of the batch, so each level bound reads the levels the batch writes first. */
	private async routesOf(units: readonly TUnitWrite[]): Promise<TRoutedUnit[]> {
		const planned = units.map((write) => this.plannedUnitOf(write));
		const batch = new Map<string, TPart>();
		for (const part of planned.flatMap((plan) => ("own" in plan ? plan.own.parts : []))) {
			const key = subjectKey(part.label, part.id);
			if (!batch.has(key)) batch.set(key, part);
		}
		return await Promise.all(planned.map((plan) => this.writeRouteOf(plan, batch)));
	}

	/**
	 * A unit of a batch as this store routes it: to the backing store that holds it, or to this store's own layer at its levels, or
	 * what its refusal threw. A backing store levels and bounds the units it holds, since it reads the level it holds each record at
	 * whatever the caller's level. A unit of this store's own layer is refused outside the call's audience before it is leveled, so a
	 * refusal of its level doesn't name the level of a record outside the audience.
	 */
	private plannedUnitOf(write: TUnitWrite): TPlannedUnit | { caught: unknown } {
		try {
			const unit = this.unitOf(write.verb, write.node, write.verb === WRITE_VERB.update ? write.version : undefined);
			const backing = this.backingOf(unit);
			if (backing !== undefined) return { write, through: backing };
			this.assertOwnUnitWritable(unit);
			return { own: unit };
		} catch (caught) {
			return { caught };
		}
	}

	/** A unit of a batch with the backing store that holds it, or this store's own write of it once its level bound holds, or what its
	 *  refusal threw. */
	private async writeRouteOf(plan: TPlannedUnit | { caught: unknown }, batch: ReadonlyMap<string, TPart>): Promise<TRoutedUnit> {
		if (!("own" in plan)) return plan;
		const unit = plan.own;
		try {
			await this.refuseLevelBreach(unit.parts, batch);
			return { own: () => this.writeOwn(unit), atOnce: () => this.writeOwnAtOnce(unit) };
		} catch (caught) {
			return { caught };
		}
	}

	/** Refuses a unit of this store's own layer that writes outside the call's audience, or at a level its writer may not write or
	 *  other than the level the layer holds its record at. A batch checks each unit as it plans the batch, so a refused unit's levels
	 *  aren't read as written; the write checks again in its transaction, where the levels it reads are the levels it writes over. */
	private assertOwnUnitWritable(unit: TUnitParts): void {
		this.assertUnitInAudience(unit);
		const rule: TLevelRule = this.levels === undefined ? SERVED_LEVELS : { declared: this.levels.declared, bound: this.levels.writeBound() };
		assertWrittenAt(unit.parts, rule, (part) => this.heldLevelOf(part));
	}

	/** Refuses a unit of a call confined to an audience that writes outside it. An update names a record it doesn't create, so a confined
	 *  update of a record this store doesn't hold is refused as one outside the audience is. The check precedes the version check, whose
	 *  refusal names whether the record is held. */
	private assertUnitInAudience(unit: TUnitParts): void {
		const audience = this.levels?.writeBound().audience;
		if (audience === undefined) return;
		if (unit.verb === WRITE_VERB.update && !this.holds(unit.record)) throw new Error(outsideAudience(unit.record.label, unit.record.id, audience));
		this.assertWritesInAudience(audienceWrites(unit.parts, audience, this.ownsEdge));
	}

	/** Refuses a part of `parts` read more widely than a record its bounding edge reaches, reading the level of a record `written`
	 *  holds, by its key, as that write states it. A store without levels holds what was served, and doesn't bound it. */
	private async refuseLevelBreach(parts: readonly TPart[], written: ReadonlyMap<string, TPart>): Promise<void> {
		if (!this.levels) return;
		const breach = await levelBoundBreach(parts, (name) => this.boundingLevelOf(written, name));
		if (breach !== undefined) throw levelBreachRefused(breach);
	}

	/** Makes each removal in order, several in one transaction where this store's own layer has transactions, and returns how each ended. */
	removeMany(removals: readonly TRemoval[]): Promise<TUnitRemoved[]> {
		const commits = this.batchCommits();
		return removeEach(this, removals, commits && { commits, atOnce: (removal) => this.removeAtOnce(removal) });
	}

	/** Returns the one backing store of every part of a unit, or undefined where this store's own layer holds them. Refuses a unit
	 *  whose parts more than one store holds, since a write reaches one store and a unit is written whole. */
	private backingOf({ record, parts }: TUnitParts): IQuadStore | undefined {
		const stores = new Set(parts.map(({ label }) => this.storeFor(label)));
		if (stores.size === 1) return this.storeFor(record.label);
		const held = parts.map(({ label }) => heldByStoreLabel(label, this.storeFor(label) !== undefined));
		throw new Error(ownedByDifferentStoresRefusal(record, held));
	}

	/** The unit a verb writes from a node, with its bodies. Throws where a part is of a type whose records this store derives. */
	private unitOf(verb: TWriteVerb, node: TNode, version: TReadVersion | undefined): TUnitParts {
		this.refuseAssumedWrite(String(node[NODE_KEY.type]), undefined);
		const unit = withBodies(unitParts(verb, this.attributed(verb, node), version, this.partDeclaration, this.levels?.currentStep()), this.partDeclaration);
		for (const part of unit.parts) {
			this.refuseDerived(part.label);
			refuseEngineWrite(this.partDeclaration(part.label), part.label, part.id);
			refuseLocalFileIdentity(part);
			this.observer?.wrote(part.label, part.id);
		}
		return unit;
	}

	/** Returns `node` attributed to its writer through each edge its type declares `recallBy` or `attributesWriter`, before its key derives its id, and an EARL
	 *  assertion with its maker and its mode as the call attributes them (`attributedAssertion`). An update of an assertion changes neither
	 *  where it leaves them out. A store without levels holds a copy of what a site served, as the site attributed it. */
	private attributed(verb: TWriteVerb, node: TNode): TNode {
		const { levels } = this;
		if (levels === undefined) return node;
		return attributedWrite(node, verb, this.partDeclaration(node["@type"]), writerOf(attributedFor(), levels.instancePrincipal), callAttribution(inCall()));
	}

	/** Refuses an automatic write of a claim of `parts` that a person corrected (`refuseCorrectedClaims`). A store without levels holds a
	 *  copy of what a site served, and a store that doesn't declare EARL assertions holds none. */
	private async refuseCorrectedClaims(parts: readonly TPart[]): Promise<void> {
		const writer = this.claimsWriter();
		if (writer !== undefined) await refuseCorrectedClaims(this, writer, callAttribution(inCall()), parts, this.partDeclaration);
	}

	/** Whether a write of `parts` reads corrections of a claim first (`refuseCorrectedClaims`). */
	private readsCorrections(parts: readonly TPart[]): boolean {
		const writer = this.claimsWriter();
		return writer !== undefined && automaticClaims(writer, callAttribution(inCall()), parts, this.partDeclaration).length > 0;
	}

	/** The writer of the call, or undefined in a store that doesn't check claims for corrections. */
	private claimsWriter(): ReturnType<typeof writerOf> | undefined {
		const { levels } = this;
		return levels === undefined || this.declarations?.().of(EARL_LABEL.assertion) === undefined ? undefined : writerOf(attributedFor(), levels.instancePrincipal);
	}

	/** Refuses a write that changes who a held record of `parts` is attributed to, for a caller the recall's rule refuses, and a new record
	 *  that doesn't name its maker. A store without levels holds a copy of what a site served, as the site attributed it. */
	private assertAttributionsKept(parts: readonly { part: TPart; held: boolean }[]): void {
		const { levels } = this;
		if (levels === undefined) return;
		for (const { part, held } of parts) {
			const edges = this.partDeclaration(part.label)?.edges;
			const rels = attributingRelsOf(edges);
			if (rels.length === 0) continue;
			const written = part.edges.filter(({ rel }) => rels.includes(rel));
			const heldIds = held ? [...this.quads.ofSubject(part.label, part.id)].filter(({ predicate }) => rels.includes(predicate)).map(({ object }) => String(object)) : [];
			const refusal = held
				? reattributionRefusal(
						part,
						heldIds,
						written.map(({ id }) => id),
						actingFor(),
					)
				: unattributedRefusal(
						part,
						edges,
						written.map(({ rel }) => rel),
						writerOf(attributedFor(), levels.instancePrincipal),
					);
			if (refusal !== undefined) throw refusal;
		}
	}

	/**
	 * Writes a unit into this store's own layer, and returns the id of its record. Each change of the unit is computed and checked
	 * first, against the verb's version, the step's contract and the types' unique sets, and then applied without an await, so a
	 * reader, a carry at a scenario's end or a backing registration during the write never reads a unit that is half written. The reads
	 * the changes are computed from and the changes are made in one transaction of the layer, so another process that writes the same
	 * file writes nothing between them.
	 */
	private async writeOwn(unit: TUnitParts): Promise<TWrittenRecord> {
		for (const check of this.awaitedChecks(unit)) await check();
		return this.applyOwnWhole(unit);
	}

	/** Writes a unit as `writeOwn` does, without an await, or returns undefined where one of the unit's checks awaits a read. */
	private writeOwnAtOnce(unit: TUnitParts): { done: TWrittenRecord } | undefined {
		return this.awaitedChecks(unit).next().done === true ? { done: this.applyOwnWhole(unit) } : undefined;
	}

	/** The checks of a unit that await a read, in the order they run: the digests its anchors name, each target a backing store holds, and
	 *  the corrections of the claims it writes. Each is read once the one before it passes, so an anchor into a Body the store doesn't
	 *  hold is refused as an edited Body's is. A unit that needs none is applied without an await. */
	private *awaitedChecks(unit: TUnitParts): Generator<() => Promise<void>, void> {
		const anchors = anchorWrites(unit);
		if (anchors.length > 0) yield () => assertAnchorsCurrent(unit, anchors, ({ id }) => heldDigestIn(this, id));
		for (const edge of this.unheldTargets(unit)) {
			yield async () => {
				if ((await this.storeFor(edge.label)?.versionOf(edge)) === null) unheldTarget(unit.record, edge);
			};
		}
		if (this.readsCorrections(unit.parts)) yield () => this.refuseCorrectedClaims(unit.parts);
	}

	/** Checks and applies a unit's changes in one transaction of the layer, and returns its written record. */
	private applyOwnWhole(unit: TUnitParts): TWrittenRecord {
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
		return this.atomically(() => this.applyOwn(unit, taken));
	}

	/** Checks and applies a unit's changes to this store's own layer, and returns its written record: the part of `applyOwnWhole` that
	 *  runs in the transaction. */
	private applyOwn(unit: TUnitParts, taken: () => ReturnType<typeof takenValues> | undefined): TWrittenRecord {
		this.assertOwnUnitWritable(unit);
		this.versions.check([{ name: unit.record, version: unit.version, held: this.holds(unit.record), taken }]);
		const parts = unit.parts.map((part) => ({ part: this.keepingForms(part), held: this.holds(part) }));
		this.assertOpensOutsideAudiences(parts);
		this.assertAttributionsKept(parts);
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
						unheld: (part) => ({ part, held: false }),
						at: () => levels.recordTime(),
					});
		const provenance: TProvenance | undefined = this.levels && { step: this.levels.currentStep() };
		// X-DECISION: a part that states what this layer holds of its record writes nothing and leaves the record's version, so a restated
		// record doesn't refuse the update of a writer that read it earlier.
		const changes = edited
			.filter(({ part, held }) => !(held && this.restatesHeld(part)))
			.map(({ part, held }) => {
				const stated = provenance === undefined ? part : withProvenance(part, held, provenance);
				return { name: { label: part.label, id: part.id }, changes: this.changesOf(stated, held) };
			});
		for (const { name, changes: of } of changes) this.assertUnique(name, of);
		this.apply(changes.flatMap(({ changes: of }) => of));
		for (const { name } of changes) this.versions.changed(name);
		return writtenRecordOf(unit.record, unit.parts, this.versions.of(unit.record, this.holds(unit.record)));
	}

	/** Refuses a unit with an edge to a record that the unit doesn't write and this store's own layer doesn't hold, where the edge
	 *  isn't declared a reference and a backing store doesn't hold the record's type. A reference isn't a held record, so only an edge
	 *  declared a reference reaches one. Returns the edges whose records a backing store may hold. */
	private unheldTargets({ record, parts }: TUnitParts): TUnitEdge[] {
		const unheld = parts
			.flatMap(({ edges }) => edges)
			.filter((edge) => edge.target !== EDGE_TARGET.reference && !parts.some(({ label, id }) => label === edge.label && id === edge.id) && !this.holds(edge));
		for (const edge of unheld) if (this.storeFor(edge.label) === undefined) unheldTarget(record, edge);
		return unheld;
	}

	/** Returns the level of `name` as a write's level bound reads it: the level the write gives a part it writes, the level this store's
	 *  own layer holds it at, or the level a backing store holds it at; undefined where a store doesn't hold it. */
	private async boundingLevelOf(parts: ReadonlyMap<string, TPart>, name: TRecordName): Promise<AccessLevel | undefined> {
		const written = parts.get(subjectKey(name.label, name.id));
		if (written !== undefined) return written.fields.accessLevel;
		if (this.holds(name)) return this.heldLevelOf(name);
		const held = await this.storeFor(name.label)?.get(name.id, LinkRelations.ACCESS_LEVEL.rel, name.label);
		return held === undefined || held === null ? undefined : AccessLevelSchema.parse(held);
	}

	/** Returns the version of a record's fields: in the backing store of its type, or in this store's own layer. */
	async versionOf(name: TRecordName): Promise<TReadVersion> {
		this.refuseDerived(name.label);
		const backing = this.storeFor(name.label);
		const version = backing ? await backing.versionOf(name) : this.versions.of(name, this.holds(name));
		this.observeRead(curieOf(name));
		return version;
	}

	async get(subject: string, predicate: string, namedGraph?: string): Promise<unknown | undefined> {
		this.observeRead(graphKeyOf(namedGraph));
		if (namedGraph) {
			const backing = this.storeFor(namedGraph);
			if (backing) return await backing.get(subject, predicate, namedGraph);
		}
		// This store's own layer is read first, through its smallest index of the pattern, the most recent quad first. That index
		// can hold quads of every graph, so each quad is matched against the whole pattern. Under `assuming`, the read composes the set.
		const seen = this.seen(undefined);
		const pattern = { subject, predicate, ...(namedGraph === undefined ? {} : { namedGraph }) };
		const candidates = callAssuming() === undefined ? [...this.quads.candidates(pattern)] : this.localQuery(pattern);
		for (let i = candidates.length - 1; i >= 0; i--) {
			const q = itemAt(candidates, i);
			if (matchesQuadPattern(q, pattern) && seen(q)) return q.object;
		}
		// A read that doesn't name a graph then reads each backing store, and then the attached store.
		const backed = namedGraph === undefined ? await this.getFromBackingStores(subject, predicate) : undefined;
		return backed === undefined ? this.getFromAttached(pattern) : backed;
	}

	/** Returns the most recent value the attached store holds of `pattern`'s subject and predicate, where this store's own layer doesn't hold
	 *  the record. */
	private async getFromAttached(pattern: TQuadPattern): Promise<unknown | undefined> {
		return (await this.attachedQuery(pattern)).sort((a, b) => a.timestamp - b.timestamp).at(-1)?.object;
	}

	private async getFromBackingStores(subject: string, predicate: string): Promise<unknown | undefined> {
		for (const store of this.allStores) {
			const result = await store.get(subject, predicate);
			if (result !== undefined) return result;
		}
		return undefined;
	}

	async query(pattern: TQuadPattern): Promise<TQuad[]> {
		this.observeRead(graphKeyOf(pattern.namedGraph));
		if (pattern.namedGraph) {
			const backing = this.storeFor(pattern.namedGraph);
			if (backing) return backing.query(pattern);
			return this.mergedQuery(pattern);
		}
		// A query that doesn't name a graph merges this store's own layer, every backing store and the attached store.
		const local = this.localQuery(pattern);
		const backingResults = await Promise.all([...this.allStores.map((s) => s.query(pattern)), this.attachedQuery(pattern)]);
		return [...local, ...backingResults.flat()].sort((a, b) => a.timestamp - b.timestamp);
	}

	// biome-ignore lint/suspicious/useAwait: a write, so a refused level rejects rather than throws, as setQuad states
	async clear(namedGraph?: string): Promise<void> {
		this.refuseAssumedWrite(graphKeyOf(namedGraph), undefined);
		refuseEngineWrite(this.partDeclaration(graphKeyOf(namedGraph)), graphKeyOf(namedGraph), undefined);
		this.observer?.wrote(graphKeyOf(namedGraph), undefined);
		if (namedGraph) {
			// A backing store holds what persists, so a clear removes only what this store's own layer holds.
			if (this.chain.routing.has(namedGraph)) return;
			this.removeQuads(this.removable([...this.quads.ofGraph(namedGraph)]));
		} else {
			this.removable([...this.quads]);
			this.quads.clear();
		}
	}

	/** Removes what `removal` names from the backing store of its type, or from this store's own layer: a record with each record
	 *  it owns, transitively, or one of its edges. */
	async remove(removal: TRemoval): Promise<void> {
		this.refuseUnremovable(removal);
		if (this.recalls(removal)) await this.assertRecallable(removal);
		const backing = this.storeFor(removal.label);
		if (backing) return await backing.remove(removal);
		for (const { backing: holder, part } of this.removeOwn(removal)) await holder.remove(part);
	}

	/** Makes a removal as `remove` does, without an await, or returns undefined where the removal reads who may recall the record, or may reach
	 *  a backing store. */
	private removeAtOnce(removal: TRemoval): { done: void } | undefined {
		if (this.recalls(removal) || this.chain.routing.size > 0) return undefined;
		this.refuseUnremovable(removal);
		this.removeOwn(removal);
		return { done: undefined };
	}

	/** Refuses a removal that no caller may make of a record of its type, and records the write for the feature that observes this store. */
	private refuseUnremovable({ label, id }: TRemoval): void {
		this.refuseAssumedWrite(label, id);
		refuseEngineWrite(this.partDeclaration(label), label, id);
		this.refuseDerived(label);
		this.observer?.wrote(label, id);
	}

	/** Whether a removal recalls a record whose type states who may. Removing the edge that names whoever made a record would leave it
	 *  unattributed, which any caller removes, so it is a recall too. */
	private recalls({ label, edge }: TRemoval): boolean {
		const rels = recallRelsOf(this.partDeclaration(label)?.edges);
		return rels.length > 0 && (edge === undefined || rels.includes(edge.rel));
	}

	/** Makes a removal in this store's own layer, and returns each record it owns that a backing store holds, for the caller to remove there. */
	private removeOwn(removal: TRemoval): TBackedPart[] {
		const { label, id, edge } = removal;
		const held = [...this.quads.ofSubject(label, id)];
		if (removal.reference === true) {
			if (this.holds(removal) || this.reached(removal)) return [];
			this.assertWritesInAudience([removal]);
			this.removeQuads(this.removableAtLevels(held.filter(marksReference)));
			return [];
		}
		if (edge !== undefined) {
			const { to } = edge;
			this.removeQuads(this.removable(held.filter((q) => q.predicate === edge.rel && q.objectType === to.label && q.object === to.id)));
			return [];
		}
		// The audience of the record and of each record it owns is checked before any of them is removed. The owner's audience edge
		// places what it owns in its audience, so a check after the owner's removal would read them as outside it.
		const audience = this.levels?.writeBound().audience;
		// A confined removal of a record this store doesn't hold is refused as one outside the audience is.
		if (audience !== undefined && held.length === 0) throw new Error(outsideAudience(label, id, audience));
		const { own, inBacking } = this.ownedClosure({ label, id });
		this.assertWritesInAudience(own);
		if (audience !== undefined) this.assertHoldersInAudience({ label, id }, audience);
		this.removeRecords(own);
		return inBacking;
	}

	/** Returns whether an edge of this store's own layer reaches the record `name` names. The layer doesn't index quads by their
	 *  object, so this reads each quad. */
	private reached({ label, id }: TRecordName): boolean {
		for (const q of this.quads) if (q.objectType === label && q.object === id) return true;
		return false;
	}

	/** Refuses the removal of a record its type attributes through an edge declared `recallBy`, for a caller other than the principal
	 *  the edge reaches or the instance acting as itself. */
	private async assertRecallable(name: TRecordName): Promise<void> {
		const rels = recallRelsOf(this.partDeclaration(name.label)?.edges);
		if (rels.length === 0) return;
		const attributed = (await Promise.all(rels.map((rel) => this.query({ subject: name.id, predicate: rel, namedGraph: name.label })))).flat().map(({ object }) => String(object));
		const refusal = recallRefusal(name, attributed, actingFor());
		if (refusal !== undefined) throw refusal;
	}

	/** Returns `name` and each record it owns, transitively: `own` holds those of this store's own layer, and `inBacking` those a backing
	 *  store holds, which this store doesn't read further. */
	private ownedClosure(name: TRecordName): { own: TRecordName[]; inBacking: TBackedPart[] } {
		const own = new Map<string, TRecordName>();
		const inBacking = new Map<string, TBackedPart>();
		for (let pending = [name], next = pending.pop(); next !== undefined; next = pending.pop()) {
			const key = subjectKey(next.label, next.id);
			if (own.has(key)) continue;
			const backing = this.storeFor(next.label);
			if (backing !== undefined) {
				inBacking.set(key, { backing, part: next });
				continue;
			}
			own.set(key, next);
			pending.push(...this.ownedBy(next));
		}
		return { own: [...own.values()], inBacking: [...inBacking.values()] };
	}

	/** Returns the records that the record `name` of this store's own layer owns. */
	private ownedBy({ label, id }: TRecordName): TRecordName[] {
		const owns = this.declarations?.().of(label)?.edges;
		return [...this.quads.ofSubject(label, id)]
			.filter((q) => q.objectType !== undefined && owns?.[q.predicate]?.owns === true)
			.map((q) => ({ label: String(q.objectType), id: String(q.object) }));
	}

	/** Removes the records `names` of this store's own layer in one transaction of the layer (`atomically`), so another process that reads
	 *  the layer's file never reads part of a removed record. */
	private removeRecords(names: readonly TRecordName[]): void {
		this.atomically(() => {
			for (const { label, id } of names) this.removeQuads(this.removableAtLevels([...this.quads.ofSubject(label, id)]));
		});
		for (const removed of names) this.versions.removed(removed);
	}

	async all(): Promise<TQuad[]> {
		this.observeRead(STORE_WIDE);
		const local = [...this.quads].filter(this.seen(undefined));
		const backingResults = await Promise.all([...this.allStores.map((s) => s.all()), this.attachedQuery({})]);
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
		for (const key of readKeysOf(query)) this.observeRead(key);
		if (query.label !== undefined && this.declarations?.().of(query.label)?.heldBy === HELD_BY.accessRing) return await this.readStoreAccess({ ...query, label: query.label });
		if (query.idPrefix !== undefined && query.types !== undefined) return await this.idPrefixRecords({ ...query, types: query.types });
		const routed = this.routeOf(query);
		if (routed) return await this.routedRecords(routed, query);
		return this.ownRecords(query, true);
	}

	/** Reads a page from `reader`, a store or reader the read routes to, and where the attached store holds the read's types, from both as
	 *  one page: what `reader` holds of a record is read where both hold it. Where `reader` holds none of the read's records, the attached
	 *  store's page is the page, so each order and offset reads exactly; else each reads the read's window and mergedPageOf merges them. */
	private async routedRecords(reader: TRecordReader, query: TGraphQuery): Promise<TRecordsPage> {
		const attached = this.attachedReaderOf(query);
		const own = await reader.readRecords(query);
		if (attached === undefined) return own;
		const { offset, skipCount } = statedQuery(query);
		if (own.total === 0 && (offset === 0 || skipCount !== true)) return await attached.readRecords(query);
		const window = mergedWindowOf(query);
		const [ownWindow, attachedWindow] = await Promise.all([window === query ? own : reader.readRecords(window), attached.readRecords(window)]);
		return attachedWindow.vertices.length === 0 ? own : mergedPageOf(ownWindow, attachedWindow, query);
	}

	/** The attached store where it holds a type a read reads, so a read of a type a backing store holds reads it beside that store. A term
	 *  isn't read from it, as this store's own layer doesn't search text. */
	private attachedReaderOf(query: TGraphQuery): IQuadStore | undefined {
		if (query.textQuery !== undefined) return undefined;
		const label = query.label ?? query.references?.label ?? query.referencedBy?.label;
		return this.attachedHolding([...(label === undefined ? [] : [label]), ...(query.types ?? []), ...(query.reachedFrom?.records.map((record) => record.label) ?? [])]);
	}

	/** The attached store where it holds one of `types`. */
	private attachedHolding(types: readonly string[]): IQuadStore | undefined {
		const { attached } = this.chain;
		return attached !== undefined && types.some((type) => attached.types.has(type)) ? attached.store : undefined;
	}

	/** Reads an `idPrefix` read from each store that holds some of its types, each over the types it holds, as one page in the read's order. */
	private async idPrefixRecords(query: TGraphQuery & { types: string[] }): Promise<TRecordsPage> {
		const byReader = Map.groupBy(query.types, (type) => this.readerOf(type));
		const pages = await Promise.all(
			[...byReader].map(([reader, types]) => (reader === undefined ? this.ownRecords({ ...query, types }, true) : this.routedRecords(reader, { ...query, types }))),
		);
		return byReader.size === 1 ? itemAt(pages, 0) : idPrefixPageOf(pages, query);
	}

	/** Serves the reads of a type declared `heldBy: access ring` (`StoreAccess`) from the bounded in-memory access ring without recording self-reads. */
	private async readStoreAccess(query: TGraphQuery & { label: string }): Promise<TRecordsPage> {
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
		// The access ring is one type, so a read of each type's first records reads its first `bound.limit`.
		const { limit } = query.bound;
		const entries = await this.recentAccess({ limit, since, scope, accessLevel: query.accessLevel });
		const { declarations } = this;
		const vertices = entries.map((entry, idx) => {
			const id = `${entry.kind}:${entry.label}:${entry.id}:${entry.at}:${idx}`;
			// A store that names its records states each access's record IRI, as it states every record's, so a reader names it.
			return {
				...(declarations === undefined ? {} : { "@id": declarations().idOf({ label: query.label, id, fields: {}, edges: [], level: entry.accessLevel }) }),
				"@type": query.label,
				[STORE_ACCESS_FIELD.id]: id,
				[STORE_ACCESS_FIELD.accessKind]: entry.kind,
				[STORE_ACCESS_FIELD.accessedLabel]: entry.label,
				[STORE_ACCESS_FIELD.accessedId]: entry.id,
				[STORE_ACCESS_FIELD.generatedAtTime]: new Date(entry.at).toISOString(),
				[STORE_ACCESS_FIELD.accessLevel]: entry.accessLevel,
			};
		});
		return { vertices, total: vertices.length, saturated: false, order: [] };
	}

	/** Reads a page of this store's own layer. A held record crosses into code only where its type's schema parses it: here, where
	 *  `parsed` holds, and in a typed read, which parses the record it returns, so a record is parsed once. */
	private async ownRecords(query: TGraphQuery, parsed: boolean): Promise<TRecordsPage> {
		const declarations = this.declarations;
		if (!declarations) throw new Error("this store doesn't hold the declarations of its types, so it doesn't read records by type; build it with the declarations it reads");
		const declared = declarations();
		const held = recordsOfQuads(await quadsOfRead(query, (pattern) => this.mergedQuery(pattern), declared));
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

	async readRecord<S extends z.ZodType>(type: TRecordType<S>, id: string, accessLevel: AccessQueryLevel): Promise<z.output<S> | undefined> {
		this.observeRead(curieOf({ label: type.label, id }));
		const backing = this.storeFor(type.label);
		if (backing) {
			const held = await backing.readRecord(type, id, accessLevel);
			const attached = this.attachedHolding([type.label]);
			return held !== undefined || attached === undefined ? held : await attached.readRecord(type, id, accessLevel);
		}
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
				const vertices = await readUpTo(reader, { accessLevel, label, named: [...ids] }, ids.size);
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
		// A type no store routes and this store's own layer holds no quad of holds no record, as a domain's type before its first write.
		const owned = new Set(this.quads.graphs());
		const types = query.types?.filter((type) => this.storeFor(type) !== undefined || owned.has(type));
		const stores = types ? [...new Set(types.map((type) => this.storeFor(type)))] : this.allStores;
		if (stores.length > 1) throw new Error(termSpansStoresRefusal(types, stores.length));
		return stores[0];
	}

	/**
	 * Reads a sample of each type. Every backing store samples its own records, through its engine's query. This store's
	 * own layer samples each requested type in memory, reading only that type's quads. A store doesn't read every quad to
	 * slice a sample.
	 */
	async getClusteredQuads(opts: TClusteredQuadsOpts): Promise<TClusteredQuads> {
		this.observeRead(STORE_WIDE);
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
		const backingResults = await Promise.all([...backing.map((s) => s.getClusteredQuads(opts)), ...peers.map((f) => f.getClusteredQuads(opts)), this.attachedSample(opts)]);
		for (const r of backingResults) {
			for (const quad of r.quads) allQuads.push(quad);
			for (const c of r.clusters) mergeCluster(c);
		}

		const seen = this.seen(opts.accessLevel);
		const held = opts.types === undefined ? [...this.quads] : opts.types.flatMap((type) => [...this.quads.ofGraph(type)]);
		// A read of the fields a graph view draws states them of every type whose declaration names them. A type this store doesn't
		// declare, or whose declaration names no properties and no categories, states whole: only a declaration names the fields to keep.
		const statedFields =
			opts.records === "drawn"
				? (type: string): readonly string[] | undefined => {
						const declaration = this.declarations?.().of(type);
						return declaration === undefined ? undefined : declarationSnapshotFields(type, declaration);
					}
				: undefined;
		const localClustered = sliceOnlyPerType(held.filter(seen), opts.perTypeLimit, allQuads, (type) => this.declarations?.().of(type), opts.only, statedFields);
		allQuads.push(...localClustered.quads);
		for (const c of localClustered.clusters) mergeCluster(c);

		allQuads.sort((a, b) => a.timestamp - b.timestamp);
		return { quads: allQuads, clusters: [...clustersByType.values()] };
	}

	/** Returns the attached store's sample of the types `opts` reads that it holds, apart from the quads of each record this store's own layer
	 *  holds, or no sample where it holds none of them. */
	private async attachedSample(opts: TClusteredQuadsOpts): Promise<TClusteredQuads> {
		const attached = this.attachedGraphsOf(undefined);
		const types = attached === undefined ? [] : opts.types === undefined ? attached.graphs : opts.types.filter((type) => attached.graphs.includes(type));
		if (attached === undefined || types.length === 0) return { quads: [], clusters: [] };
		const sample = await attached.store.getClusteredQuads({ ...opts, types });
		return { ...sample, quads: sample.quads.filter((q) => !this.holds({ label: q.namedGraph, id: q.subject })) };
	}

	density(query: TDensityQuery): Promise<TDensityResult> {
		return densityOverQuadStore(this, query);
	}

	async distinctPropertyValues(label: string, property: string): Promise<TDistinctValues> {
		this.observeRead(label);
		const backing = this.storeFor(label);
		if (backing) return backing.distinctPropertyValues(label, property);
		const quads = await this.query({ predicate: property, namedGraph: label });
		return distinctOf(quads.map((q) => String(q.object)));
	}

	async recentAccess(opts: TRecentAccessOpts): Promise<TAccessEntry[]> {
		this.observeRead(STORE_WIDE);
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
