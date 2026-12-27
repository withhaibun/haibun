/**
 * The graph of one actuality's records the device holds, as an `IQuadStore`: its quads, read as records. A view reads what
 * the page holds by the reads it sends the site, so a view offline reads the records the site already served this reader.
 */
import type { z } from "zod";
import { AccessQuery, readableBy, type AccessLevel, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import type {
	TClusteredQuads,
	TClusteredQuadsOpts,
	TDensityQuery,
	TDensityResult,
	TDistinctValues,
	TGraphQuery,
	TQuad,
	TQuadPattern,
	TRecordsPage,
	TRecordType,
} from "@haibun/core/lib/quad-types.js";
import { requiredReferencesOf } from "@haibun/core/lib/records/derivations/named-records.js";
import { distinctOf, quadsInWindow, type TReadDeclarations } from "@haibun/core/lib/records/derivations/read-records.js";
import { assertRegisteredSchema, leveledQuad, subjectKey, typedRecord } from "@haibun/core/lib/quad-types.js";
import { readQuadRecords, type TRecordReader } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { densityOverQuadStore } from "@haibun/core/lib/records/pipelines/record-density.js";
import { sliceOnlyPerType } from "@haibun/core/lib/steps/derivations/quad-sample.js";
import type { TDeviceGraph, TDeviceQuads, TGraphSaturation } from "../ports.js";
import { selectsLevel } from "../../derivations/access.js";
import { levelsOf } from "../derivations/quads.js";
import {
	curieOf,
	NODE_KEY,
	REFERENCE_MARK,
	takenValues,
	WRITE_VERB,
	type TMergeNode,
	type TNode,
	type TReadVersion,
	type TRecordName,
	type TRemoval,
	type TUnitWrite,
	type TUnitRemoved,
	type TUnitWritten,
	type TWrittenRecord,
	type TWriteVerb,
} from "@haibun/core/lib/records/domains/unit.js";
import { removeEach, writeRouted } from "@haibun/core/lib/records/pipelines/write-many.js";
import { partDeclarationIn, restatesHeld, statesOnlyId, UNDECLARED_ID_FIELD, unitParts, type TPart } from "@haibun/core/lib/records/derivations/unit-parts.js";
import { RecordVersions } from "@haibun/core/lib/records/pipelines/record-versions.js";
import { leveledUnit, SERVED_LEVELS, writtenRecordOf } from "@haibun/core/lib/records/derivations/write-levels.js";
import type { TDeviceChange } from "../ports.js";

/** Whether a quad marks its subject as a reference, which a read doesn't return. */
const marksReference = (quad: Pick<TQuad, "predicate">): boolean => quad.predicate === REFERENCE_MARK;
/** Returns the quads that state facts, without the mark of a reference. */
const facts = (quads: readonly TQuad[]): TQuad[] => quads.filter((q) => !marksReference(q));

/** Returns the change one part makes of the device's quads: each field in place of the quad of its predicate, a null removing it,
 *  and each edge in place of the record's edge to its target, or to any target where it is the record's one target. A page holds
 *  the `@id` a node states, as it holds the `@id` of a record a site served. Each quad is held at the part's level, and a part that moves
 *  a held record to another level moves the quads it doesn't replace, so a read at a level reads the record whole. A part that states
 *  its record's id alone, of a record the device doesn't hold, holds a reference's mark where the device doesn't hold one, and a
 *  record's write removes the mark. */
function changeOf({ label, id, fields, edges, iri }: TPart, held: readonly TQuad[]): TDeviceChange {
	const level = fields.accessLevel;
	const reference = statesOnlyId({ fields }) && !facts(held).some((q) => q.objectType === undefined);
	const marked = held.some(marksReference);
	const mark = reference && !marked ? [leveledQuad({ subject: id, predicate: REFERENCE_MARK, object: true, namedGraph: label, accessLevel: level })] : [];
	const stated = reference ? [] : Object.entries(iri === undefined ? fields : { ...fields, [NODE_KEY.id]: iri });
	// A part's own quads take the place of the ones moved ahead of them.
	const moved = facts(held).filter(
		(q) =>
			q.accessLevel !== level &&
			!stated.some(([predicate]) => predicate === q.predicate) &&
			!edges.some(({ rel, id: to, replaces }) => rel === q.predicate && (replaces || to === q.object)),
	);
	return {
		removes: [
			...(!reference && marked && stated.length > 0 ? [{ subject: id, namedGraph: label, predicate: REFERENCE_MARK }] : []),
			...moved.map(({ predicate, object }) => ({ subject: id, namedGraph: label, predicate, object })),
			...stated.map(([predicate]) => ({ subject: id, namedGraph: label, predicate })),
			...edges.map(({ rel, id: to, replaces }) => ({ subject: id, namedGraph: label, predicate: rel, ...(replaces ? {} : { object: to }) })),
		],
		adds: [
			...mark,
			...moved.map((q) => ({ ...q, accessLevel: level })),
			...stated.flatMap(([predicate, object]) => (object === null ? [] : [leveledQuad({ subject: id, predicate, object, namedGraph: label, accessLevel: level })])),
			...edges.map(({ rel, label: objectType, id: object }) => leveledQuad({ subject: id, predicate: rel, object, namedGraph: label, objectType, accessLevel: level })),
		],
	};
}

export class DeviceGraph implements TDeviceGraph {
	readonly database: string;
	private readonly versions = new RecordVersions();
	/** The write the device holds in progress. Writes run in turn, so a write checks versions against every write before it. */
	private writing: Promise<unknown> = Promise.resolve();

	/** `quads` holds the facts, and `declarations` returns the declarations of the types whose records it reads. */
	constructor(
		private readonly quads: TDeviceQuads,
		private readonly declarations: () => TReadDeclarations,
	) {
		this.database = quads.database;
	}

	saturation(): Promise<TGraphSaturation> {
		return this.quads.saturation();
	}

	get(subject: string, predicate: string, namedGraph?: string): Promise<unknown | undefined> {
		return predicate === REFERENCE_MARK ? Promise.resolve(undefined) : this.quads.get(subject, predicate, namedGraph);
	}

	async query(pattern: TQuadPattern): Promise<TQuad[]> {
		return facts(await this.quads.query(pattern));
	}

	clear(namedGraph?: string): Promise<void> {
		return this.quads.clear(namedGraph);
	}

	/** Removes what `removal` names: a record's quads with each record it owns, transitively, or one of its edges. */
	remove(removal: TRemoval): Promise<void> {
		return this.inTurn(() => this.removeNow(removal));
	}

	/** Runs `change` after every write and removal before it. */
	private inTurn<T>(change: () => Promise<T>): Promise<T> {
		const made = this.writing.then(change);
		this.writing = made.catch(() => undefined);
		return made;
	}

	private async removeNow({ label, id, edge, reference }: TRemoval): Promise<void> {
		if (reference === true) {
			const reached = (await this.quads.query({ object: id })).some((q) => q.objectType === label);
			if (reached || (await this.holds({ label, id }))) return;
			return await this.quads.change({ removes: [{ subject: id, namedGraph: label, predicate: REFERENCE_MARK }], adds: [] });
		}
		if (edge !== undefined) return await this.quads.change({ removes: [{ subject: id, namedGraph: label, predicate: edge.rel, object: edge.to.id }], adds: [] });
		const owns = this.declarations().of(label)?.edges;
		const owned = (await this.quads.query({ subject: id, namedGraph: label })).filter((q) => q.objectType !== undefined && owns?.[q.predicate]?.owns === true);
		await this.quads.change({ removes: [{ subject: id, namedGraph: label }], adds: [] });
		this.versions.removed({ label, id });
		for (const q of owned) await this.removeNow({ label: String(q.objectType), id: String(q.object) });
	}

	/** Returns whether the device holds a quad of the record `name` names other than the mark of a reference. */
	private async holds({ label, id }: TRecordName): Promise<boolean> {
		return (await this.query({ subject: id, namedGraph: label })).length > 0;
	}

	async versionOf(name: TRecordName): Promise<TReadVersion> {
		return this.versions.of(name, await this.holds(name));
	}

	async all(): Promise<TQuad[]> {
		return facts(await this.quads.all());
	}

	/** Holds the quads a site served, in turn with the device's writes, and gives each record they change its next version, so an
	 *  update of a version read before the site's change is refused. */
	setMany(quads: TQuad[]): Promise<void> {
		return this.inTurn(async () => {
			await this.quads.setMany(quads);
			for (const { namedGraph, subject } of quads) this.versions.changed({ label: namedGraph, id: subject });
		});
	}

	async create(node: TNode): Promise<string> {
		return (await this.writeInTurn({ verb: WRITE_VERB.create, node })).id;
	}

	async update(node: TNode, version: TReadVersion): Promise<string> {
		return (await this.writeInTurn({ verb: WRITE_VERB.update, node, version })).id;
	}

	async merge(node: TMergeNode): Promise<string> {
		return (await this.writeInTurn({ verb: WRITE_VERB.merge, node })).id;
	}

	/** Writes each unit through its verb, one after another, and returns how each ended. */
	writeMany(units: readonly TUnitWrite[]): Promise<TUnitWritten[]> {
		return writeRouted(units.map((unit) => ({ own: () => this.writeInTurn(unit) })));
	}

	/** Writes one unit in turn with the device's other writes, and returns the record it wrote. */
	private writeInTurn(unit: TUnitWrite): Promise<TWrittenRecord> {
		return this.inTurn(() => this.writeNow(unit.verb, unit.node, unit.verb === WRITE_VERB.update ? unit.version : undefined));
	}

	/** Makes each removal, one after another, and returns how each ended. */
	removeMany(removals: readonly TRemoval[]): Promise<TUnitRemoved[]> {
		return removeEach(this, removals);
	}

	/** Writes the unit a verb writes from a node in one transaction of the device's quads, each field in place of the quad of its
	 *  predicate and a null removing it, and each edge in place of the record's edge to its target, or to any target where it is
	 *  the record's one target of the relation. Returns the unit's record with the level it is held at. */
	private async writeNow(verb: TWriteVerb, node: TMergeNode, version: TReadVersion | undefined): Promise<TWrittenRecord> {
		// A page's write isn't part of a step of actuality.
		const stated = unitParts(verb, node, version, (label) => partDeclarationIn(this.declarations(), label), undefined);
		const { record } = stated;
		// One read of each part's record serves the version check, the values of the record's unique sets and what each part changes.
		const heldOf = new Map(
			await Promise.all(stated.parts.map(async ({ label, id }) => [curieOf({ label, id }), await this.quads.query({ subject: id, namedGraph: label })] as const)),
		);
		const held = facts(heldOf.get(curieOf(record)) ?? []);
		const sets = this.declarations().of(record.label)?.unique;
		const own = stated.parts.find(({ label, id }) => label === record.label && id === record.id);
		const taken = () =>
			sets &&
			takenValues(
				sets,
				(field) => own?.fields[field],
				(field) => held.find((q) => q.predicate === field && q.objectType === undefined)?.object,
			);
		this.versions.check([{ name: record, version: stated.version, held: held.length > 0, taken }]);
		const heldLevelOf = (name: TRecordName) => facts(heldOf.get(curieOf(name)) ?? [])[0]?.accessLevel;
		// A page writes a record at the level its write states or the device holds, and doesn't write within a call of actuality.
		const { parts } = leveledUnit(stated, SERVED_LEVELS, heldLevelOf);
		const read = parts.map((part) => ({ part, held: heldOf.get(curieOf(part)) ?? [] }));
		// X-DECISION: a part that states what the device holds of its record writes nothing and leaves the record's version.
		const written = read.filter(({ part, held }) => !restatesHeld(part, facts(held), this.declarations().of(part.label)?.id ?? UNDECLARED_ID_FIELD));
		const changes = written.map(({ part, held }) => changeOf(part, held));
		await this.quads.change({ removes: changes.flatMap(({ removes }) => removes), adds: changes.flatMap(({ adds }) => adds) });
		for (const { part } of written) this.versions.changed(part);
		return writtenRecordOf(record, parts, await this.versionOf(record), SERVED_LEVELS.bound);
	}

	/** Reads a page of the records the device holds, without a search of their text. */
	readRecords(query: TGraphQuery): Promise<TRecordsPage> {
		return this.within(undefined).readRecords(query);
	}

	within(limit: AccessLevel | undefined): TRecordReader {
		const readable = readableBy<never>({ ceiling: limit }, AccessQuery.all);
		// A page doesn't act as a caller of its device's graph, so a card it reads there states no record of the caller's own.
		return { readRecords: (query) => readQuadRecords(query, { read: (pattern) => this.query(pattern), declarations: this.declarations(), readable, actorOf: () => undefined }) };
	}

	/** Reads a record the device holds, parsed once by its type's schema, which the device's declaration of the type registers. */
	readRecord<S extends z.ZodType>(type: TRecordType<S>, id: string, accessLevel: AccessQueryLevel): Promise<z.output<S> | undefined> {
		const declarations = this.declarations();
		assertRegisteredSchema(declarations, type);
		return typedRecord(type, id, accessLevel, requiredReferencesOf(partDeclarationIn(declarations, type.label)), (query) => this.readRecords(query));
	}

	density(query: TDensityQuery): Promise<TDensityResult> {
		return densityOverQuadStore(this, query, this.declarations().of(query.label)?.rels);
	}

	async distinctPropertyValues(label: string, property: string): Promise<TDistinctValues> {
		const quads = await this.query({ predicate: property, namedGraph: label });
		return distinctOf(quads.map((q) => String(q.object)));
	}

	/**
	 * The clustered quads the site returns for the same read. Named types read through the type index, so a read of a few
	 * types reads only theirs. A page holds what it was served, which may have been read at other levels than this read
	 * states, and the read returns the records stored at the level it states, by the rule of every store (`selectsLevel`), so the level a
	 * reader sets means the same whether or not a site serves the page. Each subject's level is read from one map, built in one pass. A type `only` names samples the records it
	 * names, as the site's store samples them. `records` states which of each record the site served for this read: the device holds
	 * each record in the form its site's read stated it, so the sample states what the device holds and doesn't name the fields a view
	 * draws a second time. A window of time narrows the sample and its counts to the held records it holds.
	 */
	async getClusteredQuads(opts: TClusteredQuadsOpts): Promise<TClusteredQuads> {
		const types = opts.types;
		const named = types === undefined ? await this.all() : (await Promise.all(types.map((namedGraph) => this.query({ namedGraph })))).flat();
		const levels = levelsOf(named);
		const selects = selectsLevel(opts.accessLevel);
		const declarations = this.declarations();
		return sliceOnlyPerType(
			quadsInWindow(
				named.filter((q) => selects({ accessLevel: levels.get(subjectKey(q)) })),
				opts.window,
				declarations,
			),
			opts.perTypeLimit,
			[],
			(type) => declarations.of(type),
			opts.only,
		);
	}
}
