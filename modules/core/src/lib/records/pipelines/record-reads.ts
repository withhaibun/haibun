/**
 * Reads records through a store's read function: one record, one record with its edges, several records with their edges, the
 * edges that reach a record and the records of a read up to its bound. Reads the quads a read of a store of quads needs. Every
 * caller reads through these functions, so each read states its bound, its count and its order.
 */
import * as z from "zod";
import type { TRecordType } from "../../steps/domains/quad-types.js";
import { digestedFilters, endFieldOf, indexedFields, MAX_PAGE_ROWS, readInPages, statedTotal, type TCounted } from "../../domains/hypermedia.js";
import type { TListItem } from "../../domains/lists.js";
import type { TWorld } from "../../actuality/domains/world.js";
import {
	EDGE_DIRECTION,
	FROM_FIELD,
	GraphQuerySchema,
	MAX_REACHED_EDGES,
	MAX_REACHING_RECORDS,
	ReachingEdgeSchema,
	SortOrderSchema,
	statedQuery,
	GraphQueryFieldsSchema,
	VIA_FIELD,
	type TGraphQuery,
	type TGraphQueryFieldsInput,
	type TIncomingEdges,
	type TQuad,
	type TQuadEdge,
	type TQuadPattern,
	type TRecordsPage,
	type TSearchCondition,
	pageBound,
	type TReachingWindow,
} from "../../steps/domains/quad-types.js";
import { type IQuadStore } from "../../steps/ports.js";
import { isPersisted, type AccessLevel, type AccessQueryLevel, type TDomainDefinition, type TDomainMembers, AccessQuery, LinkRelations } from "../../domains/resources.js";
import { statedLevel } from "../../domains/access-levels.js";
import { keysetRefusal, ownedEdges, readFromRecords, recordKeyOf, recordsOfQuads, type TReadDeclarations } from "../derivations/read-records.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { readIdOf } from "../derivations/record-iri.js";

/** The store port's read function. */
export type TRecordReader = Pick<IQuadStore, "readRecords">;

/** Reads the quads that match a pattern. */
type TPatternRead = (pattern: TQuadPattern) => Promise<TQuad[]>;

/** The most records one read of a record's outgoing edges returns. The page states its count, so a record with more edges
 *  states a total past the records the page holds. */
const OUTGOING_EDGE_LIMIT = 200;
/** The refusal of a record whose outgoing edges pass the limit one read follows, stating its count and the limit. */
export const outgoingEdgeLimitRefusal = (label: string, id: string, total: string, limit: number): string =>
	`${label}(${id}) has ${total} outgoing edges, more than the ${limit} that outgoingEdgesOf reads`;
/** The refusal of a read that matches more records than its bound, naming the type it reads. */
export const readOverLimitRefusal = (label: string, bound: number): string =>
	`the read of ${label} matched more than its limit of ${bound} records. Narrow it by a field, an edge or an access level.`;
/** The refusal of a level read for a record the store doesn't hold, which has no level to read. */
export const heldLevelMissingRefusal = (name: TRecordName): string => `${curieOf(name)} isn't in the store, so the access level to write it at can't be read from it`;

/** A record, its outgoing edges, the count of its outgoing edges and the count of the records that reference it. */
export type TRecordWithEdges = { vertex: Record<string, unknown>; edges: TQuadEdge[]; incomingCount: TCounted; outgoingCount: TCounted };

const ViaSchema = z.array(z.string()).min(1);
const FromSchema = z.array(ReachingEdgeSchema).min(1);

/** A record's unit, with each record it owns embedded, and its outgoing edges, each with the record it reaches. */
export type TUnitWithEdges = { vertex: Record<string, unknown>; edges: Array<TQuadEdge & { direction: typeof EDGE_DIRECTION.out }> };

/** Reads the quads of each subject of each graph that `of` names, with one read of each graph. */
async function quadsOfSubjects(of: ReadonlyArray<{ graph: string; subject: string }>, read: TPatternRead): Promise<TQuad[]> {
	const held = await Promise.all(
		[...Map.groupBy(of, ({ graph }) => graph)].map(async ([namedGraph, named]) => {
			const subjects = new Set(named.map(({ subject }) => subject));
			return (await read({ namedGraph })).filter((quad) => subjects.has(quad.subject));
		}),
	);
	return held.flat();
}

/** Reads the quads of each record that the records of `quads` own through the edges `owns` names, transitively. */
async function quadsOfParts(quads: readonly TQuad[], read: TPatternRead, owns: (label: string) => readonly string[]): Promise<TQuad[]> {
	const parts = quads.flatMap((quad) =>
		quad.objectType !== undefined && owns(quad.namedGraph).includes(quad.predicate) ? [{ graph: quad.objectType, subject: String(quad.object) }] : [],
	);
	if (parts.length === 0) return [];
	const owned = await quadsOfSubjects(parts, read);
	return [...owned, ...(await quadsOfParts(owned, read, owns))];
}

/**
 * Reads the quads a read of a store of quads needs: the named records' quads, the quads of the records that reference a
 * record or that a record references, the quads of each type an `idPrefix` read names, or the quads of a type. A read that doesn't name one of them doesn't read a quad,
 * and `readFromRecords` refuses it.
 */
export async function quadsOfRead(query: TGraphQuery, read: TPatternRead, owns: (label: string) => readonly string[]): Promise<TQuad[]> {
	const { label, named, references, referencedBy, reachedFrom } = query;
	if (named && label !== undefined) {
		const quads = (await Promise.all(named.map((subject) => read({ subject, namedGraph: label })))).flat();
		return query.owned ? [...quads, ...(await quadsOfParts(quads, read, owns))] : quads;
	}
	if (references) {
		const pointing = (await read({ object: references.id })).filter((quad) => quad.objectType === references.label);
		return quadsOfSubjects(
			pointing.map((quad) => ({ graph: quad.namedGraph, subject: quad.subject })),
			read,
		);
	}
	const sources = referencedBy ? [referencedBy] : reachedFrom?.records;
	if (sources) {
		const held = (await Promise.all(sources.map(({ label: namedGraph, id: subject }) => read({ subject, namedGraph })))).flat();
		const targets = held.flatMap((quad) => (quad.objectType ? [{ graph: quad.objectType, subject: String(quad.object) }] : []));
		return [...held, ...(await quadsOfSubjects(targets, read))];
	}
	if (query.idPrefix !== undefined) return (await Promise.all((query.types ?? []).map((namedGraph) => read({ namedGraph })))).flat();
	return label === undefined ? [] : read({ namedGraph: label });
}

/** Reads a page of the records a store of quads holds, through its pattern read and its declarations. */
export async function readQuadRecords(query: TGraphQuery, read: TPatternRead, declarations: TReadDeclarations): Promise<TRecordsPage> {
	return readFromRecords(recordsOfQuads(await quadsOfRead(query, read, (label) => ownedEdges(declarations, label))), query, declarations);
}

/** Returns a condition for each field that compares the field's value for equality. */
export function equalTo(fields: Record<string, string>): TSearchCondition[] {
	return Object.entries(fields).map(([predicate, value]) => ({ predicate, operator: "eq", value }));
}

/** Returns an edge for each relation that reaches each record of a reference read. Throws where a record doesn't state the
 *  relations that reach it. */
function edgesOf<D extends TQuadEdge["direction"]>(vertices: ReadonlyArray<Record<string, unknown>>, direction: D): Array<TQuadEdge & { direction: D }> {
	return vertices.flatMap(({ [VIA_FIELD]: via, ...target }) => ViaSchema.parse(via).map((type) => ({ type, direction, target })));
}

/** Returns the read of the records one record's edges reach, each with the relations by which it reaches them. */
const outgoingRead = (label: string, id: string, accessLevel: AccessQueryLevel): TGraphQuery =>
	GraphQuerySchema.parse({ referencedBy: { label, id }, bound: pageBound(OUTGOING_EDGE_LIMIT), accessLevel });

/** Reads the edges one record holds, each with the record it reaches, in one read. Throws where the record holds more
 *  outgoing edges than `OUTGOING_EDGE_LIMIT`. */
export async function outgoingEdgesOf(
	store: TRecordReader,
	label: string,
	id: string,
	accessLevel: AccessQueryLevel,
): Promise<Array<TQuadEdge & { direction: typeof EDGE_DIRECTION.out }>> {
	const read = await store.readRecords(outgoingRead(label, id, accessLevel));
	if (read.total > read.vertices.length) throw new Error(outgoingEdgeLimitRefusal(label, id, statedTotal(read), OUTGOING_EDGE_LIMIT));
	return edgesOf(read.vertices, EDGE_DIRECTION.out);
}

/** Returns the read of one record by its type and id, with the records it owns embedded where `owned` holds. */
const namedRead = (label: string, id: string, accessLevel: AccessQueryLevel, owned: boolean): TGraphQuery =>
	GraphQuerySchema.parse({ label, named: [id], bound: pageBound(1), skipCount: true, ...(owned ? { owned } : {}), accessLevel });

/** Returns the level `store` holds the record `name` at, or undefined where it doesn't hold the record. */
export async function heldLevelIn(store: Pick<IQuadStore, "get">, name: TRecordName): Promise<AccessLevel | undefined> {
	const held = await store.get(name.id, LinkRelations.ACCESS_LEVEL.rel, name.label);
	return held === undefined || held === null ? undefined : statedLevel(held);
}

/** Returns the level `store` holds the record `name` at, which a writer that changes the record and doesn't read it whole states as the
 *  level it read. Throws where the store doesn't hold the record. */
export async function heldLevelOf(store: Pick<IQuadStore, "get">, name: TRecordName): Promise<AccessLevel> {
	const held = await heldLevelIn(store, name);
	if (held === undefined) throw new Error(heldLevelMissingRefusal(name));
	return held;
}

/** Reads one record by its type and id. Returns undefined where the store doesn't hold the record at the level. */
export async function recordOf(store: TRecordReader, label: string, id: string, accessLevel: AccessQueryLevel): Promise<Record<string, unknown> | undefined> {
	return (await store.readRecords(namedRead(label, id, accessLevel, false))).vertices[0];
}

/** Reads the record `id` names through `type`, throwing `missing` when the store doesn't hold it. */
export async function requireRecord<S extends z.ZodType>(
	store: { readRecord(type: TRecordType<NoInfer<S>>, id: string, accessLevel: AccessQueryLevel): Promise<z.output<NoInfer<S>> | undefined> },
	type: TRecordType<S>,
	id: string,
	missing: string,
	accessLevel: AccessQueryLevel,
): Promise<z.output<S>> {
	const record = await store.readRecord(type, id, accessLevel);
	if (record === undefined) throw new Error(missing);
	return record;
}

/** Reads one unit in one read: the record its type and id name, with each record it owns embedded under the edge that owns it,
 *  transitively, a Body with its text. Returns undefined where the store doesn't hold the record at the level. */
export async function unitOf(store: TRecordReader, label: string, id: string, accessLevel: AccessQueryLevel): Promise<Record<string, unknown> | undefined> {
	return (await store.readRecords(namedRead(label, id, accessLevel, true))).vertices[0];
}

/**
 * Reads one record with its edges in three reads: the record's unit, the records it references with the relations that reach
 * each, and the count of the records that reference it. Returns undefined where the store doesn't hold the record at the
 * level. The outgoing edges state their count, so a record with more than `OUTGOING_EDGE_LIMIT` edges states a total past them.
 * A view renders a record's text from the bodies its unit embeds.
 */
export async function recordWithEdges(store: TRecordReader, label: string, id: string, accessLevel: AccessQueryLevel): Promise<TRecordWithEdges | undefined> {
	const [named, outgoing, incoming] = await Promise.all([
		store.readRecords(namedRead(label, id, accessLevel, true)),
		store.readRecords(outgoingRead(label, id, accessLevel)),
		store.readRecords(GraphQuerySchema.parse({ references: { label, id }, bound: pageBound(1), accessLevel })),
	]);
	const [vertex] = named.vertices;
	if (!vertex) return undefined;
	const edges = edgesOf(outgoing.vertices, EDGE_DIRECTION.out);
	return { vertex, edges, incomingCount: { total: incoming.total, saturated: incoming.saturated }, outgoingCount: { total: outgoing.total, saturated: outgoing.saturated } };
}

/** Reads the units of `records`, one read of each type, and the records their outgoing edges reach, in one read. Returns each unit
 *  the store holds at the level with its edges, by `recordKeyOf` of its type and id. */
async function unitsWithEdges(store: TRecordReader, records: readonly TRecordName[], accessLevel: AccessQueryLevel): Promise<Array<[string, TUnitWithEdges]>> {
	const byType = [...Map.groupBy(records, ({ label }) => label)].map(([label, named]) => ({ label, ids: [...new Set(named.map(({ id }) => id))] }));
	const [units, reached] = await Promise.all([
		Promise.all(
			byType.map(async ({ label, ids }) => {
				const read = await store.readRecords(GraphQuerySchema.parse({ label, named: ids, owned: true, bound: pageBound(ids.length), skipCount: true, accessLevel }));
				return read.vertices.map((vertex): [string, TUnitWithEdges] => [recordKeyOf(label, readIdOf(vertex)), { vertex, edges: [] }]);
			}),
		),
		// The records the edges reach are at most `MAX_REACHED_EDGES`, a page's limit, since the store refuses a read with more edges.
		store.readRecords(GraphQuerySchema.parse({ reachedFrom: { records: [...records] }, bound: pageBound(MAX_REACHED_EDGES), skipCount: true, accessLevel })),
	]);
	const held = new Map(units.flat());
	// An edge of a record the store doesn't hold at the level isn't returned, since the record isn't.
	for (const { [FROM_FIELD]: from, ...target } of reached.vertices)
		for (const { rel, label, id } of FromSchema.parse(from)) held.get(recordKeyOf(label, id))?.edges.push({ type: rel, direction: EDGE_DIRECTION.out, target });
	return [...held];
}

/**
 * Reads several records with their edges: each record's unit, one read of each type, and the records the records' outgoing edges
 * reach, in one read, for each `MAX_REACHING_RECORDS` records. Returns each record the store holds at the level, with its edges
 * as `recordWithEdges` states them, by `recordKeyOf` of its type and id. Throws where the records of one read hold more than
 * `MAX_REACHED_EDGES` outgoing edges.
 */
export async function recordsWithEdges(store: TRecordReader, records: readonly TRecordName[], accessLevel: AccessQueryLevel): Promise<Map<string, TUnitWithEdges>> {
	const groups = Array.from({ length: Math.ceil(records.length / MAX_REACHING_RECORDS) }, (_, at) => records.slice(at * MAX_REACHING_RECORDS, (at + 1) * MAX_REACHING_RECORDS));
	return new Map((await Promise.all(groups.map((group) => unitsWithEdges(store, group, accessLevel)))).flat());
}

/** Reads a page of the edges that reach one record, an edge for each relation of each record that references it. The count
 *  counts each referencing record once. */
export async function incomingEdges(store: TRecordReader, label: string, id: string, window: TReachingWindow, accessLevel: AccessQueryLevel): Promise<TIncomingEdges> {
	const page = await store.readRecords(GraphQuerySchema.parse({ references: { label, id }, ...window, accessLevel }));
	return { edges: edgesOf(page.vertices, "in"), total: page.total, saturated: page.saturated };
}

/** The id before every record's id, from which a keyset read of a type starts. */
const FIRST_ID = "";

/** Reads the records of a read, a page at a time, up to `bound` records. A read that `keysetRefusal` admits reads each page after
 *  the last id of the page before, from the id it states or the first, and any other read reads from its offset. Throws where the
 *  store holds more than `bound` records of the read, since a caller that acted on part of what it reads would act on part of the
 *  records. The read states no bound of its own, since this reader states each page's. */
export async function readUpTo(store: TRecordReader, input: TGraphQueryFieldsInput, bound: number): Promise<Record<string, unknown>[]> {
	const vertices = await readOneOver(store, input, bound);
	if (vertices.length > bound) throw new Error(readOverLimitRefusal(input.label === undefined ? "records" : input.label, bound));
	return vertices;
}

/** Reads the records of a read, a page at a time, up to `bound` records and one more where the store holds more, so a caller finds
 *  that the read holds more than its bound from the extra record. The count of a page is capped, so it doesn't state that. */
export async function readOneOver(store: TRecordReader, input: TGraphQueryFieldsInput, bound: number): Promise<Record<string, unknown>[]> {
	const query = GraphQueryFieldsSchema.parse(input);
	const after = query.after === undefined ? FIRST_ID : query.after;
	const { vertices } =
		keysetRefusal({ ...query, after }) === undefined
			? await readInPages(
					(at, limit) => store.readRecords({ ...query, after: at.after, bound: pageBound(limit), skipCount: true }),
					{ after, cursorOf: readIdOf },
					bound + 1,
					MAX_PAGE_ROWS,
				)
			: await readInPages(
					(at, limit) => store.readRecords({ ...query, offset: at.offset, bound: pageBound(limit), skipCount: true }),
					{ offset: statedQuery(query).offset },
					bound + 1,
					MAX_PAGE_ROWS,
				);
	return vertices;
}

/** Reads the records `names` names, one read of each type, at `accessLevel`, and returns each record the store holds by its typed CURIE. */
export async function recordsNamed(store: TRecordReader, names: readonly TRecordName[], accessLevel: AccessQueryLevel): Promise<ReadonlyMap<string, Record<string, unknown>>> {
	const reads = [...Map.groupBy(names, ({ label }) => label)].map(async ([label, named]) => {
		const ids = [...new Set(named.map(({ id }) => id))];
		return (await readOneOver(store, { label, named: ids, accessLevel }, ids.length)).map((vertex) => [curieOf({ label, id: readIdOf(vertex) }), vertex] as const);
	});
	return new Map((await Promise.all(reads)).flat());
}

/**
 * The members of a persisted type that a quantifier ranges over: its records that ended by the quantifier's start, under the
 * conditions `scope` states in the world, as the query's filters and order select them, up to `bound`, each the item `item` makes
 * of its record. A list query's offset and limit apply to the members the read returns.
 */
export function recordMembers(
	type: TDomainDefinition,
	bound: number,
	scope: (world: TWorld) => TSearchCondition[],
	item: (record: Record<string, unknown>) => TListItem,
): TDomainMembers {
	const { topology } = type;
	if (!isPersisted(topology)) throw new Error(`the domain ${type.selectors.join(", ")} isn't stored as records, so a quantifier can't range over its records`);
	return {
		indexed: indexedFields(topology),
		read: async (world, endedBy, { filters, order }) => {
			const stated = filters === undefined ? [] : filters;
			const sorted = order === undefined ? {} : { sortBy: order.field, sortOrder: order.descending ? SortOrderSchema.enum.desc : SortOrderSchema.enum.asc };
			const read = { filters: [...scope(world), ...digestedFilters(topology, stated)], ...sorted, accessLevel: AccessQuery.all };
			// A digest can be another text's too, so a record whose digested text differs from the filter's isn't a member.
			const digested = stated.filter(({ predicate }) => topology.digests?.[predicate] !== undefined);
			const records = await readEndedBy(world.shared.getStore(), type, endedBy, read, bound);
			return records.filter((record) => digested.every(({ predicate, value }) => record[predicate] === value)).map(item);
		},
	};
}

/** Reads every record of a type that ended at or before `at`, an epoch time in milliseconds, under the read's conditions. An
 *  observation source reads these for a step that started at `at`, so the step doesn't read its own record, its parts or a later
 *  step. Throws for a type that doesn't persist its records. */
function readEndedBy(store: TRecordReader, type: TDomainDefinition, at: number, read: Omit<TGraphQueryFieldsInput, "label">, bound: number): Promise<Record<string, unknown>[]> {
	const { topology } = type;
	if (!isPersisted(topology)) throw new Error(`the domain ${type.selectors.join(", ")} isn't stored as records, so a read can't select its records by when they ended`);
	const ended: TSearchCondition = { predicate: endFieldOf(topology), operator: "lte", value: new Date(at).toISOString() };
	return readUpTo(store, { ...read, label: topology.persistedAs, filters: [...(read.filters === undefined ? [] : read.filters), ended] }, bound);
}
