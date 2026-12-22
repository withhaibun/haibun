/**
 * The bounded reads of records and of the declared edges between them, which the reads of task states and of what names a reference
 * share. Each read states its bound, `DECLARED_READ_BOUND`, and is refused past it with the remedy that opens the type's collection. An
 * edge is read through its type's declaration, so a read doesn't name a type or a relation.
 */
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { declaredEdgeRel, isSubPropertyOf } from "../../domains/link-relations.js";
import { getPersistedDomains } from "../../domains/domains.js";
import { edgeRanges, topologyEdges } from "../../domains/domain-topology.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { typeCollectionRemedy, type TIndividualAddress } from "../../domains/references.js";
import { holdsOneOf, type TGraphQueryFields } from "../../steps/domains/quad-types.js";
import { curieOf, referencedNames, type TRecordName } from "../domains/unit.js";
import type { TTaskEdge, TTaskReadRefusal } from "../domains/task-state.js";
import { readOneOver } from "./record-reads.js";
import { readIdOf } from "../derivations/record-iri.js";
import type { TStaleRecordsPorts } from "./stale-reads.js";

/** The most records one read returns, and each read it makes. */
export const DECLARED_READ_BOUND = MAX_PAGE_ROWS;

/** The query of a bounded read of one type, at each level its call reads. */
type TDeclaredQuery = Omit<TGraphQueryFields, "accessLevel"> & { label: string };

/** What a bounded read reads: the store, and the domains whose declarations name its edges. */
export type TDeclaredReadPorts = TStaleRecordsPorts;

/** An edge a type declares: the type, the field that holds it, its rel and the types it reaches. */
export type TDeclaredEdge = { readonly label: string; readonly key: string; readonly rel: string; readonly ranges: readonly string[] };

/** A record a read returned, by its type and id, with its fields. */
export type TRead = { readonly address: TIndividualAddress; readonly vertex: Readonly<Record<string, unknown>> };

/** Returns the typed CURIE of an address, which keys a record in the maps of a read. */
export const addressKey = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });
/** Returns the address of a record name. */
export const addressOf = ({ label, id }: TRecordName): TIndividualAddress => ({ persistedAs: label, id });

/** The edges each persisted type of `domains` declares. */
export const declaredEdges = (domains: TDeclaredReadPorts["domains"]): TDeclaredEdge[] =>
	getPersistedDomains(domains).flatMap(({ topology }) =>
		Object.entries(topologyEdges(topology)).map(([key, edge]) => ({
			label: topology.persistedAs,
			key,
			rel: declaredEdgeRel(topology.persistedAs, key, edge),
			ranges: edgeRanges(edge),
		})),
	);

/** The edges of `edges` whose rel is `ancestor` or below it. */
export const edgesUnder = (edges: readonly TDeclaredEdge[], ancestor: string): TDeclaredEdge[] => edges.filter(({ rel }) => isSubPropertyOf(rel, ancestor));

/** The refusal of a read of `label` that holds `stated` records, past `DECLARED_READ_BOUND`, whose remedy opens the type's collection. */
export const exceeded = (label: string, stated: number): TTaskReadRefusal => ({
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(stated), held: String(DECLARED_READ_BOUND) },
	remedy: typeCollectionRemedy(label),
});

/** Reads the records of `query`, of the type `label`, in one read of up to `DECLARED_READ_BOUND` records, or the refusal of a read that
 *  holds more. */
export async function readBounded(ports: Pick<TDeclaredReadPorts, "store">, query: TDeclaredQuery): Promise<TRead[] | TTaskReadRefusal> {
	const vertices = await readOver(ports, query, DECLARED_READ_BOUND);
	return vertices.length > DECLARED_READ_BOUND ? exceeded(query.label, vertices.length) : readsOf(query.label, vertices);
}

/** Reads the records of `query`, up to one more than `bound`, so a reader tells whether the store holds more. */
const readOver = ({ store }: Pick<TDeclaredReadPorts, "store">, query: TDeclaredQuery, bound: number): Promise<Record<string, unknown>[]> =>
	readOneOver(store, { ...query, accessLevel: AccessQuery.all }, bound);

/** Returns each record of `vertices`, records of the type `label`, with its address. */
const readsOf = (label: string, vertices: readonly Record<string, unknown>[]): TRead[] =>
	vertices.map((vertex) => ({ address: { persistedAs: label, id: readIdOf(vertex) }, vertex }));

/** Reads the records `addresses` name, one read of each type, or the refusal of a type past the bound. */
export async function readNamed(ports: Pick<TDeclaredReadPorts, "store">, addresses: readonly TIndividualAddress[]): Promise<TRead[] | TTaskReadRefusal> {
	const read: TRead[] = [];
	for (const [label, named] of Map.groupBy(addresses, ({ persistedAs }) => persistedAs)) {
		const held = await readBounded(ports, { label, named: [...new Set(named.map(({ id }) => id))] });
		if ("refused" in held) return held;
		read.push(...held);
	}
	return read;
}

/** The records the field `edge.key` of `vertex` reaches: each reference it holds, and each id it holds of the one type the edge reaches. */
function targetsOf(vertex: TRead["vertex"], edge: TDeclaredEdge): TIndividualAddress[] {
	const values = [vertex[edge.key]].flat().filter((value) => value !== undefined && value !== null);
	const [range] = edge.ranges;
	const ids = edge.ranges.length === 1 && range !== undefined ? values.filter((value): value is string => typeof value === "string").map((id) => ({ persistedAs: range, id })) : [];
	return [...referencedNames(values).map(addressOf), ...ids];
}

/** The edges `records` state through `edges`, each from its record to what it reaches. */
export const edgesThrough = (records: readonly TRead[], edges: readonly TDeclaredEdge[]): TTaskEdge[] =>
	records.flatMap(({ address, vertex }) =>
		edges.filter(({ label }) => label === address.persistedAs).flatMap((edge) => targetsOf(vertex, edge).map((object) => ({ subject: address, rel: edge.rel, object }))),
	);

/** Reads the records that reach one of `targets` through one of `edges`, one read of each edge whose range holds a target's type, each
 *  record `keep` selects with the edges it states to `targets`. */
export async function reaching(
	ports: Pick<TDeclaredReadPorts, "store">,
	edges: readonly TDeclaredEdge[],
	targets: readonly TIndividualAddress[],
	keep: (read: TRead) => boolean = () => true,
): Promise<TTaskEdge[] | TTaskReadRefusal> {
	const found: TTaskEdge[] = [];
	for (const { edge, query } of reachingQueries(edges, targets)) {
		const read = await readBounded(ports, query);
		if ("refused" in read) return read;
		found.push(...edgesTo(read.filter(keep), edge, targets));
	}
	return found;
}

/** Reads the first records that reach `target` through each of `edges`, at most `bound` for an edge, with the edges they state to it, and
 *  whether an edge has more. */
export async function firstReaching(
	ports: Pick<TDeclaredReadPorts, "store">,
	edges: readonly TDeclaredEdge[],
	target: TIndividualAddress,
	bound: number,
): Promise<{ edges: TTaskEdge[]; more: boolean }> {
	const reads = [];
	for (const { edge, query } of reachingQueries(edges, [target])) {
		const vertices = await readOver(ports, query, bound);
		reads.push({ edges: edgesTo(readsOf(edge.label, vertices.slice(0, bound)), edge, [target]), more: vertices.length > bound });
	}
	return { edges: reads.flatMap(({ edges: reached }) => reached), more: reads.some(({ more }) => more) };
}

/** The read of the records that state each edge whose range holds the type of one of `targets` to one of them. */
const reachingQueries = (edges: readonly TDeclaredEdge[], targets: readonly TIndividualAddress[]): { edge: TDeclaredEdge; query: TDeclaredQuery }[] =>
	edges.flatMap((edge) => {
		const ids = targets.filter(({ persistedAs }) => edge.ranges.includes(persistedAs)).map(({ id }) => id);
		return ids.length === 0 ? [] : [{ edge, query: { label: edge.label, filters: [holdsOneOf(edge.key, ids)] } }];
	});

/** The edges `records` state through `edge` to one of `targets`. */
function edgesTo(records: readonly TRead[], edge: TDeclaredEdge, targets: readonly TIndividualAddress[]): TTaskEdge[] {
	const named = new Set(targets.map(addressKey));
	return edgesThrough(records, [edge]).filter(({ object }) => named.has(addressKey(object)));
}
