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
import { actingFor, callAttribution, inCall } from "../../domains/capability-context.js";
import { attributingRelsOf, misattributionRefusal, recallRefusal, recallRelsOf, writingCall, type TWriter } from "../../records/derivations/recall.js";
import { recordWriterOf } from "../../domains/domain-topology.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { automaticClaims, refuseCorrectedClaims } from "../../records/pipelines/corrections.js";
import { boundingEdgesOf, opensHeld, refuseBreach, restrictedPart, type THeldBound } from "../../records/derivations/level-bounds.js";
import { audienceWrites, writtenInto } from "../../records/derivations/audience-writes.js";
import * as z from "zod";
import { schemaRecord } from "../../domains/json-text.js";
import { itemAt } from "../../domains/item-at.js";
import {
	SHARED_GRAPH,
	assertRegisteredSchema,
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
	CHANGES_ANNOUNCED,
	type TChangesAnnounced,
} from "../domains/quad-types.js";
import type { IQuadLayer, IQuadStore, TFederatedGraphSource, TStoreLevels } from "../ports.js";
import { OBSERVED, STORE_WIDE, type TStoreObserver } from "../../actuality/domains/feature-trace.js";
import { graphKeyOf, readKeysOf } from "../../actuality/derivations/store-keys.js";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	AccessQuery,
	HELD_BY,
	LinkRelations,
	placesInCollection,
	readsEveryRecord,
	statedLevel,
	type AccessLevel,
	type AccessQueryLevel,
	PROVENANCE_RELS,
	INFLUENCE_LABEL,
} from "../../domains/resources.js";
import { storedFieldsOf } from "../../records/derivations/bodies.js";
import { anchorWrites, assertAnchorsCurrent, heldDigestIn } from "../../records/pipelines/anchor-digests.js";
import { outsideAudience } from "../../domains/actions.js";
import {
	distinctOf,
	idPrefixPageOf,
	quadsInWindow,
	offeredLinksOf,
	readFromRecords,
	recordsOfQuads,
	targetsFirst,
	type THeldRecord,
	type TReadDeclarations,
} from "../../records/derivations/read-records.js";
import { heldLevels, quadsOfRead, readOneOver, recordsNamed, unreadRecords, withHeldCards, type TRecordReader } from "../../records/pipelines/record-reads.js";
import { readIdOf } from "../../records/derivations/record-iri.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { densityOverQuadStore } from "../../records/pipelines/record-density.js";
import { declarationSnapshotFields } from "../derivations/snapshot-fields.js";
import { sliceOnlyPerType } from "../derivations/quad-sample.js";
import { HYPERMEDIA } from "../../domains/protocol.js";
import {
	curieOf,
	NODE_KEY,
	takenValues,
	recordKey,
	type TReadVersion,
	type TRecordName,
	type TRemoval,
	type TUnitWrite,
	type TUnitRemoved,
	type TUnitWritten,
	type TStoredRecord,
	type TWrittenRecord,
	marksReference,
} from "../../records/domains/unit.js";
import { removeEach, writeRouted, writeRoutedOne, type TOwnWritten, type TRoutedUnit } from "../../records/pipelines/write-many.js";
import {
	answeredRecord,
	comparesHeld,
	leveledUnit,
	SERVED_LEVELS,
	unheldWrite,
	writesHeldRecord,
	writtenRecordOf,
	type TLevelRule,
} from "../../records/derivations/write-levels.js";
import { EDGE_TARGET, edgesStating, withTheirParts } from "../../records/derivations/edge-declarations.js";
import { nodeOf, recordNode, type TPart, type TStatedPart, type TStatedUnit, type TUnitEdge, type TUnitParts } from "../../records/derivations/unit-parts.js";
import { copiesRecords, runEngineCopy } from "../../records/domains/engine-writes.js";
import { RecordVersions } from "../../records/pipelines/record-versions.js";
import { assertWritesWithin } from "../../records/pipelines/step-writes.js";
import { influenceParts, influencesOfWrite } from "../../records/derivations/provenance.js";
import { heldPart, RecordChanges, type TOwner } from "../../records/derivations/record-changes.js";
import { ACCESS_SCOPE, STORE_ACCESS_FIELD, storeAccessId, type THeldAccess, type TRecentAccessOpts } from "../../records/domains/access-ring.js";
import { OwnLayerStore, type TStoreChain } from "./own-layer-store.js";

export { newStoreChain } from "./own-layer-store.js";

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
/** The field of a registration that names the types it routes. */
const ROUTED_TYPES_FIELD = "types";
/** The issue of a registration that routes a type without its parts, or without a type whose held records own the routed ones. */
export const ROUTED_APART_ISSUE = "routed-apart-from-its-parts";
/** The refusal of a registration that routes `routed` to a store and leaves `apart` in another, whose records own the routed ones or are their parts. */
export const routedApartRefusal = (routed: readonly string[], apart: readonly string[]): string =>
	`a record and its parts are held by one store, since a change of a part is a change of the record. ${apart.join(", ")} would be held apart from ${routed.join(", ")}, so route them together: ${[...routed, ...apart].join(", ")}`;
/** The issue of a registration that routes a type whose records an instance alone writes to a store that another instance serves. */
export const ROUTED_AWAY_ISSUE = "routed-away-from-its-writer";
/** The refusal of a registration that routes `kept`, types whose records this instance's engine or its own steps alone write, to a store that another instance serves. */
export const routedAwayRefusal = (kept: readonly string[]): string =>
	`this instance alone writes its ${kept.join(", ")} records and reads them as its own, so they stay in its own store. Leave ${kept.join(", ")} out of the types to route`;
/** The refusal of a second source for a site that is already federated. */
export const federatedSiteRefusal = (site: string): string => `a source for site ${site} is already federated; unfederate it before federating another`;
/** The refusal of a term whose types are held by more than one store, naming the types when the term states them. */
export const termSpansStoresRefusal = (types: readonly string[] | undefined, stores: number): string =>
	`a term reads the types of one store, and ${types ? `the types ${types.join(", ")}` : "the types this store routes"} are held by ${stores} stores: name the types of one store in types`;
/** Refuses a unit whose record holds an edge to a record the store doesn't hold, where the edge isn't declared a reference. */
function unheldTarget(record: TRecordName, edge: TUnitEdge): never {
	throw new Error(unheldTargetRefusal(record, edge.rel, edge));
}

/** A part of a write, with whether this store's own layer holds its record. */
type THeldPart = { readonly part: TPart; readonly held: boolean };

/** A record that a record of this store's own layer owns, with the backing store that holds it. */
type TBackedPart = { backing: IQuadStore; part: TRecordName };

export class QuadStore extends OwnLayerStore implements IQuadStore {
	private readonly versions = new RecordVersions();
	/** The trace of the feature in flight, in which this store records each read and write (L5), where a feature observes it. */
	private observing: TStoreObserver | undefined;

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
		this.observing = observer;
	}

	protected observer(): TStoreObserver | undefined {
		return this.observing;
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

	/** Refuses also a write of a type whose records this store derives (`refuseDerived`). */
	protected override refuseUnwritable(name: { label: string; id?: string }, changed: readonly string[], removes = false): void {
		super.refuseUnwritable(name, changed, removes);
		this.refuseDerived(name.label);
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
	 *  store's own layer holds of those graphs move into the backing store as whole records, so a later write reads them there.
	 *  A moved record keeps the activities that wrote it, since a move isn't a version of it. */
	// C-DECISION: a store another instance serves states itself what writes a record there, so a record moved into one names this instance's work there as its writer, as each record this
	// instance writes there does. It refuses a record whose key reads the step that generated it, so it isn't registered for that type once this store holds such records.
	async registerStore(store: IQuadStore, namedGraphs: string[]): Promise<void> {
		const kept = store.isRemote ? namedGraphs.filter((label) => recordWriterOf(this.partDeclaration(label) ?? {}) !== undefined) : [];
		if (kept.length > 0) throw refusalError(fieldRefusal(ROUTED_TYPES_FIELD, ROUTED_AWAY_ISSUE), routedAwayRefusal(kept));
		const backed = await this.heldInBacking(namedGraphs);
		// Nothing awaits from this check until the types are routed, so a write in progress is applied before the check reads it, or finds the route.
		const apart = this.apartFrom(store, namedGraphs, backed);
		if (apart.length > 0) throw refusalError(fieldRefusal(ROUTED_TYPES_FIELD, ROUTED_APART_ISSUE), routedApartRefusal(namedGraphs, apart));
		// The store writes a reference with the edge that reaches it, so a reference this one marks isn't moved as a record.
		const held = targetsFirst(recordsOfQuads(namedGraphs.flatMap((ng) => [...this.quads.ofGraph(ng)].filter((q) => !marksReference(q)))));
		const earlier = namedGraphs.map((ng) => ({ ng, routed: this.chain.routing.get(ng) }));
		for (const ng of namedGraphs) this.chain.routing.set(ng, store);
		// A store that refuses a record this one holds isn't registered: this one keeps every record it holds and each type the route it had, so the
		// next write of one of them reads it where it is held, and the caller receives the store's refusal.
		try {
			for (const { label, id, fields, edges, level } of held) {
				const stated = store.isRemote ? edges.filter(({ rel }) => !PROVENANCE_RELS.has(rel)) : edges;
				const node = nodeOf(label, { ...recordNode(fields, stated), [this.idField(label)]: id, [LinkRelations.ACCESS_LEVEL.rel]: statedLevel(level) });
				await (store.isRemote ? store.merge(node) : runEngineCopy(() => store.merge(node)));
			}
		} catch (err) {
			for (const { ng, routed } of earlier) routed === undefined ? this.chain.routing.delete(ng) : this.chain.routing.set(ng, routed);
			throw err;
		}
		for (const ng of namedGraphs) this.quads.removeWhere(this.quads.ofGraph(ng), () => true);
	}

	/** Returns those of `labels` whose records a backing store holds. */
	private async heldInBacking(labels: readonly string[]): Promise<ReadonlySet<string>> {
		const asInstance = this.levels?.asInstance ?? ((read) => read());
		const held = new Set<string>();
		for (const label of labels.filter((routed) => this.storeFor(routed) !== undefined))
			if ((await asInstance(() => readOneOver(this, { label, accessLevel: AccessQuery.all }, 0))).length > 0) held.add(label);
		return held;
	}

	/** Returns the types that a route of `labels` to `store` would hold apart from them: each type of their parts, and each type whose held records own parts of theirs, where a backing store holds
	 *  records of the types `backed`. A type that could own one and doesn't yet stays where it is, and a write of such a record is refused as one that two stores would hold. */
	private apartFrom(store: IQuadStore, labels: readonly string[], backed: ReadonlySet<string>): string[] {
		const types = this.declarations?.().types ?? [];
		const edgesOf = (label: string) => this.partDeclaration(label)?.edges;
		// C-DECISION: a backing store reads its quads by a record, so where one holds the owner's type and holds a part, the owner is taken as one that owns it.
		const owns = (label: string, rel: string, part: string): boolean =>
			this.storeFor(label) === undefined ? [...this.quads.ofGraph(label)].some(({ predicate }) => predicate === rel) : backed.has(part);
		const owners = labels.flatMap((part) => edgesStating("owns", part, types, edgesOf).flatMap(({ label, rel }) => (owns(label, rel, part) ? [label] : [])));
		return [...new Set([...withTheirParts(labels, edgesOf), ...owners])].filter(
			(label) => types.includes(label) && !labels.includes(label) && this.storeFor(label) !== store && this.derivedReaderOf(label) === undefined,
		);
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

	/** Writes each unit through its verb, in their order, and returns how each ended. Each consecutive run of units one backing store
	 *  holds is written through that store's writeMany, in one transaction where the store offers one. A unit of this store's own
	 *  layer is written after the units before it, with the units beside it in one transaction where the layer has transactions. */
	writeMany(units: readonly TUnitWrite[]): Promise<TUnitWritten[]> {
		return writeRouted(
			units.map((write) => this.unitRouteOf(write)),
			this.batchCommits(),
		);
	}

	/** Writes one unit as a batch of one, and returns the id of its record. Throws the unit's refusal. */
	protected async writeOne(write: TUnitWrite): Promise<string> {
		return await writeRoutedOne(this.unitRouteOf(write));
	}

	/** Returns a unit with the backing store that holds it, or this store's own write of it, or what its refusal threw. The store that writes a
	 *  unit checks it over what the units before it left. */
	private unitRouteOf(write: TUnitWrite): TRoutedUnit {
		try {
			const unit = this.unitOf(write);
			const backing = this.backingOf(unit);
			return backing === undefined ? { own: () => this.writeOwn(unit, write), atOnce: () => this.writeOwnAtOnce(unit) } : { write, through: backing };
		} catch (caught) {
			return { caught };
		}
	}

	/** Returns a unit of this store's own layer with each level a merge keeps read from the layer. Refuses one that writes outside the call's
	 *  audience, or at a level its writer may not write. The audience is checked before the levels, so a refusal of a level doesn't name the
	 *  level of a record outside it. */
	private writableOwnUnit(unit: TStatedUnit): TUnitParts {
		this.assertUnitInAudience(unit);
		return this.leveledOwnUnit(unit);
	}

	/** Returns a unit with the level each part is written at in this store's own layer (`leveledUnit`). */
	private leveledOwnUnit(unit: TStatedUnit): TUnitParts {
		return leveledUnit(unit, this.levelRule(), (name) => this.recordLevelOf(name));
	}

	/** The rule this store checks the level of each part by. */
	private levelRule(): TLevelRule {
		return this.levels === undefined ? SERVED_LEVELS : { declared: this.levels.declared, bound: this.levels.writeBound(), copies: copiesRecords() };
	}

	/** Returns the level this store's own layer holds a record at, or undefined where it holds none or a reference alone. */
	private recordLevelOf(name: TRecordName): AccessLevel | undefined {
		return this.holds(name) ? this.heldLevelOf(name) : undefined;
	}

	/** Refuses a unit of a call confined to an audience that writes outside it. A unit that writes only a held record, such as an update,
	 *  is refused as one outside the audience is where this store doesn't hold the record. The check precedes the version check, whose
	 *  refusal names whether the record is held. */
	private assertUnitInAudience(unit: TStatedUnit): void {
		const { audience, records } = { ...this.levels?.writeBound() };
		if (audience === undefined) return records === undefined ? undefined : this.assertWritesNamed(writtenInto(unit.parts, this.ownsEdge), records);
		if (writesHeldRecord(unit) && !this.holds(unit.record)) throw unheldWrite(unit.record, outsideAudience(unit.record.label, unit.record.id, audience));
		this.assertWritesInAudience(audienceWrites(unit.parts, audience, this.ownsEdge));
	}

	/** Refuses a part of `parts` read more widely than a record its bounding edge reaches, reading the level of a target a backing store holds
	 *  from `backed`, by its typed CURIE. A store without levels holds what was served, and doesn't bound it. */
	private assertLevelsBounded(parts: readonly TPart[], backed: ReadonlyMap<string, AccessLevel>): void {
		if (!this.levels) return;
		refuseBreach(parts, {
			levelOf: (name) => (this.holdsRead(name) ? this.heldLevelOf(name) : backed.get(curieOf(name))),
			heldLevelOf: (name) => this.recordLevelOf(name),
			heldBounds: (name) => this.heldBounds(name, backed),
			copies: copiesRecords(),
			bound: this.levels.writeBound(),
		});
	}

	/** The records of a backing store that bound the levels of a unit: each that a bounding edge the unit states reaches, and each that a
	 *  bounding edge this store's own layer holds reaches, of a part the unit opens. */
	private backedBounds(unit: TStatedUnit): TRecordName[] {
		if (this.chain.routing.size === 0) return [];
		const bounded = unit.parts.some(({ label }) => this.boundingRels(label).size > 0);
		const opened = bounded ? this.writableOwnUnit(unit).parts.filter((part) => opensHeld(part, this.recordLevelOf(part))) : [];
		return [...boundingEdgesOf(unit.parts), ...opened.flatMap((part) => this.heldBoundingEdges(part))].filter(({ label }) => this.storeFor(label) !== undefined);
	}

	/** Returns the level of each record of a backing store that bounds a unit's levels, where the caller reads it, by its typed CURIE. */
	private async backedLevels(unit: TStatedUnit): Promise<ReadonlyMap<string, AccessLevel>> {
		const held = await heldLevels(this, this.backedBounds(unit));
		return new Map([...held].flatMap(([curie, level]): [string, AccessLevel][] => (level === undefined ? [] : [[curie, level]])));
	}

	/** Returns those of `names` that a backing store holds a record of and the call doesn't read there. A store without levels doesn't bound its reader. */
	protected async unreadElsewhere(names: readonly TRecordName[]): Promise<ReadonlySet<string>> {
		const backed = names.filter(({ label }) => this.storeFor(label) !== undefined);
		return this.levels === undefined ? new Set() : await unreadRecords(this, backed, this.levels.asInstance);
	}

	/** Makes each removal in order, several in one transaction where this store's own layer has transactions, and returns how each ended. */
	removeMany(removals: readonly TRemoval[]): Promise<TUnitRemoved[]> {
		const commits = this.batchCommits();
		return removeEach(this, removals, commits && { commits, atOnce: (removal) => this.removeAtOnce(removal) });
	}

	/** Returns the one backing store of every part of a unit, or undefined where this store's own layer holds them. Refuses a unit
	 *  whose parts more than one store holds, a part it states by a reference included, since a write reaches one store and a unit is written whole. */
	private backingOf({ record, parts }: TStatedUnit): IQuadStore | undefined {
		const labels = [...new Set(parts.flatMap(({ label, edges }) => [label, ...edges.flatMap(({ owns, label: owned }) => (owns === true ? [owned] : []))]))];
		if (new Set(labels.map((label) => this.storeFor(label))).size === 1) return this.storeFor(record.label);
		const held = labels.map((label) => heldByStoreLabel(label, this.storeFor(label) !== undefined));
		throw new Error(ownedByDifferentStoresRefusal(record, held));
	}

	/** Refuses an automatic write of a claim of `parts` that a person corrected (`refuseCorrectedClaims`). A store without levels holds a
	 *  copy of what a site served, and a store that doesn't declare EARL assertions holds none. */
	private async refuseCorrectedClaims(parts: readonly TPart[]): Promise<void> {
		const writer = this.claimsWriter();
		if (writer !== undefined) await refuseCorrectedClaims(this, writer, callAttribution(inCall()), parts, this.partDeclaration);
	}

	/** Whether a write of `parts` reads corrections of a claim first (`refuseCorrectedClaims`). */
	private readsCorrections(parts: readonly TStatedPart[]): boolean {
		const writer = this.claimsWriter();
		return writer !== undefined && automaticClaims(writer, callAttribution(inCall()), parts, this.partDeclaration).length > 0;
	}

	/** The writer of the call, or undefined in a store that doesn't check claims for corrections. */
	private claimsWriter(): TWriter | undefined {
		return this.declarations?.().of(EARL_LABEL.assertion) === undefined ? undefined : this.writerOfCall();
	}

	/** Refuses a write that changes who a held record of `parts` is attributed to, for a caller the recall's rule refuses, and a new record
	 *  that doesn't name its maker. A store without levels holds a copy of what a site served, as the site attributed it. */
	private assertAttributionsKept(parts: readonly { part: TPart; held: boolean }[]): void {
		const writer = this.writerOfCall();
		if (writer === undefined) return;
		for (const { part, held } of parts) {
			const edges = this.partDeclaration(part.label)?.edges;
			const rels = attributingRelsOf(edges);
			if (rels.length === 0) continue;
			const heldIds = held ? this.attributions(part, rels) : undefined;
			const refusal = misattributionRefusal(part, edges, part.edges, heldIds, { acting: actingFor(), writer, read: this.readsLevel(part.label, this.recordLevelOf(part)) });
			if (refusal !== undefined) throw refusal;
		}
	}

	/** Returns the ids of the principals that this store's own layer attributes the record `name` to through the edges `rels`. */
	private attributions({ label, id }: TRecordName, rels: readonly string[]): string[] {
		return rels.length === 0 ? [] : [...this.quads.ofSubject(label, id)].filter(({ predicate }) => rels.includes(predicate)).map(({ object }) => String(object));
	}

	/**
	 * Writes a unit into this store's own layer, and returns the id of its record. Each change of the unit is computed and checked
	 * first, against the verb's version, the step's contract and the types' unique sets, and then applied without an await, so a
	 * reader, a carry at a scenario's end or a backing registration during the write never reads a unit that is half written. The reads
	 * the changes are computed from and the changes are made in one transaction of the layer, so another process that writes the same
	 * file writes nothing between them. A store can be registered while a check awaits a read, so the route is read again where nothing
	 * awaits, and a unit whose type was routed since is returned with the store that checks and writes it.
	 */
	private async writeOwn(unit: TStatedUnit, write: TUnitWrite): Promise<TOwnWritten> {
		// A unit is refused outside the caller's audience or its levels before a check that reads what the store holds.
		this.writableOwnUnit(unit);
		for (const check of this.awaitedChecks(unit)) await check();
		const backed = await this.backedLevels(unit);
		const through = this.backingOf(unit);
		return through === undefined ? this.applyOwnWhole(unit, backed) : { write, through };
	}

	/** Writes a unit as `writeOwn` does, without an await, or returns undefined where one of the unit's checks awaits a read, or where its type was routed to another store since. */
	private writeOwnAtOnce(unit: TStatedUnit): { done: TWrittenRecord } | undefined {
		return this.backingOf(unit) === undefined && this.backedBounds(unit).length === 0 && this.awaitedChecks(unit).next().done === true
			? { done: this.applyOwnWhole(unit, new Map()) }
			: undefined;
	}

	/** The checks of a unit that await a read, in the order they run: the digests its anchors name, each target a backing store holds, and
	 *  the corrections of the claims it writes. Each is read once the one before it passes, so an anchor into a Body the store doesn't
	 *  hold is refused as an edited Body's is. A unit that needs none is applied without an await. */
	private *awaitedChecks(unit: TStatedUnit): Generator<() => Promise<void>, void> {
		const anchors = anchorWrites(unit, this.partDeclaration);
		if (anchors.length > 0) yield () => assertAnchorsCurrent(unit, anchors, ({ id }) => heldDigestIn(this, id));
		for (const edge of this.unheldTargets(unit)) {
			yield async () => {
				if ((await this.storeFor(edge.label)?.versionOf(edge)) === null) unheldTarget(unit.record, edge);
			};
		}
		if (this.readsCorrections(unit.parts)) yield () => this.refuseCorrectedClaims(this.leveledOwnUnit(unit).parts);
	}

	/** Checks and applies a unit's changes in one transaction of the layer, and returns its written record. `backed` holds the level of each
	 *  record of a backing store its bounding edges reach. */
	protected applyOwnWhole(unit: TStatedUnit, backed: ReadonlyMap<string, AccessLevel>): TWrittenRecord {
		const recordPart = unit.parts.find(({ label, id }) => label === unit.record.label && id === unit.record.id);
		const sets = this.declarations?.().of(unit.record.label)?.unique;
		const taken = () =>
			recordPart === undefined || sets === undefined || !this.readsLevel(unit.record.label, this.recordLevelOf(unit.record))
				? undefined
				: takenValues(
						sets,
						(field) => recordPart.fields[field],
						(field) => this.propertyQuad(unit.record, field)?.object,
					);
		return answeredRecord(
			this.atomically(() => this.applyOwn(unit, taken, backed)),
			unit.record.label,
			this.levelRule().bound,
		);
	}

	/** Checks and applies a unit's changes to this store's own layer, and returns its written record: the part of `applyOwnWhole` that
	 *  runs in the transaction. */
	private applyOwn(stated: TStatedUnit, taken: () => ReturnType<typeof takenValues> | undefined, backed: ReadonlyMap<string, AccessLevel>): TStoredRecord {
		const unit = this.writableOwnUnit(stated);
		this.versions.check([{ name: unit.record, version: unit.version, held: comparesHeld(stated, this.levelRule(), this.recordLevelOf(unit.record)), taken }]);
		const heldBefore = this.holds(unit.record);
		const parts = unit.parts.map((part) => ({ part: this.keepingForms(part), held: this.holds(part) }));
		this.assertLevelsBounded(unit.parts, backed);
		this.assertOpensOutsideAudiences(parts);
		this.assertAttributionsKept(parts);
		if (this.levels)
			assertWritesWithin(
				parts.map(({ part }) => this.partChanges(part)),
				this.levels.stepWrites(),
				this.partDeclaration,
			);
		// C-DECISION: a record that moves to another level with the record that owns it, or that it depends on, isn't linked to the write's activity: the
		// record its writer moved is, and a reader reaches it from there.
		this.change(
			parts,
			this.movedWith(unit.parts).map((part) => ({ part, held: true })),
		);
		return writtenRecordOf(unit.record, unit.parts, this.versions.of(unit.record, this.holds(unit.record)), heldBefore);
	}

	/** Makes the changes that `parts` state in this store's own layer, and those of `moved`, which take no link to their writer, with the removal of the record `removed`, where it is stated,
	 *  from each record that owns it. A store with levels holds its records as their record, and derives what each change leaves (`RecordChanges`). A store without them, a page's or another
	 *  instance's copy, holds each record as it was served. */
	private change(parts: readonly THeldPart[], moved: readonly THeldPart[] = [], removed?: TRecordName): void {
		const { levels } = this;
		const written = levels === undefined ? parts : this.changed(parts, levels, removed);
		const influences =
			levels === undefined
				? []
				: this.unheldInfluences(
						written.flatMap(({ part }) => part.edges),
						levels.recordTime,
					);
		// X-DECISION: a part that states what this layer holds of its record writes nothing and leaves the record's version, so a restated
		// record doesn't refuse the update of a writer that read it earlier.
		const changes = [...influences, ...written, ...moved]
			.filter(({ part, held }) => !(held && this.restatesHeld(part)))
			.map(({ part, held }) => ({ name: { label: part.label, id: part.id }, changes: this.changesOf(part, held) }));
		for (const { name, changes: of } of changes) this.assertUnique(name, of);
		this.apply(changes.flatMap(({ changes: of }) => of));
		for (const { name } of changes) this.versions.changed(name);
	}

	/** Returns `parts` as this store writes them, with each record above them that they change. */
	private changed(parts: readonly THeldPart[], levels: TStoreLevels, removed: TRecordName | undefined): THeldPart[] {
		const changes = new RecordChanges<THeldPart>(
			parts,
			{
				declarationOf: this.partDeclaration,
				heldOf: ({ part, held }) => (held ? this.heldContent(part) : undefined),
				bound: levels.writeBound,
				call: () => writingCall(levels.instancePrincipal),
				unheld: (part) => ({ part, held: false }),
				at: levels.recordTime,
			},
			removed,
		);
		for (let names = changes.unownedYet(); names.length > 0; names = changes.unownedYet()) changes.ownedBy(names.flatMap((name) => this.ownersOf(name)));
		return changes.written(levels.currentStep);
	}

	/** Returns the records of this store's own layer that own the record `owned`. */
	protected ownersOf(owned: TRecordName): TOwner<THeldPart>[] {
		// The edges that reach a record of a type no type owns, such as a Principal's, can be many.
		const owning = edgesStating("owns", owned.label, this.declarations?.().types ?? [], (label) => this.partDeclaration(label)?.edges);
		return (owning.length === 0 ? [] : [...this.quads.edgesTo(owned)]).flatMap(({ namedGraph: label, subject: id, predicate: rel, accessLevel }) => {
			if (!owning.some((edge) => edge.label === label && edge.rel === rel)) return [];
			const name = { label, id };
			const makers = this.attributions(name, attributingRelsOf(this.partDeclaration(label)?.edges));
			return [
				{ rel, owned: { label: owned.label, id: owned.id }, owner: { part: heldPart(name, statedLevel(accessLevel)), held: this.holds(name) }, makers, read: this.holdsRead(name) },
			];
		});
	}

	/** Returns the part of each influence that `links`, the edges of the write in progress, name and this store's own layer doesn't hold, stated at the time `at` returns. A store that this one
	 *  routes the type to writes its own. */
	private unheldInfluences(links: readonly TUnitEdge[], at: () => string): THeldPart[] {
		if (this.storeFor(INFLUENCE_LABEL) !== undefined) return [];
		return influenceParts(influencesOfWrite(), at).flatMap((part) =>
			links.some(({ label, id }) => label === part.label && id === part.id) && !this.holds(part) ? [{ part, held: false }] : [],
		);
	}

	/** Refuses a unit with an edge to a record that the unit doesn't write and this store's own layer doesn't hold, where the edge
	 *  isn't declared a reference and a backing store doesn't hold the record's type. A reference isn't a held record, so only an edge
	 *  declared a reference reaches one. An edge that places a record in a collection is refused with the levels of the unit (`refuseBreach`). Returns the edges whose records a backing store may hold. */
	private unheldTargets({ record, parts }: TStatedUnit): TUnitEdge[] {
		const unheld = parts
			.flatMap(({ edges }) => edges)
			.filter(
				(edge) =>
					edge.target !== EDGE_TARGET.reference &&
					!placesInCollection(edge.rel) &&
					!parts.some(({ label, id }) => label === edge.label && id === edge.id) &&
					!this.holds(edge, this.seen(AccessQuery.all)),
			);
		for (const edge of unheld) if (this.storeFor(edge.label) === undefined) unheldTarget(record, edge);
		return unheld;
	}

	/** The relations a type declares `boundsLevel`. */
	private boundingRels(label: string): ReadonlySet<string> {
		return new Set(Object.entries(this.partDeclaration(label)?.edges ?? {}).flatMap(([rel, { boundsLevel }]) => (boundsLevel ? [rel] : [])));
	}

	/** Returns the bounding edges this store's own layer holds of the record `name`. */
	private heldBoundingEdges({ label, id }: TRecordName): (TRecordName & { rel: string })[] {
		const bounding = this.boundingRels(label);
		return [...this.quads.ofSubject(label, id)].flatMap(({ objectType, object, predicate }) =>
			objectType === undefined || !bounding.has(predicate) ? [] : [{ label: objectType, id: String(object), rel: predicate }],
		);
	}

	/** Returns the bounding edges this store's own layer holds of the record `name`, each with the level its target is held at: in this layer, or
	 *  in its backing store, from `backed`. A target of a level that isn't read bounds the record as a confidential one does. */
	private heldBounds(name: TRecordName, backed: ReadonlyMap<string, AccessLevel>): THeldBound[] {
		return this.heldBoundingEdges(name).map((edge) => {
			const level = this.recordLevelOf(edge) ?? backed.get(curieOf(edge));
			return { ...edge, level: level ?? Access.confidential, read: this.holdsRead(edge) || backed.has(curieOf(edge)) };
		});
	}

	/** Whether this store's own layer holds the record `name` and the writer of the call in progress reads it. */
	private holdsRead(name: TRecordName): boolean {
		return this.levels?.writeBound().readsRecords !== false && this.holds(name, this.seen(AccessQuery.all));
	}

	/** Returns what the events announce of a type's records: each declaration where they are derived from the declarations, or what the backing store of the type announces. This store's own layer announces none. */
	changesAnnounced(label: string): TChangesAnnounced | undefined {
		return this.derivedReaderOf(label) === undefined ? this.storeFor(label)?.changesAnnounced?.(label) : CHANGES_ANNOUNCED.declaring;
	}

	/** Returns the types that the stores that hold this actuality's records search. This store's own layer searches none. */
	searchedTypes(): string[] {
		return this.allStores.flatMap((store) => store.searchedTypes?.() ?? []);
	}

	/** Returns the version of a record's fields: in the backing store of its type, or in this store's own layer, where the caller reads it. */
	async versionOf(name: TRecordName): Promise<TReadVersion> {
		this.refuseDerived(name.label);
		const backing = this.storeFor(name.label);
		const version = backing ? await backing.versionOf(name) : this.versions.of(name, this.holds(name, this.seen(AccessQuery.all)));
		this.observeRead(curieOf(name));
		return version;
	}

	async get(subject: string, predicate: string, namedGraph?: string): Promise<unknown | undefined> {
		this.observeRead(graphKeyOf(namedGraph));
		if (namedGraph) {
			const backing = this.storeFor(namedGraph);
			if (backing) return await backing.get(subject, predicate, namedGraph);
		}
		// This store's own layer is read first, and the most recent quad of the pattern is the value.
		const held = (await this.localQuery({ subject, predicate, ...(namedGraph === undefined ? {} : { namedGraph }) })).at(-1);
		if (held !== undefined) return held.object;
		// A read that doesn't name a graph then reads each backing store.
		return namedGraph === undefined ? await this.getFromBackingStores(subject, predicate) : undefined;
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
			return await this.localQuery(pattern);
		}
		// A query that doesn't name a graph merges this store's own layer and every backing store.
		const local = await this.localQuery(pattern);
		const backingResults = await Promise.all(this.allStores.map((s) => s.query(pattern)));
		return [...local, ...backingResults.flat()].sort((a, b) => a.timestamp - b.timestamp);
	}

	// biome-ignore lint/suspicious/useAwait: a write, so a refused level rejects rather than throws, as setQuad states
	async clear(namedGraph?: string): Promise<void> {
		for (const graph of namedGraph === undefined ? this.ownGraphs() : [namedGraph])
			this.refuseUnwritable({ label: graph }, [...new Set([...this.quads.ofGraph(graph)].map(({ predicate }) => predicate))]);
		this.observing?.wrote({ verb: OBSERVED.removed, parts: [{ label: graphKeyOf(namedGraph) }] });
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
		this.assertRemovable([removal]);
		const backing = this.storeFor(removal.label);
		if (backing) return await backing.remove(removal);
		for (const { backing: holder, part } of this.removeOwn(removal)) await holder.remove(part);
	}

	/** Removes each record of this store's own layer that no write has reached since `time`, in epoch milliseconds, with what it owns, and then each such reference that no edge reaches.
	 *  Returns how many records it removed, and why it kept each of the others. */
	// C-DECISION: a record's age is that of its latest write, so a record merged again, as a page visited again is, starts its time anew. A reference that a newer record reaches stays.
	async removeWrittenBefore(time: number): Promise<{ removed: number; refused: string[] }> {
		const refused: string[] = [];
		let removed = 0;
		for (const old of this.quads.writtenBefore(time)) {
			// A record another one owns, such as a page's text, goes with its owner, whose own age decides.
			const ended = await this.removeMany(old.filter((name) => this.holds(name) && this.ownersOf(name).length === 0));
			const kept = ended.flatMap((one) => ("refused" in one ? [one.refused] : []));
			refused.push(...kept);
			removed += ended.length - kept.length;
		}
		for (const old of this.quads.writtenBefore(time)) await this.removeMany(old.filter((name) => !this.holds(name)).map((name) => ({ ...name, reference: true })));
		return { removed, refused };
	}

	/** Makes a removal as `remove` does, without an await, or returns undefined where the removal may reach a backing store. */
	private removeAtOnce(removal: TRemoval): { done: void } | undefined {
		if (this.chain.routing.size > 0) return undefined;
		this.assertRemovable([removal]);
		this.removeOwn(removal);
		return { done: undefined };
	}

	/** Whether a removal recalls a record whose type states who may. Removing the edge that names whoever made a record would leave it
	 *  unattributed, which any caller removes, so it is a recall too. */
	private recalls({ label, edge }: TRemoval): boolean {
		const rels = recallRelsOf(this.partDeclaration(label)?.edges);
		return rels.length > 0 && (edge === undefined || rels.includes(edge.rel));
	}

	/** Makes a removal in this store's own layer, and returns each record it owns that a backing store holds, for the caller to remove there. */
	protected removeOwn(removal: TRemoval): TBackedPart[] {
		const { label, id, edge } = removal;
		if (this.recalls(removal)) this.assertRecallable(removal);
		const held = [...this.quads.ofSubject(label, id)];
		if (removal.reference === true) {
			if (this.holds(removal) || [...this.quads.edgesTo(removal)].length > 0) return [];
			this.assertWritesInAudience([removal]);
			this.removeQuads(this.removableAtLevels(held.filter(marksReference)));
			return [];
		}
		if (edge !== undefined) {
			const { to } = edge;
			const quads = this.removable(held.filter((q) => q.predicate === edge.rel && q.objectType === to.label && q.object === to.id));
			const [first] = quads;
			if (first !== undefined) {
				const part = { ...heldPart({ label, id }, statedLevel(first.accessLevel)), drops: [{ rel: edge.rel, ...to }] };
				this.atomically(() => this.change([{ part, held: this.holds(removal) }]));
			}
			return [];
		}
		// The audience of the record and of each record it owns is checked before any of them is removed. The owner's audience edge
		// places what it owns in its audience, so a check after the owner's removal would read them as outside it.
		const audience = this.levels?.writeBound().audience;
		// A confined removal of a record this store doesn't hold is refused as one outside the audience is.
		if (audience !== undefined && held.length === 0) throw unheldWrite({ label, id }, outsideAudience(label, id, audience));
		const { own, inBacking } = this.ownedClosure({ label, id });
		const dependents = this.dependentsOf(own);
		this.assertWritesInAudience(own);
		if (audience !== undefined) this.assertHoldersInAudience({ label, id }, audience, dependents);
		const removed = [...dependents, ...own];
		for (const each of removed)
			this.refuseUnwritable(
				each,
				[...this.quads.ofSubject(each.label, each.id)].map(({ predicate }) => predicate),
				true,
			);
		this.atomically(() => {
			this.change([], [], { label, id });
			this.removeRecords(removed);
		});
		return inBacking;
	}

	/** Refuses the removal of a record its type attributes through an edge declared `removedByMaker`, for a caller other than the principal
	 *  the edge reaches or the instance acting as itself. It reads who made the record as the layer holds it, whether or not the caller reads it. */
	private assertRecallable(name: TRecordName): void {
		const rels = recallRelsOf(this.partDeclaration(name.label)?.edges);
		const attributed = [...this.quads.ofSubject(name.label, name.id)].filter(({ predicate }) => rels.includes(predicate)).map(({ object }) => String(object));
		const refusal = recallRefusal(name, attributed, actingFor());
		if (refusal !== undefined) throw refusal;
	}

	/** Returns `name` and each record it owns, transitively: `own` holds those of this store's own layer, and `inBacking` those a backing
	 *  store holds, which this store doesn't read further. */
	protected ownedClosure(name: TRecordName): { own: TRecordName[]; inBacking: TBackedPart[] } {
		const own = new Map<string, TRecordName>();
		const inBacking = new Map<string, TBackedPart>();
		for (let pending = [name], next = pending.pop(); next !== undefined; next = pending.pop()) {
			const key = recordKey(next);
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

	/** Returns the records of this store's own layer that depend on `names`, by the edges their types declare `dependent`, transitively. */
	private dependentsOf(names: readonly TRecordName[]): TRecordName[] {
		const dependents = new Map<string, TRecordName>();
		for (let pending = [...names], next = pending.pop(); next !== undefined; next = pending.pop())
			for (const { namedGraph: label, subject: id, predicate } of this.quads.edgesTo(next)) {
				const key = recordKey({ label, id });
				if (dependents.has(key) || this.declarations?.().of(label)?.edges[predicate]?.dependent !== true) continue;
				dependents.set(key, { label, id });
				pending.push({ label, id });
			}
		return [...dependents.values()];
	}

	/** Returns the parts that move the records read with a held record that one of `parts` moves to another level: each record it owns, and where
	 *  fewer readers read that level, each record that depends on it or on what it owns. A record that `parts` writes takes the level its part states. */
	private movedWith(parts: readonly TPart[]): TPart[] {
		const moved = new Map<string, TPart>();
		for (const part of parts.filter((each) => this.holds(each) && this.heldLevelOf(each) !== each.fields.accessLevel)) {
			const { accessLevel } = part.fields;
			const { own } = this.ownedClosure(part);
			const dependents = this.dependentsOf(own).flatMap((name) => restrictedPart(name, statedLevel(this.heldLevelOf(name)), accessLevel));
			for (const each of [...own.map(({ label, id }): TPart => ({ label, id, fields: { accessLevel }, edges: [] })), ...dependents]) moved.set(recordKey(each), each);
		}
		for (const written of parts) moved.delete(recordKey(written));
		return [...moved.values()];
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
		const local = await this.asRead([...this.quads].filter(this.seen(AccessQuery.all)));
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
		this.observeRead(...readKeysOf(query));
		return await this.pageOf(query, true);
	}

	/** Reads a page as `readRecords` states it. The ring holds an access of each record of this store's own layer that the page returns where the page is `accessed`,
	 *  and none for a page a count reads. */
	private async pageOf(query: TGraphQuery, accessed: boolean): Promise<TRecordsPage> {
		const declared = this.declarations?.();
		if (query.label !== undefined && declared?.of(query.label)?.heldBy === HELD_BY.accessRing) return await this.readStoreAccess({ ...query, label: query.label }, declared);
		if (query.idPrefix !== undefined && query.types !== undefined) return await this.idPrefixRecords({ ...query, types: query.types }, accessed);
		const routed = this.routeOf(query);
		if (routed) return await routed.readRecords(query);
		return this.ownRecords(query, { parsed: true, accessed });
	}

	/** Reads an `idPrefix` read from each store that holds some of its types, each over the types it holds, as one page in the read's order. */
	private async idPrefixRecords(query: TGraphQuery & { types: string[] }, accessed: boolean): Promise<TRecordsPage> {
		const byReader = Map.groupBy(query.types, (type) => this.readerOf(type));
		const pages = await Promise.all(
			[...byReader].map(([reader, types]) => (reader === undefined ? this.ownRecords({ ...query, types }, { parsed: true, accessed }) : reader.readRecords({ ...query, types }))),
		);
		return byReader.size === 1 ? itemAt(pages, 0) : idPrefixPageOf(pages, query);
	}

	/** Reads the records of a type declared `heldBy: access ring` (`StoreAccess`) from the accesses the rings hold, by the read every held record answers,
	 *  so a filter, a named id and an order hold as they do for any type. The read records no access of its own. */
	private async readStoreAccess(query: TGraphQuery & { label: string }, declarations: TReadDeclarations): Promise<TRecordsPage> {
		const entries = await this.recentAccess({ limit: Number.MAX_SAFE_INTEGER, scope: ACCESS_SCOPE.both, accessLevel: query.accessLevel });
		const held = entries.map((entry): THeldRecord => {
			const id = storeAccessId(entry);
			return {
				id,
				label: query.label,
				fields: {
					[STORE_ACCESS_FIELD.id]: id,
					[STORE_ACCESS_FIELD.accessKind]: entry.kind,
					[STORE_ACCESS_FIELD.generatedAtTime]: new Date(entry.at).toISOString(),
					[STORE_ACCESS_FIELD.accessLevel]: entry.accessLevel,
				},
				edges: [{ rel: STORE_ACCESS_FIELD.accessed, label: entry.label, id: entry.id }],
				level: entry.accessLevel,
			};
		});
		return readFromRecords(held, query, declarations);
	}

	/** Reads a page of this store's own layer. A held record crosses into code only where its type's schema parses it: here, where
	 *  `parsed` holds, and in a typed read, which parses the record it returns, so a record is parsed once. The schema parses a record as it is
	 *  held, and the page is selected from the records as the caller reads them (`recordsRead`). */
	private async ownRecords(query: TGraphQuery, { parsed, accessed }: { parsed: boolean; accessed: boolean }): Promise<TRecordsPage> {
		const declarations = this.declarations;
		if (!declarations) throw new Error("this store doesn't hold the declarations of its types, so it doesn't read records by type; build it with the declarations it reads");
		const declared = declarations();
		const inWindow = this.accessedIn(query.window, query.accessLevel);
		const held = recordsOfQuads(await quadsOfRead(query, (pattern) => Promise.resolve(this.seenQuads(pattern)), declared));
		const elsewhere = await this.referencedElsewhere(held, query);
		if (parsed)
			for (const { label, fields } of held) {
				const declaration = declared.of(label);
				const isRef =
					declaration !== undefined && Object.keys(fields).every((key) => key === this.idField(label) || key === LinkRelations.ACCESS_LEVEL.rel || key in declaration.edges);
				if (declaration?.schema !== undefined && !isRef) schemaRecord(storedFieldsOf(declaration.schema, declaration.contents, label), label, fields, false);
			}
		const page = await withHeldCards(readFromRecords([...(await this.recordsRead(held)), ...elsewhere], query, declared, inWindow), query, {
			read: (pattern) => this.query(pattern),
			declarations: declared,
			// Each store bounds its own reads by the caller's levels.
			readable: { whole: ACCESS_BROADEST_FIRST },
			actorOf: (actorBy) => this.levels?.actorOf(actorBy),
		});
		const vertices = page.vertices.map((vertex) => withOfferedLinks(vertex, declared));
		// A read of what was accessed in a window isn't an access of it, so the window holds what it held before the read.
		if (accessed && inWindow === undefined) this.recordReads(vertices, Date.now());
		return { ...page, vertices };
	}

	async readRecord<S extends z.ZodType>(type: TRecordType<S>, id: string, accessLevel: AccessQueryLevel): Promise<z.output<S> | undefined> {
		this.observeRead(curieOf({ label: type.label, id }));
		const backing = this.storeFor(type.label);
		if (backing) return await backing.readRecord(type, id, accessLevel);
		assertRegisteredSchema(this.declarations?.(), type);
		const derived = this.derivedReaderOf(type.label);
		// A reader of every record is never without a reference, so a record that lacks one is refused by its schema.
		const references = readsEveryRecord(this.readable(AccessQuery.all)) ? [] : this.requiredReferences(type.label);
		return await typedRecord(type, id, accessLevel, references, (query) => (derived ? derived.readRecords(query) : this.ownRecords(query, { parsed: false, accessed: true })));
	}

	/** Reads the records that the records of a `referencedBy` or `reachedFrom` read of this store's own layer reference and another
	 *  store holds, from that store, at every level the caller reads. The read's own level then selects its page (`readFromRecords`), so a record at another level isn't
	 *  returned as a reference to one no store holds. */
	private async referencedElsewhere(held: readonly THeldRecord[], { referencedBy, reachedFrom }: TGraphQuery): Promise<THeldRecord[]> {
		const reaching = referencedBy ? { records: [referencedBy], via: referencedBy.via } : reachedFrom;
		if (!reaching) return [];
		const edges = held.filter((record) => reaching.records.some(({ label, id }) => record.label === label && record.id === id)).flatMap((source) => source.edges);
		const elsewhere = edges.filter(({ rel, label }) => (!reaching.via || reaching.via.includes(rel)) && this.readerOf(label) !== undefined);
		return [...(await recordsNamed(this, elsewhere, AccessQuery.all)).values()].map((vertex) => {
			const { [NODE_KEY.id]: _iri, [NODE_KEY.type]: label, ...fields } = vertex;
			return { id: readIdOf(vertex), label: String(label), fields, edges: [], level: fields[LinkRelations.ACCESS_LEVEL.rel] };
		});
	}

	/** Returns the store or reader that holds a read's records, or undefined where this store's own layer holds them. A `referencedBy` read follows
	 *  the edges of the record it names, so it reads from the store of that record also where it states the type of the records they reach. Throws for a
	 *  `reachedFrom` read whose records more than one store holds. */
	private routeOf(query: TGraphQuery): TRecordReader | undefined {
		const label = query.referencedBy?.label ?? query.label ?? query.references?.label;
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
			if (c.omittedEdges) existing.omittedEdges = { ...existing.omittedEdges, ...c.omittedEdges };
		};

		// Federated peers and remote backing stores merge beside local backing stores; each states the site of its subjects
		// (TCluster.sites), so a merged cluster states which site served each subject. A read scoped "own" reads what this
		// instance is authoritative for, so it skips both: their records are the serving site's own.
		const own = opts.scope === "own";
		const backing = own ? this.allStores.filter((s) => !s.isRemote) : this.allStores;
		const peers = own ? [] : [...this.chain.federated];
		const backingResults = await Promise.all([...backing.map((s) => s.getClusteredQuads(opts)), ...peers.map((f) => f.getClusteredQuads(opts))]);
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
		const declared = { of: (type: string) => this.declarations?.().of(type) };
		const read = quadsInWindow(await this.asRead(held.filter(seen)), opts.window, declared, this.accessedIn(opts.window, opts.accessLevel));
		const localClustered = sliceOnlyPerType(read, opts, allQuads, declared.of, statedFields);
		allQuads.push(...localClustered.quads);
		for (const c of localClustered.clusters) mergeCluster(c);

		allQuads.sort((a, b) => a.timestamp - b.timestamp);
		return { quads: allQuads, clusters: [...clustersByType.values()] };
	}

	/** Counts the records of a type in the store that holds them. A count returns no record, so the records this store's own layer counts aren't accessed. */
	async density(query: TDensityQuery): Promise<TDensityResult> {
		this.observeRead(query.label);
		const backing = this.storeFor(query.label);
		if (backing) return await backing.density(query);
		return await densityOverQuadStore({ readRecords: (read) => this.pageOf(read, false) }, query, this.declarations?.().of(query.label)?.rels);
	}

	async distinctPropertyValues(label: string, property: string): Promise<TDistinctValues> {
		this.observeRead(label);
		const backing = this.storeFor(label);
		if (backing) return backing.distinctPropertyValues(label, property);
		const quads = await this.query({ predicate: property, namedGraph: label });
		return distinctOf(quads.map((q) => String(q.object)));
	}

	async recentAccess(opts: TRecentAccessOpts): Promise<THeldAccess[]> {
		this.observeRead(STORE_WIDE);
		const own = this.chain.accessRing.recent({ limit: opts.limit, since: opts.since, until: opts.until, scope: opts.scope, readable: this.readable(opts.accessLevel) });
		const backing = await Promise.all(this.allStores.map((store) => (store.recentAccess ? store.recentAccess(opts) : Promise.resolve([]))));
		return [...own, ...backing.flat()].sort((a, b) => b.at - a.at).slice(0, opts.limit);
	}

	close(): Promise<void> {
		this.quads.close?.();
		return Promise.resolve();
	}
}
