/**
 * The dependency facts the staleness engine reads, and what an invalidation writes from them (reactive-proof-graph.md, "Design note:
 * the staleness engine"). A derivation states what it rests on as an edge to the record it read: PROV's `used` and `wasDerivedFrom`,
 * a record's `dcterms:conformsTo` to a waypoint's test case, an EARL assertion's `used`, which names what the waypoint's proof read at
 * the assertion's level, a Note's reply to the
 * turn or the record it follows (`as:inReplyTo` and the discourse relations), and an annotation's body where the annotation doesn't own
 * it, as a Tagging names its Concept. A relation that owns its target is part of its record's unit and isn't a
 * dependency. An edge declared `addsTo` states the reverse: what was derived from its target depends on the record, as a summary of a
 * collection depends on each tagging that adds to it. The relations are read from the declarations, so a type that states one of these edges joins the engine without a list.
 */
import { AS_IN_REPLY_TO, DCTERMS_CONFORMS_TO, PROV_USED, PROV_WAS_DERIVED_FROM } from "../../domains/vocabularies.js";
import { LinkRelations, REL_CONTEXT, type TRel } from "../../domains/link-relations.js";
import { DISCOURSE_RELS, NOTE_STATEMENT_FIELD } from "../../domains/note-domain.js";
import { NOTE_LABEL } from "../../domains/record-labels.js";
import { getPersistedDomains } from "../../domains/domains.js";
import type { TRegisteredDomain } from "../../domains/domain-definition.js";
import { topologyEdges, type TEdgeDef, type THypermediaTopology, type TTypeLevels } from "../../domains/domain-topology.js";
import { Access, ACCESS_BROADEST_FIRST, moreRestricted, statedLevel, withinAccess, type AccessLevel, visibilityOf } from "../../domains/access-levels.js";
import { individualRemedy } from "../../domains/references.js";
import { canonicalJson, contentAddress } from "../../domains/content-address.js";
import { EARL_LABEL, TEST_CASE_KIND, watchedTestCase, waypointTestCase, type TNamedTest } from "../../domains/earl.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import { boundRefusal, type TCausedRefusal } from "../../domains/refusal-terms.js";
import type { TRemedy } from "../../transport/domains/rpc-wire.js";
import { VIA_FIELD } from "../../steps/domains/quad-types.js";
import { dueAgainAt, dueAt } from "../domains/queue.js";
import { NODE_KEY, referenceTo, type TNode, type TRecordName } from "../domains/unit.js";
import {
	INVALIDATION_DEPTH,
	INVALIDATION_EDGE,
	INVALIDATION_FANOUT,
	INVALIDATION_LABEL,
	REDISPATCH_BOUND,
	STANDING_QUERY_BOUND,
	STANDING_QUERY_EDGE,
	STANDING_QUERY_LABEL,
	invalidationIdOf,
	type TInvalidation,
	type TStandingQuery,
} from "../domains/invalidation.js";
import { writeKeysOf } from "../../actuality/derivations/store-keys.js";
import type { TStatedStatement } from "../../steps/domains/statement-value.js";

/** The IRIs of the relations by which a record states that it was derived from, used, or conforms to another record. A record that
 *  conforms to a waypoint's test case rests on the records the waypoint's proof read. */
const DEPENDENCY_IRIS: ReadonlySet<string> = new Set([PROV_USED, PROV_WAS_DERIVED_FROM, AS_IN_REPLY_TO, DCTERMS_CONFORMS_TO]);
const DISCOURSE: ReadonlySet<string> = new Set(DISCOURSE_RELS);

/** The relation `key` states, as `edge` declares it or as the vocabulary does where `edge` is undefined. */
const relationOf = (key: string, edge: TEdgeDef | undefined) => (edge?.rel === undefined ? key : edge.rel);
/** The IRI of the relation `key` states. */
const iriOf = (key: string, edge: TEdgeDef | undefined) => (edge?.iri === undefined ? REL_CONTEXT[relationOf(key, edge) as TRel] : edge.iri);

/** Whether the relation `key`, declared as `edge` or written as a vocabulary edge where `edge` is undefined, states a dependency. */
export function isDependencyEdge(key: string, edge: TEdgeDef | undefined): boolean {
	if (edge?.owns === true) return false;
	const rel = relationOf(key, edge);
	return DEPENDENCY_IRIS.has(iriOf(key, edge)) || DISCOURSE.has(rel) || rel === LinkRelations.HAS_BODY.rel;
}

/** Whether `key` is the edge of a step cell, a Note that holds a statement, to the record of the step it last ran, whose verdict the cell shows. A Note a step wrote states its
 *  step by the same edge and doesn't depend on that step's verdict. */
const showsStep = (key: string, record: Readonly<Record<string, unknown>>): boolean => key === LinkRelations.SEQ_PATH.rel && record[NOTE_STATEMENT_FIELD] !== undefined;

/** A record that depends on another: its type, its id and its level. */
export type TDependent = TRecordName & { readonly accessLevel: AccessLevel };

/** What the engine reads of the declarations: the relations a read of a record's dependents follows, those among them that state a record
 *  was derived from another, the edges by which a record of a type adds to what another holds, whether a write of a type starts an
 *  invalidation, and which records a read returns depend on the record it read them for. */
export type TStalenessDeclarations = {
	readonly relations: readonly string[];
	readonly derivations: readonly string[];
	addsTo(label: string): readonly string[];
	starts(label: string): boolean;
	dependentOf(record: Readonly<Record<string, unknown>>): TDependent | undefined;
};

/** Whether records of `topology` take part: a type whose records are plumbing or instrumentation doesn't start an invalidation and isn't
 *  flagged, since its records are what a store or actuality keeps to do its work. */
const takesPart = (topology: THypermediaTopology): boolean => topology.plumbing !== true && topology.instrumentation !== true;

// X-DECISION: a type whose records state a check actuality made (`observesActuality`) is flagged where a record it used is written, and
// its own write doesn't start an invalidation, except an EARL assertion's: an assertion states a verdict another standing query can read,
// so its write makes that query due again, and its attempt makes due no query whose own evaluation wrote it (`assertedSubject`). An
// assertion states its test case and its result in the same write, so their own writes don't start one.
/** Whether a write of a record of `topology` starts an invalidation: a type that takes part and doesn't record a check actuality made,
 *  or the EARL assertion. */
const startsInvalidation = (topology: THypermediaTopology): boolean =>
	takesPart(topology) && (topology.observesActuality !== true || topology.persistedAs === EARL_LABEL.assertion);

/** Returns what the engine reads of `domains`. */
export function stalenessDeclarations(domains: Record<string, TRegisteredDomain>): TStalenessDeclarations {
	const persisted = getPersistedDomains(domains).map(({ topology }) => topology);
	const byLabel = new Map(persisted.map((topology) => [topology.persistedAs, topology]));
	// A store reads the relations its types declare, so a dependency is read through a declared edge. A record of a type that doesn't take
	// part isn't a dependent, so the edges its type alone declares, as a step record's `askedIn` to its cell, aren't read.
	const declared = persisted.filter(takesPart).flatMap((topology) => Object.entries(topologyEdges(topology)).filter(([key, edge]) => isDependencyEdge(key, edge)));
	const relations = [...new Set([...declared.map(([key]) => key), ...(byLabel.has(NOTE_LABEL) ? [LinkRelations.SEQ_PATH.rel] : [])])].sort();
	const derivations = [...new Set(declared.flatMap(([key, edge]) => (iriOf(key, edge) === PROV_WAS_DERIVED_FROM ? [key] : [])))].sort();
	/** Whether `key` states a dependency for a record of `topology`, as its type declares the edge. */
	const dependsBy = (topology: THypermediaTopology, key: string) => {
		const edge = topologyEdges(topology)[key];
		return edge !== undefined && isDependencyEdge(key, edge);
	};
	return {
		relations,
		derivations,
		addsTo: (label) => {
			const topology = byLabel.get(label);
			return topology === undefined ? [] : Object.entries(topologyEdges(topology)).flatMap(([key, { addsTo }]) => (addsTo === true ? [key] : []));
		},
		starts: (label) => {
			const topology = byLabel.get(label);
			return topology !== undefined && startsInvalidation(topology);
		},
		dependentOf: (record) => {
			const label = record[NODE_KEY.type];
			const topology = typeof label === "string" ? byLabel.get(label) : undefined;
			if (topology === undefined || !takesPart(topology)) return undefined;
			const via = record[VIA_FIELD];
			if (!Array.isArray(via) || !via.some((key) => typeof key === "string" && (dependsBy(topology, key) || showsStep(key, record)))) return undefined;
			const id = record[topology.id];
			if (typeof id !== "string") throw new Error(`a ${topology.persistedAs} record returned by a read of dependents has no value in its id field "${topology.id}"`);
			return { label: topology.persistedAs, id, accessLevel: statedLevel(record.accessLevel) };
		},
	};
}

/** The fields and the edge a standing query's evaluations write, which a registration of its name again removes. */
const EVALUATED_FIELDS = ["verdict", "cause", "readKeys", STANDING_QUERY_EDGE.evaluatedBy, "error", "refused", "remedy"] as const satisfies readonly (
	| keyof TStandingQuery
	| typeof STANDING_QUERY_EDGE.evaluatedBy
)[];
/** The fields of an invalidation written at `now`: due at once, and generated then. */
const generatedAt = (now: Date) => ({ ...dueAt(now), generatedAtTime: now.toISOString() });

/** What an invalidation of a dependent states of the one that it follows from. */
type TInvalidating = Pick<TInvalidation, "id" | "invalidatedType" | "invalidatedId" | "atTime" | "depth">;

/** The invalidation a write of `record` at `atTime` starts: depth 0, confidential, since the instance reads which records were written, and
 *  due at once. */
export function rootInvalidation(record: TRecordName, atTime: Date, level: AccessLevel): TNode & TInvalidating {
	const at = atTime.toISOString();
	return {
		[NODE_KEY.type]: INVALIDATION_LABEL,
		id: invalidationIdOf(record, at),
		invalidatedType: record.label,
		invalidatedId: record.id,
		atTime: at,
		depth: 0,
		accessLevel: level,
		[INVALIDATION_EDGE.invalidated]: referenceTo(record.label, record.id),
		...generatedAt(atTime),
	};
}

/** The invalidation of the step `step`, written at `now`, whose verdict holds until `end`: its own, as a write of its record then would start, due at that time, so what shows the
 *  verdict is flagged once it no longer holds and the engine reads it again. */
export const endOfVerdict = (step: TRecordName, end: Date, now: Date): TNode => ({ ...rootInvalidation(step, end, Access.confidential), generatedAtTime: now.toISOString() });

/** The remedy of a set past its bound: it opens `upstream`, the record whose dependents or queries the set holds. */
const opensUpstream = (upstream: TRecordName): TRemedy => individualRemedy({ persistedAs: upstream.label, id: upstream.id });

/** What an invalidation's attempt writes of its dependents: an invalidation of each, or the refusal of a set past a bound. */
export type TChildInvalidations = { readonly nodes: readonly TNode[] } | TCausedRefusal;

/** The invalidations `parent`'s attempt writes of `dependents`, each at the more restricted of `upstream`, the level of what the reader of
 *  the child reads changed, and the dependent's level, and due at `now`. `reached` counts the records the read of dependents returned,
 *  plumbing and instrumentation among them. Refuses a read past `INVALIDATION_FANOUT`, and a child past `INVALIDATION_DEPTH`, whole:
 *  the cause states the bound, the count read or the depth a child would state, and the count the bound holds, and the remedy opens the
 *  upstream record. */
export function childInvalidations(parent: TInvalidating, upstream: AccessLevel, reached: number, dependents: readonly TDependent[], now: Date): TChildInvalidations {
	if (reached <= INVALIDATION_FANOUT && dependents.length === 0) return { nodes: [] };
	const invalidated = { label: parent.invalidatedType, id: parent.invalidatedId };
	if (reached > INVALIDATION_FANOUT) return boundRefusal(EXCEEDED_BOUND.dependents, reached, INVALIDATION_FANOUT, opensUpstream(invalidated));
	if (parent.depth + 1 > INVALIDATION_DEPTH) return boundRefusal(EXCEEDED_BOUND.depth, parent.depth + 1, INVALIDATION_DEPTH, opensUpstream(invalidated));
	return {
		nodes: dependents.map((dependent) => ({
			[NODE_KEY.type]: INVALIDATION_LABEL,
			id: invalidationIdOf(dependent, parent.atTime),
			invalidatedType: dependent.label,
			invalidatedId: dependent.id,
			atTime: parent.atTime,
			depth: parent.depth + 1,
			// A reader who doesn't read the upstream record doesn't read that it changed, and one who doesn't read the dependent doesn't
			// read its staleness.
			accessLevel: moreRestricted(upstream, dependent.accessLevel),
			[INVALIDATION_EDGE.invalidated]: referenceTo(dependent.label, dependent.id),
			[INVALIDATION_EDGE.wasInformedBy]: referenceTo(INVALIDATION_LABEL, parent.id),
			...generatedAt(now),
		})),
	};
}

/** A write as a standing query is matched against it: the keys it generates and the level of the written record. */
export type TWrite = { readonly keys: readonly string[]; readonly accessLevel: AccessLevel };

/** The write of `record` at `accessLevel`. */
export const writeOf = (record: TRecordName, accessLevel: AccessLevel): TWrite => ({ keys: writeKeysOf(record.label, record.id), accessLevel });

/** The standing queries of `queries` that `write` makes due: each one evaluated before, whose last evaluation read a key the write
 *  generates, and whose level reads the written record's level. A standing query at a level that doesn't read the record isn't made due,
 *  so a write a subscriber can't read doesn't change what the subscriber is sent. */
export function subscriptionsMatching(write: TWrite, queries: readonly TStandingQuery[]): TStandingQuery[] {
	const keys = new Set(write.keys);
	return queries.filter(
		({ readKeys, accessLevel }) => readKeys !== undefined && readKeys.some((key) => keys.has(key)) && withinAccess(write.accessLevel, visibilityOf(accessLevel)),
	);
}

/** The update that makes `query` due at `now`, as a later write it subscribes to requires, at the standing query's level. */
export const dueQuery = (query: TStandingQuery, now: Date): TNode => ({ [NODE_KEY.type]: STANDING_QUERY_LABEL, id: query.id, accessLevel: query.accessLevel, ...dueAgainAt(now) });

/** The levels the type declares a standing query at, by which a store writes one at its subscriber's read level. */
export const STANDING_QUERY_LEVELS: TTypeLevels = { type: STANDING_QUERY_LABEL, levels: ACCESS_BROADEST_FIRST };

// X-DECISION: a watched query's id states its subscriber, the principal the caller proved or the instance's own, so one caller's `watch`
// doesn't replace another's query of the same name; a waypoint's query stays at the id its outcome and level derive.
/** The id of the standing query `subscriber`, who reads at `level`, registers as `name`: a content address of the three, so a subscriber
 *  who registers a name again replaces its statement, and another subscriber, or one at another level, who states the same name registers another. */
export const standingQueryIdOf = (name: string, level: AccessLevel, subscriber: string): string => contentAddress(STANDING_QUERY_LABEL, [level, subscriber, name]);

// X-DECISION: the declared waypoint rule is the authority for a waypoint's standing query, and the record holds its evaluation state
// alone. Its id is a content address of the level and the waypoint's test case, a record name that no name `watch` takes states, so a
// `watch` of a waypoint's outcome registers another query and doesn't replace the waypoint's. The engine asserts the test case only for a
// record whose id is the one the waypoint's outcome derives and whose statement a declared rule of that outcome states
// (`declaredWaypointStatement`). The proof's line isn't part of the id, since a saved declaration's proof can name a record's id that a
// reader of the waypoint's query doesn't hold.
/** The id of the standing query of the waypoint `outcome` that a subscriber who reads at `level` registers by applying it. */
export const waypointQueryIdOf = (outcome: string, level: AccessLevel): string => contentAddress(STANDING_QUERY_LABEL, [level, waypointTestCase(outcome)]);

/** Whether `query` is the standing query of the waypoint its name states: its id is the one `waypointQueryIdOf` derives from its name
 *  and its level. */
export const isWaypointQuery = (query: Pick<TStandingQuery, "id" | "name" | "accessLevel">): boolean => query.id === waypointQueryIdOf(query.name, query.accessLevel);

/** The EARL test case `query`'s evaluations assert, by its id, its name and its kind: the waypoint's where it is a waypoint's standing
 *  query, and else the watched statement's own, which its id names, with the source of the file that declares it where the query states it. */
export const standingQueryTest = (query: Pick<TStandingQuery, "id" | "name" | "accessLevel" | "sourcePath">): TNamedTest => ({
	...(isWaypointQuery(query)
		? { id: waypointTestCase(query.name).id, kind: TEST_CASE_KIND.waypoint }
		: { id: watchedTestCase(query.id).id, kind: TEST_CASE_KIND.watchedStatement }),
	name: query.name,
	...(query.sourcePath === undefined ? {} : { sourcePath: query.sourcePath }),
});

/** The statement of `declared`, the statements of the rules of a waypoint whose proof reads, that `query` holds, compared as canonical
 *  JSON of the statement and its line. Undefined where no declared rule states the query's statement. */
export const declaredWaypointStatement = (declared: readonly TStatedStatement[], query: Pick<TStandingQuery, "statement">): TStatedStatement | undefined =>
	declared.find((statement) => canonicalJson(statement) === canonicalJson(query.statement));

/** The refusal of an evaluation of the waypoint query `query`, whose statement none of the `declared` statements of its waypoint's rules
 *  states, with the remedy that opens the query. A line that applies the waypoint registers its declared proof again. */
export const undeclaredWaypointRefused = (
	query: Pick<TStandingQuery, "id" | "statement">,
	declared: readonly TStatedStatement[],
): { readonly refused: TRefusalCause; readonly remedy: TRemedy } => ({
	refused: { cause: REFUSAL_CAUSE.mismatch, field: "statement", expected: declared.map(({ line }) => line).join("; "), stated: query.statement.line },
	remedy: individualRemedy({ persistedAs: STANDING_QUERY_LABEL, id: query.id }),
});

/** The record of a standing query `id` that a subscriber who reads at `level` registers as `name` for `statement` at `now`, with
 *  `sourcePath`, the source of the file that declares it, where the line that registers it states one. */
const registered = (id: string, name: string, statement: TStatedStatement, level: AccessLevel, now: Date, sourcePath?: string): TNode => ({
	[NODE_KEY.type]: STANDING_QUERY_LABEL,
	id,
	name,
	statement,
	...(sourcePath === undefined ? {} : { sourcePath }),
	accessLevel: level,
	generatedAtTime: now.toISOString(),
	...dueAgainAt(now),
	...Object.fromEntries(EVALUATED_FIELDS.map((field) => [field, null])),
});

// X-DECISION: a subscriber who registers a name again at its level replaces the statement, so the verdict, the keys and the outcome of
// the earlier statement's evaluations are removed with it.
/** The standing query `subscriber`, who reads at `level`, registers as `name` for `statement` at `now`: due at once, without a verdict, the
 *  keys or the outcome of an evaluation, which a null removes where the store holds the subscriber's earlier registration of the name. */
export const registeredQuery = (name: string, statement: TStatedStatement, level: AccessLevel, subscriber: string, now: Date, sourcePath?: string): TNode =>
	registered(standingQueryIdOf(name, level, subscriber), name, statement, level, now, sourcePath);

/** The standing query of the waypoint `outcome` whose proof is `statement`, which a subscriber who reads at `level` registers by applying
 *  the waypoint at `now`, as `registeredQuery` states one under the id `waypointQueryIdOf` derives. */
export const registeredWaypointQuery = (outcome: string, statement: TStatedStatement, level: AccessLevel, now: Date, sourcePath?: string): TNode =>
	registered(waypointQueryIdOf(outcome, level), outcome, statement, level, now, sourcePath);

/** The refusal of a match of the write of `record` against `read` standing queries, more than `STANDING_QUERY_BOUND`, with the remedy
 *  that opens the written record. */
export const standingQueriesRefused = (record: TRecordName, read: number): TCausedRefusal =>
	boundRefusal(EXCEEDED_BOUND.standingQueries, read, STANDING_QUERY_BOUND, opensUpstream(record));

/** The refusal of the `stated`th dispatch of a step cell in one tick, past `REDISPATCH_BOUND`, with the remedy that opens the cell. */
export const redispatchesRefused = (cell: TRecordName, stated: number): TCausedRefusal => boundRefusal(EXCEEDED_BOUND.redispatches, stated, REDISPATCH_BOUND, opensUpstream(cell));
