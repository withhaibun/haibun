import { MADE_HERE } from "./record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { resolveOrigin } from "../adapters/source-files.js";
import { classFieldOf, classIriOf, classTextOf, classVocabularyRefusal, iriIn, JSON_LD_KEYWORD, keywordTermRefusal, namespacesOfType } from "./context-terms.js";
import { declareDomain } from "./declared-at.js";
import { mapDefinitionsToDomains } from "./domains.js";
import { buildConcernCatalog } from "./hypermedia.js";
import { iriEndOf } from "./iri.js";
import { LinkRelations } from "./link-relations.js";
import { Access, HAIBUN_NS, type THypermediaTopology } from "./resources.js";
import { NAMESPACE, RDF_TYPE_TERM } from "./vocabularies.js";

describe("the served @context binds the prefix of every term core names", () => {
	it("expands each link relation's IRI through the namespaces every type's context binds", () => {
		const served = namespacesOfType({});
		const unbound = Object.values(LinkRelations).flatMap(({ uri }) => {
			try {
				iriIn(served, uri);
				return [];
			} catch {
				return [uri];
			}
		});
		expect(unbound, "a relation's prefix the served context doesn't bind").toEqual([]);
	});
});

const [PERMIT, KEY, CLASSES] = ["Permit", "permit", "https://classes.example/ns#"];
/** The topology of a type whose field `type` is declared by `declared`. */
const topologyOf = (declared: { iri: string; vocab?: string }) =>
	({
		persistedAs: PERMIT,
		identity: MADE_HERE,
		type: "prov:Entity",
		accessLevel: Access.confidential,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, type: { rel: LinkRelations.CONTEXT.rel, ...declared } },
	}) satisfies THypermediaTopology;
/** Registers the type whose field `type` is declared by `declared`, and returns its concern catalog. */
const cataloged = (declared: { iri: string; vocab?: string }) => {
	const schema = z.object({ id: z.string(), generatedAtTime: z.coerce.date(), type: z.array(z.string()) });
	return buildConcernCatalog(mapDefinitionsToDomains([declareDomain({ selectors: [KEY], schema, description: "A permit", topology: topologyOf(declared) })], resolveOrigin), []);
};

describe("the field that states the classes of a record", () => {
	it("is refused where it declares a keyword of JSON-LD as its term, which no vocabulary defines", () => {
		expect(() => cataloged({ iri: `${JSON_LD_KEYWORD}type`, vocab: CLASSES })).toThrow(keywordTermRefusal(`${JSON_LD_KEYWORD}type`));
		expect(() => iriIn({}, `${JSON_LD_KEYWORD}type`)).toThrow(keywordTermRefusal(`${JSON_LD_KEYWORD}type`));
	});

	it("is refused where it doesn't declare the vocabulary that a class's name is a term of", () => {
		expect(() => cataloged({ iri: RDF_TYPE_TERM })).toThrow(classVocabularyRefusal(PERMIT, KEY, "type"));
	});

	it("reads each text as a class of its own, and each class as its text", () => {
		const classes = classFieldOf(topologyOf({ iri: RDF_TYPE_TERM, vocab: CLASSES }));
		if (classes === undefined) throw new Error("the topology declares no field of classes");
		const iris = {
			[PERMIT]: `${NAMESPACE.prov}Entity`,
			Building: `${CLASSES}Building`,
			"org.example.permit/1": `${CLASSES}org.example.permit/1`,
			"prov:Agent": `${CLASSES}prov:Agent`,
			"https://types.example/Permit": "https://types.example/Permit",
			"urn:example:permit:1": "urn:example:permit:1",
			[`${HAIBUN_NS}Task`]: `${CLASSES}${iriEndOf(`${HAIBUN_NS}Task`)}`,
			"a <permit>": `${CLASSES}a%20%3Cpermit%3E`,
			"a%20%3Cpermit%3E": `${CLASSES}a%2520%253Cpermit%253E`,
			été: `${CLASSES}été`,
		};
		const texts = Object.keys(iris);
		expect(Object.fromEntries(texts.map((text) => [text, classIriOf(classes, text)]))).toEqual(iris);
		expect(texts.map((text) => classTextOf(classes, classIriOf(classes, text)))).toEqual(texts);
	});
});
