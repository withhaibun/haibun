/**
 * The members a class expression entails: the records of each type a named class subsumes through its declared IRI, the records
 * an existential over a property reaches, and the refusal of a property the ontology doesn't hold.
 */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { Access, GeneratedAtTimeSchema, UNSERVED_RECORDS, LinkRelations, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { directStaleRecordsPorts } from "@haibun/core/lib/test/stale-records-ports.js";
import { storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import { reasoner } from "../root.js";
import { ClassExpressionClaims, countedMembers, expressionCompletions, truncationOf } from "./members.js";
import { unknownPropertyRefusal } from "@haibun/core/lib/records/derivations/class-expression.js";
import { REASONING_READ_CEILING } from "../domains/reasoning.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { RecordQueries } from "@haibun/core/lib/records/pipelines/record-query.js";
import { NAMESPACE, PROV_ACTIVITY, PROV_ENTITY, PROV_PLAN } from "@haibun/core/lib/domains/vocabularies.js";
import { registerVocabulary, vocabularyEntry } from "@haibun/core/lib/domains/vocabulary-registry.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

const [STEP, NOTE] = ["Step", "Note"];
const typeOf = (persistedAs: string, type: string) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: z.object({
			id: z.string(),
			content: z.string().optional(),
			kind: z.string().optional(),
			about: z.string().optional(),
			cites: z.string().optional(),
			by: z.string().optional(),
			generatedAtTime: GeneratedAtTimeSchema,
		}),
		description: persistedAs,
		topology: {
			persistedAs,
			identity: MADE_HERE,
			type,
			id: "id",
			accessLevel: Access.confidential,
			properties: { id: LinkRelations.IDENTIFIER.rel, content: LinkRelations.CONTENT.rel, kind: LinkRelations.CONTEXT.rel },
			edges: {
				about: { rel: LinkRelations.PART_OF.rel, range: STEP },
				cites: { rel: LinkRelations.CONFORMS_TO.rel, range: STEP, reference: true },
				by: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: STEP, maker: MAKER.source },
				[LinkRelations.WAS_ATTRIBUTED_TO.rel]: { rel: LinkRelations.WAS_ATTRIBUTED_TO.rel, range: STEP, reference: true, maker: MAKER.source },
				[LinkRelations.IN_REPLY_TO.rel]: { rel: LinkRelations.IN_REPLY_TO.rel, range: STEP, reference: true },
				[LinkRelations.NARRATE.rel]: { rel: LinkRelations.NARRATE.rel, range: STEP, reference: true },
			},
		},
	});
const definitions = [typeOf(STEP, PROV_ACTIVITY), typeOf(NOTE, PROV_ENTITY)];
const domains = mapDefinitionsToDomains(definitions, resolveOrigin);
/** Two steps, and a note about the second. */
const FACTS: [string, string, string, string][] = [
	["s1", "id", "s1", STEP],
	["s2", "id", "s2", STEP],
	["n1", "id", "n1", NOTE],
	["n1", "about", "s2", NOTE],
];

async function storeWith(): Promise<IQuadStore> {
	const store = storeOfDomains(definitions);
	for (const [subject, predicate, object, namedGraph] of FACTS)
		await store.merge({ "@type": namedGraph, "@id": subject, [predicate]: object, generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
	return store;
}
/** A store that refuses a read of quads without a key, as a store that indexes its records by key does, and serves reads of records. */
const keyedOnly = (store: IQuadStore): IQuadStore =>
	new Proxy(store, {
		get: (target, property, receiver) =>
			property === "query"
				? (pattern: { subject?: unknown }) => (pattern.subject === undefined ? Promise.reject(new Error("a read of quads names a subject")) : target.query(pattern as never))
				: Reflect.get(target, property, receiver),
	});
const claimsOver = (store: IQuadStore) => new ClassExpressionClaims({ reasoner: reasoner(), store, domains, records: UNSERVED_RECORDS });
const entailedIn = (store: IQuadStore, expression: string) => claimsOver(keyedOnly(store)).entailedMembers(expression);
const entailed = async (expression: string) => entailedIn(await storeWith(), expression);
const members = async (expression: string) => (await entailed(expression)).members;
const sorted = (found: { persistedAs: string; id: string }[]) => found.map(({ persistedAs, id }) => `${persistedAs}:${id}`).sort();
const foundIn = (store: IQuadStore) => async (expression: string) => sorted((await entailedIn(store, expression)).members);

describe("entailedMembers", () => {
	it("reads each type's records in pages through the store's read of records, from a store that refuses reads without a key", { timeout: 30_000 }, async () => {
		expect(await entailed("Step")).toMatchObject({ truncated: [] });
		expect(countedMembers(await entailed("Step")), "a count of what the reads entail").toMatchObject({ total: 2, saturated: false });
	});

	it("states the types whose reads stopped at the ceiling, as a floor of the count and in an unknown claim's reason", () => {
		const stopped = { members: [], truncated: [STEP] };
		expect(countedMembers(stopped)).toEqual({ members: [], total: 0, saturated: true });
		expect(truncationOf(stopped)).toBe(` The reads of ${STEP} stopped at ${REASONING_READ_CEILING} records, and the records after them weren't read.`);
		expect(truncationOf({ truncated: [] })).toBe("");
	});

	it("returns the records of each type a named class subsumes, through the IRI the type declares", { timeout: 30_000 }, async () => {
		expect(sorted(await members(PROV_ACTIVITY))).toEqual(["Step:s1", "Step:s2"]);
		expect(sorted(await members("Note or Step"))).toEqual(["Note:n1", "Step:s1", "Step:s2"]);
	});

	it("returns the records an existential over a property reaches, and the records it names by value", { timeout: 30_000 }, async () => {
		expect(sorted(await members(`${LinkRelations.PART_OF.rel} some Step`))).toEqual(["Note:n1"]);
		expect(sorted(await members(`Note and ${LinkRelations.PART_OF.rel} value Step:s2`))).toEqual(["Note:n1"]);
		expect(await members(`${LinkRelations.PART_OF.rel} value Step:s1`)).toEqual([]);
	});

	it("returns the records an existential reaches through a reference to a record the store doesn't hold, whose type the reference states", { timeout: 30_000 }, async () => {
		const store = await storeWith();
		await store.merge({ "@type": NOTE, "@id": "n2", cites: "unheld", generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
		const found = foundIn(store);
		expect(await found(`${LinkRelations.CONFORMS_TO.rel} some Step`)).toEqual(["Note:n2"]);
		const held = ["Step:s1", "Step:s2"];
		const members = [await found(STEP), await found(`Step or ${LinkRelations.CONFORMS_TO.rel} value Step:s1`), await found(`inverse ${LinkRelations.CONFORMS_TO.rel} some Note`)];
		expect(members, "each member is a record the store holds").toEqual([held, held, []]);
	});

	it("returns the records a relation reaches through an edge of a relation beneath it, in both directions, though the expression doesn't name their type", {
		timeout: 30_000,
	}, async () => {
		const store = await storeWith();
		await store.merge({ "@type": NOTE, "@id": "n2", by: "s1", generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
		const found = foundIn(store);
		expect(await found(`${LinkRelations.FROM_ACTOR.rel} some Step`)).toEqual(["Note:n2"]);
		expect(await found(`${LinkRelations.WAS_ATTRIBUTED_TO.rel} some Step`), "a term of another vocabulary for whom a record is attributed to").toEqual(["Note:n2"]);
		expect(await found(`inverse ${LinkRelations.FROM_ACTOR.rel} some Note`)).toEqual(["Step:s1"]);
	});

	it("refuses a property the ontology doesn't hold, with the nearest", async () => {
		await expect(members("burnt some Step")).rejects.toThrow(unknownPropertyRefusal([], "burnt", "url"));
	});
});

describe("subsumes", () => {
	const subsumed = async (sub: string, sup: string) => claimsOver(await storeWith()).subsumes(sub, sup);
	it("holds where a member that stands for any member of the first is a member of the second", { timeout: 30_000 }, async () => {
		expect(await subsumed("Step", PROV_ACTIVITY)).toBe(true);
		expect(await subsumed(`Note and ${LinkRelations.PART_OF.rel} some Step`, PROV_ENTITY)).toBe(true);
		expect(await subsumed("Note or Step", "Note or Step")).toBe(true);
	});
	it("doesn't hold where the ontology doesn't entail it", { timeout: 30_000 }, async () => {
		expect(await subsumed("Note", PROV_ACTIVITY)).toBe(false);
		expect(await subsumed("Note or Step", "Note")).toBe(false);
	});
});

describe("expressionCompletions", () => {
	it("offers each class or property name that begins with the expression's last word, in its place", () => {
		expect(expressionCompletions("Not", domains)).toEqual(["Note"]);
		expect(expressionCompletions("Note and St", domains)).toEqual(["Note and Step"]);
		expect(expressionCompletions("Note and ", domains), "a word isn't begun").toEqual([]);
	});
});

/** A world whose prover entails members through the reasoner, over the store a test writes. */
const worldOver = (store: IQuadStore) =>
	({ domains, runtime: { records: UNSERVED_RECORDS, prover: { entailed: (_world: unknown, text: string) => claimsOver(store).entailedMembers(text) } } }) as unknown as TWorld;

describe("a record query's expression", () => {
	it("runs a field's value on the store's index, and the part that needs entailment through the reasoner, stating where each ran", { timeout: 30_000 }, async () => {
		const store = await storeWith();
		for (const [predicate, object] of [
			["id", "n2"],
			["kind", "kept"],
		] as const)
			await store.merge({ "@type": NOTE, "@id": "n2", [predicate]: object, generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
		// The query doesn't state taskStates, so the read of task states its ports reach doesn't run.
		const ports = directStaleRecordsPorts(store, domains);
		const read = (text: string) =>
			new RecordQueries(worldOver(store)).page(
				{ accessLevel: AccessQuery.all, label: NOTE, expression: text, bound: pageBound(PAGE_ROWS) },
				(query) => store.readRecords(query),
				ports,
			);
		expect(await read('kind value "kept"')).toMatchObject({ vertices: [{ id: "n2" }], ran: { index: 'kind value "kept"' } });
		expect(await read("about some Step")).toMatchObject({ vertices: [{ id: "n1" }], ran: { reasoner: "about some Step" } });
		const named = { accessLevel: AccessQuery.all, label: NOTE, expression: "about some Step", bound: pageBound(PAGE_ROWS) };
		const among = (ids: string[]) => new RecordQueries(worldOver(store)).page({ ...named, named: ids }, (query) => store.readRecords(query), ports);
		expect(await among(["n2"]), "a query that names its records reads no other").toMatchObject({ vertices: [], total: 0 });
		expect(await among(["n2", "n1"])).toMatchObject({ vertices: [{ id: "n1" }], total: 1 });
		expect(await read("about only Step")).toMatchObject({ refused: expect.stringMatching(/uses `only`/) });
	});

	it("states a count of none as a floor where the reasoner's reads stopped at their ceiling", async () => {
		const store = await storeWith();
		const entailing = async (truncated: string[]) => {
			const world = { ...worldOver(store), runtime: { ...worldOver(store).runtime, prover: { entailed: async () => ({ members: [], truncated }) } } } as unknown as TWorld;
			const query = { accessLevel: AccessQuery.all, label: NOTE, expression: "about some Step", bound: pageBound(PAGE_ROWS) };
			return await new RecordQueries(world).page(query, (compiled) => store.readRecords(compiled), directStaleRecordsPorts(store, domains));
		};
		expect(await entailing([])).toMatchObject({ vertices: [], total: 0, saturated: false });
		expect(await entailing([NOTE])).toMatchObject({ vertices: [], total: 0, saturated: true });
	});
});

describe("a relation that a type states beside a relation beneath it", () => {
	/** A store of three notes that reach the step s1: one through the relation, one through a relation beneath it, and one through neither. */
	const reachingBy = async (relation: string, beneath: string): Promise<IQuadStore> => {
		const store = await storeWith();
		for (const [id, edge] of [
			["n2", { [relation]: referenceTo(STEP, "s1") }],
			["n3", { [beneath]: referenceTo(STEP, "s1") }],
			["n4", {}],
		] as const)
			await store.merge({ "@type": NOTE, "@id": id, ...edge, generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
		return store;
	};
	const read = async (store: IQuadStore, expression: string) => {
		const page = await new RecordQueries(worldOver(store)).page(
			{ accessLevel: AccessQuery.all, label: NOTE, expression, bound: pageBound(PAGE_ROWS) },
			(query) => store.readRecords(query),
			directStaleRecordsPorts(store, domains),
		);
		return "vertices" in page ? page.vertices.map(({ id }) => id).sort() : page;
	};

	it.each([
		["a reply", LinkRelations.IN_REPLY_TO.rel, LinkRelations.NARRATE.rel],
		["whom a record is attributed to", LinkRelations.WAS_ATTRIBUTED_TO.rel, "by"],
	])("is read through both, for %s", { timeout: 30_000 }, async (_named, relation, beneath) => {
		expect(await read(await reachingBy(relation, beneath), `${relation} value ${STEP}:s1`)).toEqual(["n2", "n3"]);
	});
});

describe("the classes a class expression names", () => {
	it("hold each superclass a registered vocabulary states above a type's class, as the graph's frames entail them", () => {
		registerVocabulary({ entry: vocabularyEntry("prov"), subClassOf: [[`${NAMESPACE.prov}Plan`, `${NAMESPACE.prov}Entity`]], disjointWith: [], inverseFunctional: [], stated: 1 });
		const recipe = declareDomain({
			selectors: ["recipe"],
			schema: z.object({ id: z.string() }),
			description: "Recipe",
			topology: { persistedAs: "Recipe", identity: MADE_HERE, subClassOf: PROV_PLAN, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
		});
		const planned = mapDefinitionsToDomains([recipe], resolveOrigin);
		expect(expressionCompletions("prov:Ent", planned)).toEqual([PROV_ENTITY]);
	});
});
