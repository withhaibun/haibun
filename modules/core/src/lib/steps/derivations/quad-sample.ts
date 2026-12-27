/**
 * A sample of a store's quads by type, and the division of a span of time into a fixed count of buckets. A store that
 * holds its quads in memory samples and counts them through these derivations.
 */
import { displayLabelForQuads, isOpenRange, ownedEdgesOf, type TDeclaredTitle } from "../../domains/hypermedia.js";
import { readOrder, type TReadDeclaration } from "../../records/derivations/read-records.js";
import { compareByOrder } from "../domains/quad-types.js";
import { AccessQuery, isSubPropertyOf, LinkRelations } from "../../domains/resources.js";
import type { TQuerySurface } from "../../domains/query-surface.js";
import { HYPERMEDIA } from "../../domains/protocol.js";
import { ORDER_KEY, OUTGOING_EDGE_LIMIT, statedQuery, type TCluster, type TClusteredQuads, type TClusteredQuadsOpts, type TOrderKey, type TQuad } from "../domains/quad-types.js";

/** What a sample reads of a type's declaration, where the type declares one: the property or edge that titles its records,
 *  its field relations, the field that orders its records, and the relations its records point through, with the types each reaches. */
type TSampledDeclarationOf = (
	type: string,
) => (Pick<TReadDeclaration, "title" | "defaultSort"> & { surface?: TReadDeclaration["surface"]; rels?: TReadDeclaration["rels"]; edges?: TReadDeclaration["edges"] }) | undefined;

/** The edges a type's declaration owns. */
const ownedOf = (declared: TSampledDeclarationOf, type: string): ReadonlySet<string> => ownedEdgesOf(declared(type)?.edges ?? {});

/** Resolves a type's declared title for `subject` from `quadsBySubject`, following `through` edges once per visited subject so cycles terminate. */
function declaredLabelFor(
	type: string,
	subject: string,
	quadsBySubject: ReadonlyMap<string, TQuad[]>,
	bodyFor: (b: string) => string | undefined,
	declared: TSampledDeclarationOf,
	met: ReadonlySet<string>,
): TDeclaredTitle | undefined {
	const title = declared(type)?.title;
	if (!title?.through) return title;
	const edge = (quadsBySubject.get(subject) ?? []).find((q) => q.predicate === title.key && q.objectType !== undefined);
	if (!edge || met.has(String(edge.object))) return title;
	const targetType = String(edge.objectType);
	const targetId = String(edge.object);
	const targetDeclared = declaredLabelFor(targetType, targetId, quadsBySubject, bodyFor, declared, new Set([...met, subject]));
	const linkedLabel = displayLabelForQuads(
		targetType,
		targetId,
		quadsBySubject.get(targetId) ?? [],
		ownedOf(declared, targetType),
		bodyFor,
		declared(targetType)?.rels,
		targetDeclared,
	);
	return { ...title, linkedLabel };
}

/** A held quad as a graph reads it: an edge where its type declares its predicate a relation to one type. A record written
 *  whole states its relations as fields, and the graph draws each as an edge to the record it names. */
const asDeclared = (quad: TQuad, declared: TSampledDeclarationOf): TQuad => {
	const ranges = quad.objectType === undefined ? declared(quad.namedGraph)?.surface?.references[quad.predicate] : undefined;
	const [range] = ranges ?? [];
	return ranges?.length === 1 && range !== undefined && !isOpenRange(range) && typeof quad.object === "string" ? { ...quad, objectType: range } : quad;
};

/**
 * Which bucket an instant falls in, over a span divided into a fixed number, or -1 outside the span.
 *
 * The division is by the span rather than by a rounded width, so a span that doesn't divide evenly still returns exactly
 * the buckets a read states. The last bucket includes the end, since a bucket after it doesn't exist to hold it.
 */
export function bucketOf(at: number, from: number, to: number, buckets: number): number {
	if (at < from || at > to) return -1;
	if (to === from) return 0;
	return Math.min(buckets - 1, Math.floor(((at - from) / (to - from)) * buckets));
}

/** Returns the set `map` holds under `key`, making the set where the map lacks it. */
function heldSet<T>(map: Map<string, Set<T>>, key: string): Set<T> {
	const held = map.get(key);
	if (held !== undefined) return held;
	const made = new Set<T>();
	map.set(key, made);
	return made;
}

/** Returns the list `map` holds under `key`, making the list where the map lacks it. */
function heldList<T>(map: Map<string, T[]>, key: string): T[] {
	const held = map.get(key);
	if (held !== undefined) return held;
	const made: T[] = [];
	map.set(key, made);
	return made;
}

/** The depth of a record whose containment doesn't reach a record of its type that isn't part of another: a record the
 *  store doesn't hold contains it, or its containment returns to itself. Such a record follows every record of the held
 *  hierarchy. */
const UNREACHED_DEPTH = Number.POSITIVE_INFINITY;

/**
 * Returns the keys that order a type's sample. A record follows the record of its type it is part of: the sample orders by
 * the depth of each record's containment, 1 for a record that isn't part of another, then holds the records with parts of
 * their own before the leaves of one depth, then orders by the type's read order: `defaultSort` in the direction a read
 * that doesn't state one sorts in, then by id. A sample within a limit then holds a type's top records and their nearest
 * parts, and the records it leaves out are parts of the records it holds.
 */
export function sampleOrder(defaultSort: string | undefined): TOrderKey[] {
	const { sortOrder } = statedQuery({ accessLevel: AccessQuery.all });
	const declared = defaultSort === undefined ? [{ key: ORDER_KEY.id, order: sortOrder }] : readOrder({ sortOrder }, defaultSort);
	return [{ key: ORDER_KEY.depth, order: "asc" }, { key: ORDER_KEY.hasParts, order: "desc" }, ...declared];
}

/**
 * Returns a type's cluster: its count, the subjects its sample holds in sample order, the count it leaves out under each
 * held subject that contains them, the count of the edges it leaves out of each, and the label of each. A cluster states `omittedUnder`
 * only where the sample leaves out a part of a held subject, and `omittedEdges` where it leaves out an edge of one. Every store returns
 * its clusters through this function.
 */
export function sampledCluster(
	type: string,
	totalCount: number,
	sampledSubjects: string[],
	omitted: Required<Pick<TCluster, "omittedUnder" | "omittedEdges">>,
	displayLabels: Record<string, string>,
): TCluster {
	const stated = Object.fromEntries(Object.entries(omitted).filter(([, left]) => Object.keys(left).length > 0));
	return { type, totalCount, sampledCount: sampledSubjects.length, omittedCount: Math.max(0, totalCount - sampledSubjects.length), sampledSubjects, displayLabels, ...stated };
}

/** Returns a type's subjects in `sampleOrder`. `parentOf` holds the subject of the type each subject is part of, and
 *  `sortValueOf` the value of a declared field of a subject. */
function inSampleOrder(subjects: readonly string[], parentOf: ReadonlyMap<string, string>, defaultSort: string | undefined, sortValueOf: (subject: string) => unknown): string[] {
	const held = new Set(subjects);
	const depthOf = (subject: string): number => {
		const seen = new Set([subject]);
		for (let parent = parentOf.get(subject); parent !== undefined; parent = parentOf.get(parent)) {
			if (!held.has(parent) || seen.has(parent)) return UNREACHED_DEPTH;
			seen.add(parent);
		}
		return seen.size;
	};
	const parents = new Set(parentOf.values());
	const keyed = subjects.map((subject) => ({ subject, depth: depthOf(subject), hasParts: parents.has(subject) ? 1 : 0 }));
	const keyValue = (key: string, item: (typeof keyed)[number]): unknown =>
		key === ORDER_KEY.depth ? item.depth : key === ORDER_KEY.hasParts ? item.hasParts : key === ORDER_KEY.id ? item.subject : sortValueOf(item.subject);
	return keyed.sort(compareByOrder(sampleOrder(defaultSort), keyValue)).map(({ subject }) => subject);
}

/** The relations through which a graph places a record, in the order a sample states them: the whole it is part of, the record before it, the record it replies to, and its parties. */
const PLACING_RELATIONS = [LinkRelations.PART_OF.rel, LinkRelations.PRECEDED_BY.rel, LinkRelations.IN_REPLY_TO.rel, LinkRelations.IN_ROLE_OF.rel];

/** Returns `edges` in the order in which a sample states a record's edges: those that place the record, in the order of `PLACING_RELATIONS`, then the others, each by name.
 *  `surfaces` are those of the types that hold the edges, and classify each edge a type declares under a name of its own. Every store bounds a record's edges in this order. */
export function statedEdgeOrder(edges: readonly string[], surfaces: ReadonlyArray<Pick<TQuerySurface, "rels"> | undefined>): string[] {
	const placeOf = (edge: string): number => {
		const rels = [edge, ...surfaces.flatMap((surface) => surface?.rels[edge] ?? [])];
		const place = PLACING_RELATIONS.findIndex((placing) => rels.some((rel) => isSubPropertyOf(rel, placing)));
		return place === -1 ? PLACING_RELATIONS.length : place;
	};
	return [...edges].sort().sort((a, b) => placeOf(a) - placeOf(b));
}

/** Returns the `quads` of one type with at most `OUTGOING_EDGE_LIMIT` edges of each subject, by `statedEdgeOrder` and then in the order held, and the count of the edges left out of each subject that has more. */
function withinEdgeLimit(quads: readonly TQuad[], surface: Pick<TQuerySurface, "rels"> | undefined): { quads: TQuad[]; omittedEdges: Record<string, number> } {
	const edgesOf = Map.groupBy(
		quads.filter(({ objectType }) => objectType !== undefined),
		({ subject }) => subject,
	);
	const over = [...edgesOf].filter(([, edges]) => edges.length > OUTGOING_EDGE_LIMIT);
	const left = new Set(
		over.flatMap(([, edges]) => {
			const byRelation = Map.groupBy(edges, ({ predicate }) => predicate);
			return statedEdgeOrder([...byRelation.keys()], [surface])
				.flatMap((relation) => byRelation.get(relation) ?? [])
				.slice(OUTGOING_EDGE_LIMIT);
		}),
	);
	return { quads: quads.filter((quad) => !left.has(quad)), omittedEdges: Object.fromEntries(over.map(([subject, edges]) => [subject, edges.length - OUTGOING_EDGE_LIMIT])) };
}

/** The fields a sample states of the records of one type, or undefined where the sample states every field each record holds. */
type TStatedFieldsOf = (type: string) => readonly string[] | undefined;

/** The part of each type's sample a read returns: how many records it holds at most, after how many. */
type TSampledPart = Pick<TClusteredQuadsOpts, "perTypeLimit" | "offset">;

/**
 * Groups quads by named graph, keeps up to `perTypeLimit` distinct subjects of each group in `sampleOrder`, after the `offset`
 * that the parts before this one hold, and summarizes each group as a TCluster, with the count of the records that this part and those
 * before it leave out under each record they hold that contains them.
 * `sampledElsewhere` holds the quads another store already sampled, so a merged count holds each subject once. Each record
 * this sample holds is labelled the way every producer labels it: its declared title, the shortest linked body's text, or
 * its id. `statedFields` names the fields the sample states of each type, which a graph's sample draws: a type it names no
 * fields of, an edge, and a record's link are stated beside whatever it names, and the cluster's labels are read from
 * every field the store holds, so a record titled by a field the sample doesn't state is still labelled.
 */
export function sliceQuadsPerType(
	quads: readonly TQuad[],
	{ perTypeLimit, offset = 0 }: TSampledPart,
	sampledElsewhere: readonly TQuad[],
	declared: TSampledDeclarationOf,
	statedFields?: TStatedFieldsOf,
): TClusteredQuads {
	const sampledByType = new Map<string, Set<string>>();
	for (const q of sampledElsewhere) heldSet(sampledByType, q.namedGraph).add(q.subject);
	const subjectsByType = new Map<string, Set<string>>();
	const quadsByType = new Map<string, TQuad[]>();
	const quadsBySubject = new Map<string, TQuad[]>();
	const contentBySubject = new Map<string, string>();
	const ownedSubjects = new Set<string>();
	const parentOf = new Map<string, string>();
	const edgeOf = ({ namedGraph, subject, predicate, object }: TQuad): string => JSON.stringify([namedGraph, subject, predicate, object]);
	const edges = new Set(quads.flatMap((q) => (q.objectType === undefined ? [] : [edgeOf(q)])));
	for (const held of quads) {
		const q = asDeclared(held, declared);
		// A record that holds an edge as a field too states it once.
		if (q !== held && edges.has(edgeOf(q))) continue;
		heldSet(subjectsByType, q.namedGraph).add(q.subject);
		heldList(quadsByType, q.namedGraph).push(q);
		heldList(quadsBySubject, q.subject).push(q);
		if (q.predicate === LinkRelations.CONTENT.rel && typeof q.object === "string") contentBySubject.set(q.subject, q.object);
		if (q.objectType !== undefined && ownedOf(declared, q.namedGraph).has(q.predicate)) ownedSubjects.add(String(q.object));
		if (q.predicate === LinkRelations.PART_OF.rel && q.objectType === q.namedGraph && typeof q.object === "string") parentOf.set(q.subject, q.object);
	}
	const bodyFor = (b: string): string | undefined => (ownedSubjects.has(b) ? contentBySubject.get(b) : undefined);
	const sampledQuads: TQuad[] = [];
	const clusters: TCluster[] = [];
	for (const [type, subjectSet] of subjectsByType) {
		const declaration = declared(type);
		const sortField = declaration?.defaultSort;
		const sortValueOf = (subject: string): unknown => quadsBySubject.get(subject)?.find((q) => q.namedGraph === type && q.predicate === sortField)?.object;
		const alreadySampled = heldSet(sampledByType, type);
		const newSubjects = inSampleOrder([...subjectSet], parentOf, sortField, sortValueOf).filter((s) => !alreadySampled.has(s));
		const through = offset + perTypeLimit;
		const keep = new Set([...alreadySampled, ...newSubjects.slice(offset, through)]);
		const stated = statedFields?.(type);
		const owned = ownedOf(declared, type);
		const { quads: kept, omittedEdges } = withinEdgeLimit(
			heldList(quadsByType, type).filter(
				(q) =>
					keep.has(q.subject) && (stated === undefined || stated.includes(q.predicate) || q.predicate === HYPERMEDIA.LINKS || q.objectType !== undefined || owned.has(q.predicate)),
			),
			declaration?.surface,
		);
		for (const q of kept) sampledQuads.push(q);
		// A record left out under a record the sample holds is counted under that record, so a view draws it there.
		const read = new Set([...alreadySampled, ...newSubjects.slice(0, through)]);
		const leftUnder = Map.groupBy(newSubjects.slice(through), (subject) => parentOf.get(subject));
		const omittedUnder = Object.fromEntries([...leftUnder].flatMap(([parent, left]) => (parent !== undefined && read.has(parent) ? [[parent, left.length]] : [])));
		// A subject another store sampled labels itself, so this sample labels only the subjects it holds.
		const displayLabels: Record<string, string> = {};
		for (const subject of keep) {
			const held = quadsBySubject.get(subject);
			if (held !== undefined)
				displayLabels[subject] = displayLabelForQuads(
					type,
					subject,
					held,
					ownedOf(declared, type),
					bodyFor,
					declaration?.rels,
					declaredLabelFor(type, subject, quadsBySubject, bodyFor, declared, new Set()),
				);
		}
		clusters.push(sampledCluster(type, alreadySampled.size + subjectSet.size, [...keep], { omittedUnder, omittedEdges }, displayLabels));
	}
	return { quads: sampledQuads, clusters };
}

/** Returns the part of the sample of `quads` by type that `opts` states, as `sliceQuadsPerType` takes it, of the records `opts.only` names of each type it names. The cluster of a
 *  type `only` names counts every record of the type `quads` holds, so a view states how many records the narrowing leaves out. */
export function sliceOnlyPerType(
	quads: readonly TQuad[],
	opts: TSampledPart & Pick<TClusteredQuadsOpts, "only">,
	sampledElsewhere: readonly TQuad[],
	declared: TSampledDeclarationOf,
	statedFields?: TStatedFieldsOf,
): TClusteredQuads {
	const { only } = opts;
	if (only === undefined) return sliceQuadsPerType(quads, opts, sampledElsewhere, declared, statedFields);
	const named = new Map(Object.entries(only).map(([type, { ids }]) => [type, new Set(ids)]));
	const selected = quads.filter((q) => named.get(q.namedGraph)?.has(q.subject) ?? true);
	const sliced = sliceQuadsPerType(selected, opts, sampledElsewhere, declared, statedFields);
	const holding = Map.groupBy(quads, (q) => q.namedGraph);
	const heldOf = (type: string): number => new Set(holding.get(type)?.map((q) => q.subject)).size;
	const counted = (c: TCluster): TCluster => (named.has(c.type) ? { ...c, totalCount: heldOf(c.type), omittedCount: heldOf(c.type) - c.sampledCount } : c);
	return { quads: sliced.quads, clusters: sliced.clusters.map(counted) };
}
