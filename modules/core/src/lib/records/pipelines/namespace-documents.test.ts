/** The documents of the haibun namespace: what each states is what a processor of the served context reads, each term a document names has one, and
 *  what is held for the names an instance is reached at is bounded. */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import type { Quad } from "@rdfjs/types";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { declareDomain, declareTargets, ORIGIN_IN } from "../../domains/declared-at.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { HAIBUN_NS, PersistedVertexSchema, UNSERVED_RECORDS } from "../../domains/resource-identity.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { CAVEAT_TERMS, SHU_VOCABULARY, expandedIri, NAMESPACE, RDF, RDFS, SCHEMA, SH, SHU_TERMS } from "../../domains/vocabularies.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { rdfText } from "../derivations/rdf-text.js";
import { SHAPE_SUFFIX } from "../derivations/shapes.js";
import { ONTOLOGY_NAME } from "../domains/namespace.js";
import { documentsOf, namespaceDocuments } from "./namespace-documents.js";
import { NAMESPACE_FILE, namespaceFiles } from "./namespace-files.js";
import { publishedDifference, publishedDiffersSaid, unpublishedSaid } from "../../adapters/namespace-publication.js";
import { CAVEAT_CONTEXT } from "../../domains/caveats.js";
import { getDefaultWorld } from "../../test/lib.js";
import { Parser } from "n3";

const HOST_NS = "https://instance.example.org/ns/";
const WRITTEN = "A letter that a module declares";
const AUTHORED = "What a person wrote of a type of their own";
const schema = PersistedVertexSchema.extend({ id: z.string(), subject: z.string(), generatedAtTime: z.string() });
const topologyOf = (persistedAs: string) => ({
	persistedAs,
	identity: MADE_HERE,
	type: "as:Note",
	id: "id",
	accessLevel: Access.confidential,
	properties: { id: LinkRelations.IDENTIFIER.rel, subject: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
	edges: {},
});
const domains = mapDefinitionsToDomains(
	[
		declareDomain({ selectors: ["test-letter"], schema, description: WRITTEN, topology: topologyOf("Letter") }),
		{
			selectors: ["test-diary"],
			schema,
			description: AUTHORED,
			topology: topologyOf("Diary"),
			origin: { in: ORIGIN_IN.feature, path: "features/diary.feature", seqPath: "0.1.1" } as const,
		},
	],
	resolveOrigin,
);
const TARGET = "What the control does";
const { declarations: targets, concerns } = declareTargets(SHU_VOCABULARY, { "test-control": { keyed: false, description: TARGET } });
const source = { domains, targets };
const documents = () => documentsOf(source, HOST_NS, UNSERVED_RECORDS);
const states = (quads: readonly Quad[] | undefined, subject: string, predicate: string, object: string): boolean =>
	(quads ?? []).some((each) => each.subject.value === subject && each.predicate.value === predicate && each.object.value === object);

describe("the documents of the haibun namespace", () => {
	it("state a class with its label, its superclass, its fields and its description, under the namespace of the host", async () => {
		const about = (await documents()).about("Letter");
		const letter = `${HOST_NS}Letter`;
		expect(states(about, letter, RDF.type, RDFS.Class)).toBe(true);
		expect(states(about, letter, RDFS.label, "Letter")).toBe(true);
		expect(states(about, letter, RDFS.subClassOf, `${NAMESPACE.as}Note`)).toBe(true);
		expect(states(about, letter, RDFS.comment, WRITTEN)).toBe(true);
		expect(states(about, `${HOST_NS}Letter.subject`, SCHEMA.domainIncludes, letter)).toBe(true);
		expect(states(about, `${HOST_NS}Letter${SHAPE_SUFFIX}`, SH.targetClass, letter)).toBe(true);
	});

	it("leave out the description of a type that a person authored, which anyone who reads the namespace would read", async () => {
		const { ontology, about } = await documents();
		expect(states(about("Diary"), `${HOST_NS}Diary`, RDFS.label, "Diary")).toBe(true);
		expect(ontology.some(({ object }) => object.value === AUTHORED)).toBe(false);
	});

	it("have one for each term another of them names under the namespace, and none for a name that isn't a term", async () => {
		const { names, about } = await documents();
		const named = names.flatMap((name) => (about(name) ?? []).flatMap(({ subject, predicate, object }) => [subject, predicate, object]));
		const missing = named.filter(
			({ termType, value }) => termType === "NamedNode" && value.startsWith(HOST_NS) && value !== `${HOST_NS}${ONTOLOGY_NAME}` && about(value.slice(HOST_NS.length)) === undefined,
		);
		expect(missing.map(({ value }) => value)).toEqual([]);
		expect(about("Elephant")).toBeUndefined();
	});

	it("state each term a constant names, and a vocabulary of fragments as one document of canonical IRIs", async () => {
		const { about } = await documents();
		const caveat = CAVEAT_TERMS.HostCaveat.replace("hbn:", "");
		expect(about(caveat)?.map(({ predicate }) => predicate.value)).toContain(RDFS.isDefinedBy);
		expect(about("shu")?.map(({ subject }) => subject.value)).toContain(SHU_TERMS.showOnly);
		expect(SHU_TERMS.showOnly.startsWith(HAIBUN_NS)).toBe(true);
	});

	it("are written as Turtle that states the same as the quads do", async () => {
		const { about, prefixes } = await documents();
		const shape = about(`Letter${SHAPE_SUFFIX}`) ?? [];
		const read = new Parser({ format: MEDIA_TYPE.turtle }).parse(rdfText(shape, MEDIA_TYPE.turtle, prefixes));
		expect(read).toHaveLength(shape.length);
		expect(read.filter(({ predicate }) => predicate.value === SH.property).length).toBeGreaterThan(2);
	});

	it("state what a page target is, at the IRI its concern stands for", async () => {
		expect(states((await documents()).about("shu"), String(expandedIri(concerns["test-control"])), RDFS.comment, TARGET)).toBe(true);
	});

	it("are built once for a namespace, and are held for a bounded number of namespaces", async () => {
		const world = getDefaultWorld();
		const first = namespaceDocuments(world, HOST_NS);
		expect(namespaceDocuments(world, HOST_NS)).toBe(first);
		for (let at = 0; at < 8; at++) await namespaceDocuments(world, `http://host-${at}.example.org/ns/`);
		expect(namespaceDocuments(world, HOST_NS), "the oldest gave way").not.toBe(first);
	});
});

describe("the namespace as static files", () => {
	const beside = declareDomain({ selectors: ["test-parcel"], schema, description: "A parcel that another package declares", topology: topologyOf("Parcel") });
	const both = { domains: { ...domains, ...mapDefinitionsToDomains([beside], resolveOrigin) }, targets };

	it("hold the context, the ontology, the caveats' context, an index and a page for each term, whose links each reach a file", async () => {
		const files = await namespaceFiles(source);
		expect(Object.values(NAMESPACE_FILE).filter((name) => !files.has(name))).toEqual([]);
		expect(JSON.parse(String(files.get(NAMESPACE_FILE.caveats)))).toEqual(CAVEAT_CONTEXT);
		const reached = [...files]
			.filter(([name]) => name.endsWith(".html"))
			.flatMap(([, text]) => [...text.matchAll(/href="([^":]+)"/g)].map(([, href]) => decodeURIComponent(String(href?.split("#")[0]))));
		expect(reached.length).toBeGreaterThan(files.size);
		expect([...new Set(reached)].filter((name) => !files.has(name))).toEqual([]);
	});

	it("of a package beside haibun hold its own terms alone, in files haibun doesn't publish", async () => {
		const published = await namespaceFiles(source);
		const own = await namespaceFiles(both, { name: "parcels", haibun: source });
		expect([...own.keys()].filter((name) => published.has(name))).toEqual([]);
		expect([...own.keys()]).toEqual(expect.arrayContaining(["Parcel.html", "context-parcels.jsonld", "ontology-parcels.ttl", "index-parcels.html"]));
		const stated = new Parser({ format: MEDIA_TYPE.turtle }).parse(String(own.get("ontology-parcels.ttl")));
		expect(stated.filter(({ subject }) => subject.value === `${HAIBUN_NS}Letter`)).toEqual([]);
		expect(states(stated, `${HAIBUN_NS}Parcel`, RDF.type, RDFS.Class)).toBe(true);
	});

	it("are compared with the document published at the address", async () => {
		const files = await namespaceFiles(source);
		const publishing =
			(text: string, status = 200) =>
			async () =>
				new Response(text, { status });
		const difference = (fetchImpl: () => Promise<Response>) => publishedDifference(files, NAMESPACE_FILE.context, fetchImpl);
		const address = `${HAIBUN_NS}${NAMESPACE_FILE.context}`;
		expect(await difference(publishing(String(files.get(NAMESPACE_FILE.context))))).toBeUndefined();
		expect(await difference(publishing("{}"))).toBe(publishedDiffersSaid(address));
		expect(await difference(publishing("", 404))).toBe(unpublishedSaid(address, 404));
	});
});
