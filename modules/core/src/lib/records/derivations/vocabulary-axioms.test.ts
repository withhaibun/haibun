/**
 * The registered vocabularies over an ontology's classes: a type's standard superclass leads up its vocabulary's chain, a class
 * a vocabulary defines names the vocabulary's published file, and two of the ontology's classes the vocabulary states disjoint
 * are linked as disjoint.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { Access, CLASS_LABEL, LinkRelations } from "../../domains/resources.js";
import { AS_ACTIVITY, AS_FOLLOW, expandedIri, NAMESPACE, PROV_ACTIVITY, PROV_ENTITY, PROV_PLAN } from "../../domains/vocabularies.js";
import { registerVocabulary, vocabularyEntry } from "../../domains/vocabulary-registry.js";
import { ONTOLOGY_FIELD } from "../domains/ontology.js";
import { ontologyToQuads } from "./ontology.js";
import { withVocabularyAxioms } from "./vocabulary-axioms.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain } from "../../domains/declared-at.js";

const PROV = NAMESPACE.prov;
const typeOf = (persistedAs: string, standard: { type: string } | { subClassOf: string }) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: z.object({ id: z.string() }),
		description: persistedAs,
		topology: { persistedAs, identity: MADE_HERE, ...standard, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
	});
const entry = vocabularyEntry("prov");
/** An activity of ActivityStreams, which states `as:Activity` as its superclass and which a type names as its own class. */
registerVocabulary({
	entry: vocabularyEntry("as"),
	subClassOf: [[expandedIri(AS_FOLLOW) ?? "", expandedIri(AS_ACTIVITY) ?? ""]],
	disjointWith: [],
	inverseFunctional: [],
	stated: 1,
});
registerVocabulary({ entry, subClassOf: [[`${PROV}Plan`, `${PROV}Entity`]], disjointWith: [[`${PROV}Activity`, `${PROV}Entity`]], inverseFunctional: [], stated: 3 });
const ontology = withVocabularyAxioms(
	ontologyToQuads(
		mapDefinitionsToDomains([typeOf("Step", { subClassOf: PROV_ACTIVITY }), typeOf("Recipe", { subClassOf: PROV_PLAN }), typeOf("Follow", { type: AS_FOLLOW })], resolveOrigin),
	),
);
const stated = (subject: string, predicate: string) =>
	ontology.quads.filter((q) => q.namedGraph === CLASS_LABEL && q.subject === subject && q.predicate === predicate).map((q) => q.object);

describe("withVocabularyAxioms", () => {
	it("leads a type's standard superclass up its vocabulary's chain, as classes of the ontology", () => {
		expect(stated(PROV_PLAN, ONTOLOGY_FIELD.subClassOf)).toEqual([PROV_ENTITY]);
		expect(ontology.clusters.find((c) => c.type === CLASS_LABEL)?.sampledSubjects).toContain(PROV_ENTITY);
		expect(stated(PROV_ENTITY, ONTOLOGY_FIELD.category)).toHaveLength(1);
	});

	it("designates each class once, a type by the chain of the standard class it names as its own, which isn't a class of the ontology", () => {
		const designations = ["Step", "Recipe", "Follow", PROV_ENTITY].map((name) => stated(name, ONTOLOGY_FIELD.category));
		expect(designations).toEqual([["activity"], ["artifact"], ["activity"], ["artifact"]]);
		expect(ontology.clusters.find((c) => c.type === CLASS_LABEL)?.sampledSubjects).not.toContain(AS_FOLLOW);
	});

	it("names the vocabulary that defines a class, and links two of the ontology's classes it states disjoint", () => {
		expect(stated(PROV_ACTIVITY, ONTOLOGY_FIELD.definedBy)).toEqual([entry.source]);
		expect(stated("Step", ONTOLOGY_FIELD.definedBy)).toEqual([]);
		expect(stated(PROV_ACTIVITY, ONTOLOGY_FIELD.disjointWith)).toEqual([PROV_ENTITY]);
	});
});
