/**
 * The dependency relations come from the declarations, an invalidation's children state their levels and refuse past their bounds, and a
 * write makes due only the standing queries whose level reads it.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { moreRestricted } from "../../domains/access-levels.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, PersistedVertexSchema, RESOURCE_LABEL } from "../../domains/resources.js";
import { declareDomain } from "../../domains/declared-at.js";
import { PROV_WAS_DERIVED_FROM } from "../../domains/vocabularies.js";
import { VIA_FIELD } from "../../steps/domains/quad-types.js";
import { STORE_WIDE } from "../../actuality/domains/feature-trace.js";
import { NODE_KEY } from "../domains/unit.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, earlDomainDefinitions, TEST_CASE_KIND } from "../../domains/earl.js";
import {
	INVALIDATION_DEPTH,
	INVALIDATION_DOMAINS,
	INVALIDATION_FANOUT,
	STANDING_QUERY_BOUND,
	invalidationIdOf,
	type TInvalidation,
	type TStandingQuery,
} from "../domains/invalidation.js";
import {
	childInvalidations,
	dueQuery,
	isDependencyEdge,
	declaredWaypointStatement,
	isWaypointQuery,
	registeredQuery,
	registeredWaypointQuery,
	standingQueryTest,
	waypointQueryIdOf,
	rootInvalidation,
	stalenessDeclarations,
	standingQueriesRefused,
	standingQueryIdOf,
	subscriptionsMatching,
	writeOf,
	type TDependent,
} from "./dependencies.js";
import { causeSaid, EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { EXPR } from "../../steps/domains/statement-ast.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { buildConcernCatalog } from "../../domains/hypermedia.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { ACTION_STATUS } from "../../domains/action-status.js";

const AT = new Date("2026-12-05T00:00:00.000Z");
const PAGE = "Page";
const SUMMARY = "Summary";
const PAGE_DOMAIN = declareDomain({
	selectors: ["page"],
	schema: PersistedVertexSchema.extend({ id: z.string() }),
	description: "A page a summary is derived from.",
	topology: { persistedAs: PAGE, identity: MADE_HERE, id: "id", accessLevel: Access.unrestricted, properties: { id: LinkRelations.IDENTIFIER.rel } },
});
const SUMMARY_DOMAIN = declareDomain({
	selectors: ["summary"],
	schema: PersistedVertexSchema.extend({ id: z.string() }),
	description: "A summary derived from a page, through an edge whose key isn't its relation's.",
	topology: {
		persistedAs: SUMMARY,
		identity: MADE_HERE,
		id: "id",
		accessLevel: [Access.confidential, Access.unrestricted],
		properties: { id: LinkRelations.IDENTIFIER.rel },
		edges: { source: { rel: LinkRelations.CONTEXT.rel, iri: PROV_WAS_DERIVED_FROM, range: PAGE }, cites: { rel: LinkRelations.CONTEXT.rel, range: PAGE } },
	},
});
const declarations = stalenessDeclarations(mapDefinitionsToDomains([PAGE_DOMAIN, SUMMARY_DOMAIN, ...INVALIDATION_DOMAINS], resolveOrigin));

describe("the dependency relations", () => {
	it("are PROV's used and wasDerivedFrom, a reply and each discourse relation, and an annotation's body it doesn't own", () => {
		expect(isDependencyEdge(LinkRelations.USED.rel, undefined)).toBe(true);
		expect(isDependencyEdge(LinkRelations.WAS_DERIVED_FROM.rel, undefined)).toBe(true);
		expect(isDependencyEdge(LinkRelations.IN_REPLY_TO.rel, undefined)).toBe(true);
		expect(isDependencyEdge(LinkRelations.QUESTION.rel, undefined)).toBe(true);
		expect(isDependencyEdge(LinkRelations.HAS_BODY.rel, { rel: LinkRelations.HAS_BODY.rel, range: RESOURCE_LABEL })).toBe(true);
		expect(isDependencyEdge(LinkRelations.HAS_BODY.rel, { rel: LinkRelations.HAS_BODY.rel, range: RESOURCE_LABEL, owns: true })).toBe(false);
		expect(isDependencyEdge(LinkRelations.TARGET.rel, undefined)).toBe(false);
	});

	it("read dcterms:conformsTo as a dependency, so a record that conforms to a waypoint's test case depends on it", () => {
		expect(isDependencyEdge(LinkRelations.CONFORMS_TO.rel, undefined)).toBe(true);
	});

	it("read a declared edge by its IRI, so a key that isn't its relation's states a dependency where its IRI does", () => {
		expect(declarations.relations).toContain("source");
		expect(declarations.relations).not.toContain("cites");
	});

	it("declare the engine's own types so a catalog of concerns reads them, each property under its own relation", () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains(INVALIDATION_DOMAINS, resolveOrigin), []);
		expect(Object.keys(catalog.persisted)).toEqual(expect.arrayContaining(INVALIDATION_DOMAINS.map(({ topology }) => topology?.persistedAs)));
	});

	it("start an invalidation on a write of a type that takes part, and not of plumbing", () => {
		expect(declarations.starts(PAGE)).toBe(true);
		expect(declarations.starts(INVALIDATION_DOMAINS[0]?.topology?.persistedAs as string)).toBe(false);
	});

	it("flag a record of a check actuality made where a record it used is written, and start an invalidation on the write of an assertion alone", () => {
		const observed = stalenessDeclarations(mapDefinitionsToDomains([PAGE_DOMAIN, ...earlDomainDefinitions], resolveOrigin));
		expect(observed.starts(EARL_LABEL.testCase), "an evaluation's write of a waypoint's test case").toBe(false);
		expect(observed.starts(EARL_LABEL.testResult), "an assertion's result, written with it").toBe(false);
		expect(observed.starts(EARL_LABEL.assertion), "an assertion, whose verdict another standing query reads").toBe(true);
		expect(observed.relations).toContain(EARL_ASSERTION_EDGE.used);
		expect(observed.dependentOf({ [NODE_KEY.type]: EARL_LABEL.assertion, id: "a1", accessLevel: Access.confidential, [VIA_FIELD]: [EARL_ASSERTION_EDGE.used] })).toEqual({
			label: EARL_LABEL.assertion,
			id: "a1",
			accessLevel: Access.confidential,
		});
	});

	it("read a returned record as a dependent where a dependency relation of its type reaches the record read", () => {
		const read = { [NODE_KEY.type]: SUMMARY, id: "s1", accessLevel: Access.unrestricted };
		expect(declarations.dependentOf({ ...read, [VIA_FIELD]: ["source"] })).toEqual({ label: SUMMARY, id: "s1", accessLevel: Access.unrestricted });
		expect(declarations.dependentOf({ ...read, [VIA_FIELD]: ["cites"] })).toBeUndefined();
	});
});

/** The root invalidation of a write of the page `p1`, as its record states it. */
const ROOT: TInvalidation = { ...(rootInvalidation({ label: PAGE, id: "p1" }, AT, Access.confidential) as unknown as TInvalidation), actionStatus: ACTION_STATUS.active };
const dependent = (id: string, accessLevel: TDependent["accessLevel"]): TDependent => ({ label: SUMMARY, id, accessLevel });

describe("a standing query's test case", () => {
	it("is a waypoint where the query is a waypoint's, and else a watched statement", () => {
		const query = { name: "the pages are held", accessLevel: Access.disclosed };
		expect(standingQueryTest({ ...query, id: waypointQueryIdOf(query.name, query.accessLevel) }).kind).toBe(TEST_CASE_KIND.waypoint);
		expect(standingQueryTest({ ...query, id: "watched-1" }).kind).toBe(TEST_CASE_KIND.watchedStatement);
	});
});

describe("an invalidation's children", () => {
	it("invalidate each dependent at the more restricted of the upstream's level and its own, once for one write", () => {
		const children = childInvalidations(ROOT, Access.unrestricted, 2, [dependent("s1", Access.unrestricted), dependent("s2", Access.confidential)], AT);
		if ("refused" in children) throw new Error(causeSaid(children.refused));
		expect(children.nodes.map(({ id, accessLevel, depth }) => ({ id, accessLevel, depth }))).toEqual([
			{ id: invalidationIdOf({ label: SUMMARY, id: "s1" }, AT.toISOString()), accessLevel: Access.unrestricted, depth: 1 },
			{ id: invalidationIdOf({ label: SUMMARY, id: "s2" }, AT.toISOString()), accessLevel: Access.confidential, depth: 1 },
		]);
		expect(moreRestricted(Access.confidential, Access.unrestricted)).toBe(Access.confidential);
		expect(moreRestricted(Access.disclosed, Access.unrestricted), "a disclosed record and an unrestricted one have the same readers").toBe(Access.unrestricted);
	});

	it("refuse whole past the fan-out bound and past the depth bound, with the bound, what the attempt states of it and the remedy that opens the upstream record", () => {
		const many = Array.from({ length: INVALIDATION_FANOUT + 1 }, (_, at) => dependent(`s${at}`, Access.unrestricted));
		const remedy = individualRemedy({ persistedAs: PAGE, id: "p1" });
		expect(childInvalidations(ROOT, Access.unrestricted, many.length, many, AT)).toEqual({
			refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.dependents, stated: String(many.length), held: String(INVALIDATION_FANOUT) },
			remedy,
		});
		expect(childInvalidations({ ...ROOT, depth: INVALIDATION_DEPTH }, Access.unrestricted, 1, [dependent("s1", Access.unrestricted)], AT)).toEqual({
			refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.depth, stated: String(INVALIDATION_DEPTH + 1), held: String(INVALIDATION_DEPTH) },
			remedy,
		});
		expect(childInvalidations(ROOT, Access.unrestricted, 0, [], AT)).toEqual({ nodes: [] });
	});

	it("refuse the standing queries of a write past their bound, with the remedy that opens the written record", () => {
		expect(standingQueriesRefused({ label: PAGE, id: "p1" }, STANDING_QUERY_BOUND + 1)).toEqual({
			refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.standingQueries, stated: String(STANDING_QUERY_BOUND + 1), held: String(STANDING_QUERY_BOUND) },
			remedy: individualRemedy({ persistedAs: PAGE, id: "p1" }),
		});
	});
});

/** A read statement a standing query holds: a read of the pages. */
const PAGES_READ = { statement: { functor: "pages_held", args: [{ name: "type", expr: { kind: EXPR.literal, text: PAGE } }], options: [] }, line: `list "${PAGE}"` };

/** A standing query evaluated at `accessLevel` that read the keys `readKeys`. */
const standing = (id: string, accessLevel: TStandingQuery["accessLevel"], readKeys: string[] | undefined): TStandingQuery => ({
	id,
	name: id,
	statement: PAGES_READ,
	accessLevel,
	actionStatus: ACTION_STATUS.completed,
	attempts: 1,
	scheduledTime: AT.toISOString(),
	generatedAtTime: AT.toISOString(),
	...(readKeys === undefined ? {} : { readKeys, verdict: "refuted" }),
});

/** The principal that registers a watched query. */
const SUBSCRIBER = "did:key:subscriber";

describe("a registered standing query", () => {
	it("is due at once at its subscriber's level under the id of its name and level, and removes what an earlier registration's evaluations wrote", () => {
		const node = registeredQuery("the pages are held", PAGES_READ, Access.disclosed, SUBSCRIBER, AT);
		expect(node).toMatchObject({
			id: standingQueryIdOf("the pages are held", Access.disclosed, SUBSCRIBER),
			name: "the pages are held",
			statement: PAGES_READ,
			accessLevel: Access.disclosed,
			actionStatus: ACTION_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			verdict: null,
			readKeys: null,
			refused: null,
			remedy: null,
			endedAtTime: null,
		});
		expect(standingQueryIdOf("the pages are held", Access.unrestricted, SUBSCRIBER)).not.toBe(node.id);
		expect(standingQueryIdOf("the pages are held", Access.disclosed, "did:key:another"), "another subscriber's query of the name").not.toBe(node.id);
	});

	it("is a waypoint's under the id its outcome and level derive, which a name `watch` registers doesn't take, and its statement is the one a declared rule states", () => {
		const node = registeredWaypointQuery("the pages are held", PAGES_READ, Access.disclosed, AT);
		expect(node).toMatchObject({ id: waypointQueryIdOf("the pages are held", Access.disclosed), name: "the pages are held", statement: PAGES_READ, verdict: null });
		expect(node.id, "a watched query of the outcome is another query").not.toBe(standingQueryIdOf("the pages are held", Access.disclosed, SUBSCRIBER));
		const held = { id: String(node.id), name: "the pages are held", accessLevel: Access.disclosed, statement: PAGES_READ };
		expect(isWaypointQuery(held)).toBe(true);
		expect(isWaypointQuery({ ...held, id: standingQueryIdOf("the pages are held", Access.disclosed, SUBSCRIBER) })).toBe(false);
		expect(isWaypointQuery({ ...held, accessLevel: Access.unrestricted }), "a level other than the one the id derives from").toBe(false);
		const otherLine = { ...PAGES_READ, line: `${PAGES_READ.line} again` };
		expect(declaredWaypointStatement([otherLine, PAGES_READ], held)).toEqual(PAGES_READ);
		expect(declaredWaypointStatement([otherLine], held), "a rule that states another line").toBeUndefined();
		expect(
			declaredWaypointStatement([{ ...PAGES_READ, statement: { ...PAGES_READ.statement, functor: "other" } }], held),
			"a rule whose statement differs under one line",
		).toBeUndefined();
	});
});

describe("a standing query a later write makes due again", () => {
	it("removes the end of its last evaluation, so it is never scheduled after it ended", () => {
		const later = new Date(AT.getTime() + 60_000);
		const ended = { ...standing("pages", Access.confidential, ["key"]), endedAtTime: AT.toISOString() };
		expect(dueQuery(ended, later)).toMatchObject({ actionStatus: ACTION_STATUS.potential, attempts: 0, scheduledTime: later.toISOString(), endedAtTime: null });
	});
});

describe("the standing queries a write makes due", () => {
	const queries = [
		standing(Access.unrestricted, Access.unrestricted, [PAGE]),
		standing(Access.disclosed, Access.disclosed, [`${PAGE}:p1`]),
		standing(Access.confidential, Access.confidential, [STORE_WIDE]),
		standing("elsewhere", Access.confidential, [SUMMARY]),
		standing("unevaluated", Access.confidential, undefined),
	];
	it("are those whose read keys hold a key of the write, at a level that reads the written record", () => {
		expect(subscriptionsMatching(writeOf({ label: PAGE, id: "p1" }, Access.unrestricted), queries).map(({ id }) => id)).toEqual([
			Access.unrestricted,
			Access.disclosed,
			Access.confidential,
		]);
	});
	it("never include an unrestricted or a disclosed standing query for a confidential write, and include each for a disclosed one", () => {
		expect(subscriptionsMatching(writeOf({ label: PAGE, id: "p1" }, Access.confidential), queries).map(({ id }) => id)).toEqual([Access.confidential]);
		expect(subscriptionsMatching(writeOf({ label: PAGE, id: "p1" }, Access.disclosed), queries).map(({ id }) => id)).toEqual([
			Access.unrestricted,
			Access.disclosed,
			Access.confidential,
		]);
	});
});
