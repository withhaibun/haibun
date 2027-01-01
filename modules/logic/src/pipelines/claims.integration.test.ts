/**
 * A claim K contradicts is refuted: a membership or a subsumption that implies two classes a standard vocabulary states disjoint,
 * through the superclasses the types declare, names the axioms the reasoner's proof of the contradiction read. A claim that
 * doesn't contradict a disjointness stays unknown, since a standard that doesn't state a disjointness leaves its classes open. A
 * datatype restriction is evaluated by the same rules: a member proves it by a value of its property, and a supposed member states
 * the value without its facets.
 */
import { ITSELF } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { VERDICT, type TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { Access, GeneratedAtTimeSchema, UNSERVED_RECORDS, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { ClaimProductsSchema } from "@haibun/core/lib/records/domains/claim.js";
import { ClaimWitnessSchema, DisjointnessWitnessSchema, STATED_BY } from "@haibun/core/lib/records/domains/axioms.js";
import { reasoner } from "../root.js";
import { instanceChecked, subsumptionChecked } from "./claims.js";
import { NOTE, PERSON, SHARED_MAILBOX, STEP, TICKET, TICKET_ORIGIN, scopeWith, ticketType } from "../test/claim-scope.js";
import { PROV_ACTIVITY, PROV_ENTITY } from "@haibun/core/lib/domains/vocabularies.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

const outcomeOf = (result: TActionResult) => ClaimProductsSchema.parse(result.products).claim;

/** The property two types' keys name, under one IRI, and the value a record of each holds. */
const DID_IRI = "https://example.org/ns#did";
const SHARED_DID = "did:key:z6MkShared";
const [MEMBER, HOLDER] = ["Member", "Holder"];
/** A type whose records its DID identifies, under the one IRI each such type declares for it. */
const keyedType = (persistedAs: string) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: z.object({ id: z.string(), holderDid: z.string(), generatedAtTime: GeneratedAtTimeSchema }),
		description: persistedAs,
		topology: {
			persistedAs,
			id: "id",
			accessLevel: Access.confidential,
			identity: [{ named: "holderDid", by: ITSELF }],
			properties: { id: LinkRelations.IDENTIFIER.rel, holderDid: { rel: LinkRelations.IDENTIFIER.rel, iri: DID_IRI } },
		},
	});
/** Returns the claim scope of a Member and a Holder, each recorded with the one DID. */
async function keyedScope() {
	const definitions = [keyedType(MEMBER), keyedType(HOLDER)];
	const store = storeOfDomains(definitions);
	for (const label of [MEMBER, HOLDER]) await store.merge({ "@type": label, holderDid: SHARED_DID, generatedAtTime: "2026-07-01T00:00:00.000Z", accessLevel: Access.confidential });
	return { reasoner: reasoner(), store, domains: mapDefinitionsToDomains(definitions, resolveOrigin), records: UNSERVED_RECORDS };
}
/** The axioms that refute a Note's membership of Step: PROV-O's disjointness, and the superclass each type declares. */
const DISJOINT = "DisjointClasses(prov:Activity prov:Entity) (PROV-O W3C Recommendation 2013-04-30), SubClassOf(Note prov:Entity), SubClassOf(Step prov:Activity)";

describe("claims K entails", () => {
	it("proves an individual a member of a nominal of another that shares its mailbox, naming the mailbox the proof read", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: PERSON, id: "p2" }, "{Person:p1}");
		const { verdict, proof, functional } = outcomeOf(result);
		expect(verdict).toBe(VERDICT.proved);
		expect(functional).toBe("ClassAssertion(ObjectOneOf(Person:p1) Person:p2)");
		expect(proof).toContain(`InverseFunctionalObjectProperty(foaf:mbox)`);
		expect(proof).toContain(`DataPropertyAssertion(foaf:mbox Person:p1 "${SHARED_MAILBOX}")`);
		expect(proof).toContain(`DataPropertyAssertion(foaf:mbox Person:p2 "${SHARED_MAILBOX}")`);
	});

	it("proves a membership through a record's edge, which a read of its type's records states beside its fields", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: NOTE, id: "n1" }, `${LinkRelations.WAS_GENERATED_BY.rel} some ${STEP}`);
		const { verdict, proof } = outcomeOf(result);
		expect(verdict).toBe(VERDICT.proved);
		expect(proof).toContain("ObjectPropertyAssertion(prov:wasGeneratedBy Note:n1 Step:s1)");
	});

	it("proves two records of different types one individual where each type's key names one property and they share its value", { timeout: 60_000 }, async () => {
		const scope = await keyedScope();
		const { verdict, proof } = outcomeOf(await instanceChecked(scope, { persistedAs: MEMBER, id: SHARED_DID }, `{${HOLDER}:${SHARED_DID}}`));
		expect(verdict).toBe(VERDICT.proved);
		expect(proof, "the key is the property's inverse functionality").toContain(`InverseFunctionalObjectProperty(<${DID_IRI}>)`);
	});

	it("leaves unknown a nominal's membership where the two individuals don't share a value of an inverse functional property", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: NOTE, id: "n1" }, "{Person:p1}");
		expect(outcomeOf(result).verdict).toBe(VERDICT.unknown);
	});
});

describe("claims K contradicts", () => {
	it("refutes an instance check that contradicts a disjointness, naming the standard's axiom, the superclasses and the record's type", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: NOTE, id: "n1" }, STEP);
		expect(result.ok).toBe(false);
		const { verdict, proof } = outcomeOf(result);
		expect(verdict).toBe(VERDICT.refuted);
		expect(proof).toContain(`from ClassAssertion(Note Note:n1), ${DISJOINT}`);
		expect(result.ok ? undefined : result.refused, "its refusal states the witness as its cause").toMatchObject({
			cause: "witness",
			verdict: VERDICT.refuted,
			witness: { individual: { persistedAs: NOTE, id: "n1" } },
		});
		expect(DisjointnessWitnessSchema.parse(z.object({ witness: z.unknown() }).parse(result.products).witness), "the clash the DL view lights").toEqual({
			individual: { persistedAs: NOTE, id: "n1" },
			disjoint: [PROV_ACTIVITY, PROV_ENTITY],
			statedBy: { by: STATED_BY.vocabulary, title: "PROV-O", version: "W3C Recommendation 2013-04-30" },
		});
	});

	it("refutes a subsumption whose classes are disjoint where a member exists, with the member as its witness", { timeout: 60_000 }, async () => {
		const result = await subsumptionChecked(await scopeWith(reasoner()), NOTE, STEP);
		const { verdict, proof } = outcomeOf(result);
		expect(verdict).toBe(VERDICT.refuted);
		expect(proof).toBe(
			`the reasoner entails its contradiction under the rules of OWL 2 RL, since a member is entailed a member of two disjoint classes (the rule cax-dw), from ${DISJOINT}, and the witness that exceeds it is Note:n1`,
		);
		expect(ClaimWitnessSchema.parse(z.object({ witness: z.unknown() }).parse(result.products).witness).members).toEqual([{ persistedAs: NOTE, id: "n1" }]);
	});

	it("refutes a membership of a type a declaration states disjoint, naming the declaration as what states it", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner(), ticketType), { persistedAs: STEP, id: "s1" }, TICKET);
		expect(outcomeOf(result).verdict).toBe(VERDICT.refuted);
		expect(DisjointnessWitnessSchema.parse(z.object({ witness: z.unknown() }).parse(result.products).witness).statedBy).toEqual({
			by: STATED_BY.declaration,
			origin: TICKET_ORIGIN,
		});
	});

	it("leaves unknown a claim whose classes a standard doesn't state disjoint, as PROV-O doesn't state an entity and an agent", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: NOTE, id: "n1" }, PERSON);
		expect(outcomeOf(result).verdict).toBe(VERDICT.unknown);
	});

	it("holds the witness of a subsumption it leaves unknown: the subsumption, and the members the second expression doesn't hold", { timeout: 60_000 }, async () => {
		const result = await subsumptionChecked(await scopeWith(reasoner()), NOTE, PERSON);
		expect(outcomeOf(result).verdict).toBe(VERDICT.unknown);
		const witness = ClaimWitnessSchema.parse(z.object({ witness: z.unknown() }).parse(result.products).witness);
		expect([witness.subsumption, witness.members]).toEqual([`${NOTE} ⊑ ${PERSON}`, [{ persistedAs: NOTE, id: "n1" }]]);
	});
});

describe("claims over a datatype restriction", () => {
	it("proves a member that holds a value of the restricted property", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: PERSON, id: "p1" }, `${PERSON} and email some xsd:string`);
		expect(outcomeOf(result).verdict).toBe(VERDICT.proved);
	});

	it("refutes a membership whose other part contradicts a disjointness, as for an expression without a datatype restriction", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: NOTE, id: "n1" }, `${STEP} and email some xsd:string`);
		const { verdict, proof } = outcomeOf(result);
		expect(verdict).toBe(VERDICT.refuted);
		expect(proof).toContain(DISJOINT);
	});

	it("leaves unknown a membership the records don't entail and K doesn't contradict", { timeout: 60_000 }, async () => {
		const result = await instanceChecked(await scopeWith(reasoner()), { persistedAs: NOTE, id: "n1" }, `${NOTE} and email some xsd:string`);
		expect(outcomeOf(result).verdict).toBe(VERDICT.unknown);
	});

	it("proves a restriction with a facet subsumed by the restriction without it, and doesn't prove the converse", { timeout: 60_000 }, async () => {
		const scope = await scopeWith(reasoner());
		const [narrower, wider] = [`${PERSON} and email some xsd:string[pattern "example"]`, `${PERSON} and email some xsd:string`];
		expect(outcomeOf(await subsumptionChecked(scope, narrower, wider)).verdict).toBe(VERDICT.proved);
		expect(outcomeOf(await subsumptionChecked(scope, wider, narrower)).verdict).toBe(VERDICT.unknown);
	});
});
