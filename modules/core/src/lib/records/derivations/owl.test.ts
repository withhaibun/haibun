/**
 * The ontology as OWL 2: the classes that declare a property are its domain as one union, a class's declared `@type` IRI
 * is its superclass where several classes declare it, and a CURIE's prefix comes from the served context.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { getJsonLdContext, iriIn } from "../../domains/hypermedia.js";
import { unboundPrefixRefusal } from "../../domains/context-terms.js";
import { Access, HAIBUN_NS, LinkRelations } from "../../domains/resources.js";
import { ontologyToQuads } from "./ontology.js";
import { ontologyOwl } from "./owl.js";
import { DataFactory, Parser, Store } from "n3";
import type { NamedNode, Quad_Object, Term } from "@rdfjs/types";
import { CRED_VERIFIABLE_CREDENTIAL, OWL, PROV_AGENT, PROV_ENTITY, RDF, RDFS } from "../../domains/vocabularies.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain, ORIGIN_IN } from "../../domains/declared-at.js";

const { namedNode, quad, literal } = DataFactory;
/** The step of a feature that declares the Memo type. */
const MEMO_ORIGIN = { in: ORIGIN_IN.feature, path: "features/memo.feature", seqPath: "0.1.2" } as const;

const typeOf = (persistedAs: string, extra: { subClassOf?: string }) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: z.object({ id: z.string(), content: z.string(), generatedAtTime: z.string() }),
		description: persistedAs,
		topology: {
			persistedAs,
			identity: MADE_HERE,
			type: PROV_ENTITY,
			id: "id",
			accessLevel: Access.confidential,
			properties: { id: LinkRelations.IDENTIFIER.rel, content: LinkRelations.CONTENT.rel },
			...extra,
		},
	});
const domains = mapDefinitionsToDomains([typeOf("Note", {}), typeOf("Memo", { subClassOf: PROV_AGENT })], resolveOrigin);
const context = getJsonLdContext(domains, HAIBUN_NS)["@context"];
const owl = new Store(new Parser().parse(ontologyOwl(ontologyToQuads(domains), context)));
const ref = (term: string) => namedNode(iriIn(context, term));
const [note, memo, entity, agent, content] = [ref("Note"), ref("Memo"), ref(PROV_ENTITY), ref(PROV_AGENT), ref(LinkRelations.CONTENT.uri)];
const holds = (subject: Term, predicate: string, object: Term): boolean => owl.has(quad(subject as NamedNode, namedNode(predicate), object as Quad_Object));

describe("ontologyOwl", () => {
	it("states the classes that declare a property as the union that is its domain", () => {
		const [union] = owl.getObjects(content, namedNode(RDFS.domain), null);
		if (union === undefined) throw new Error("the export doesn't state the property's domain");
		expect(holds(union, RDF.type, namedNode(OWL.Class))).toBe(true);
		const [members] = owl.getObjects(union, namedNode(OWL.unionOf), null);
		const lists = owl.extractLists();
		expect(members === undefined ? undefined : lists[members.value]?.map((term) => term.value)).toEqual([note.value, memo.value]);
	});

	it("states each class of a union once, though several fields and types name it", () => {
		const replies = (persistedAs: string) => ({
			...typeOf(persistedAs, {}),
			topology: { ...typeOf(persistedAs, {}).topology, edges: { inReplyTo: { range: "Note" }, follows: { rel: LinkRelations.IN_REPLY_TO.rel, range: "Note" } } },
		});
		const declared = mapDefinitionsToDomains([replies("Note"), replies("Memo")], resolveOrigin);
		const replyContext = getJsonLdContext(declared, HAIBUN_NS)["@context"];
		const exported = new Store(new Parser().parse(ontologyOwl(ontologyToQuads(declared), replyContext)));
		const inReplyTo = namedNode(iriIn(replyContext, LinkRelations.IN_REPLY_TO.uri));
		const lists = exported.extractLists();
		const [domain] = exported.getObjects(inReplyTo, namedNode(RDFS.domain), null);
		const [domainMembers] = domain === undefined ? [] : exported.getObjects(domain, namedNode(OWL.unionOf), null);
		expect(domainMembers === undefined ? undefined : lists[domainMembers.value]?.map((term) => term.value)).toEqual([note.value, memo.value]);
		expect(
			exported.getObjects(inReplyTo, namedNode(RDFS.range), null).map((term) => term.value),
			"a range of one class is the class",
		).toEqual([note.value]);
	});

	it("states a class's declared @type IRI as its superclass, apart from its other superclasses", () => {
		expect(holds(note, RDFS.subClassOf, entity)).toBe(true);
		expect(holds(memo, RDFS.subClassOf, entity)).toBe(true);
		expect(holds(memo, RDFS.subClassOf, agent)).toBe(true);
		expect(owl.getObjects(entity, namedNode(RDFS.subClassOf), null)).toEqual([]);
	});

	it("refuses a CURIE whose prefix the context doesn't bind", () => {
		expect(() => iriIn(context, CRED_VERIFIABLE_CREDENTIAL)).toThrow(unboundPrefixRefusal("cred", CRED_VERIFIABLE_CREDENTIAL));
	});

	it("writes a class the ontology record states a description for as its rdfs:comment, and leaves an undescribed class uncommented", () => {
		expect(holds(note, RDFS.comment, literal("Note"))).toBe(true);
		expect(holds(memo, RDFS.comment, literal("Memo"))).toBe(true);
		expect(owl.getObjects(entity, namedNode(RDFS.comment), null)).toEqual([]);
	});

	it("writes a disjointness a type's declaration states as owl:disjointWith, annotated with the declaring type's origin", () => {
		const memo = { ...typeOf("Memo", {}), origin: MEMO_ORIGIN };
		const declared = mapDefinitionsToDomains([typeOf("Note", {}), { ...memo, topology: { ...memo.topology, disjointWith: ["Note"] } }], resolveOrigin);
		const declaredContext = getJsonLdContext(declared, HAIBUN_NS)["@context"];
		const exported = new Store(new Parser().parse(ontologyOwl(ontologyToQuads(declared), declaredContext)));
		const [memoClass, noteClass] = [namedNode(iriIn(declaredContext, "Memo")), namedNode(iriIn(declaredContext, "Note"))];
		expect(exported.has(quad(memoClass, namedNode(OWL.disjointWith), noteClass))).toBe(true);
		const [annotation] = exported.getSubjects(namedNode(OWL.annotatedSource), memoClass, null);
		if (annotation === undefined) throw new Error("the export doesn't annotate the declared disjointness");
		expect(exported.getObjects(annotation, namedNode(RDFS.comment), null).map((term) => term.value)).toEqual([`declared in ${MEMO_ORIGIN.path} at step ${MEMO_ORIGIN.seqPath}`]);
	});
});
