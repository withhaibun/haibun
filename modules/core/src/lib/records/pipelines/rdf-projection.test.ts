import { MAKER } from "../../domains/domain-topology.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { Store } from "n3";
import type { Quad } from "@rdfjs/types";
import { clearKeyDocuments } from "../../domains/jsonld-loader.js";
import { Access, HAIBUN_NS, LinkRelations, type TRecordNamespace } from "../../domains/resources.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { getJsonLdContext, iriIn } from "../../domains/hypermedia.js";
import { ontologyToQuads } from "../derivations/ontology.js";
import { ONTOLOGY_FIELD } from "../domains/ontology.js";
import { NAMESPACE, OWL, RDF, RDF_TYPE_TERM, RDFS, SH, XSD } from "../../domains/vocabularies.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { declareDomain } from "../../domains/declared-at.js";
import { projectShapeQuads } from "../derivations/shapes.js";
import { projectOntologyQuads, quadsOfJsonLd } from "./rdf-projection.js";
import { resolveTermDefinitions } from "./term-definitions.js";

const RECORDS: TRecordNamespace = { prefix: "record", namespace: "https://records.example/records/" };
const [TICKET, PERSON] = ["Ticket", "Person"];
const SHAPE = `${HAIBUN_NS}${TICKET}Shape`;

const domains = mapDefinitionsToDomains(
	[
		declareDomain({
			selectors: ["person"],
			schema: z.object({ id: z.string(), generatedAtTime: z.coerce.date(), name: z.string() }),
			description: "A person",
			topology: {
				persistedAs: PERSON,
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				type: "prov:Agent",
				properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, name: LinkRelations.NAME.rel },
			},
		}),
		declareDomain({
			selectors: ["ticket"],
			schema: z.object({
				id: z.string(),
				generatedAtTime: z.coerce.date(),
				name: z
					.string()
					.min(2)
					.max(40)
					.regex(/^[A-Z]/),
				priority: z.enum(["low", "high"]),
				count: z.number().int(),
				ratio: z.number().optional(),
				tags: z.array(z.string()),
				steps: z.array(z.string()).min(1),
				attributedTo: z.string(),
				kinds: z.array(z.string()).optional(),
			}),
			description: "A ticket",
			topology: {
				persistedAs: TICKET,
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				type: "prov:Entity",
				properties: {
					id: LinkRelations.IDENTIFIER.rel,
					generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
					name: LinkRelations.NAME.rel,
					priority: LinkRelations.TAG.rel,
					count: LinkRelations.TAG.rel,
					ratio: LinkRelations.TAG.rel,
					tags: LinkRelations.TAG.rel,
					steps: LinkRelations.TAG.rel,
					kinds: { rel: LinkRelations.CONTEXT.rel, iri: RDF_TYPE_TERM, vocab: "https://classes.example/ns#" },
				},
				edges: { attributedTo: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: PERSON, maker: MAKER.source } },
			},
		}),
	],
	resolveOrigin,
);

const objectsOf = (quads: readonly Quad[], subject: string, predicate: string): Quad["object"][] =>
	quads.filter((one) => one.subject.value === subject && one.predicate.value === predicate).map(({ object }) => object);

describe("a type's generated shape", () => {
	let quads: Quad[];
	/** The property shape whose path is `path`. */
	const shapeOf = (path: string): string => {
		const found = objectsOf(quads, SHAPE, SH.property).find((shape) => objectsOf(quads, shape.value, SH.path).some((one) => one.value === path));
		if (found === undefined) throw new Error(`the shape doesn't state a property shape for ${path}`);
		return found.value;
	};
	let definitions: Awaited<ReturnType<typeof resolveTermDefinitions>>;
	const pathOf = (field: string): string => {
		const iri = definitions.get(TICKET)?.get(field)?.iri;
		if (iri === undefined) throw new Error(`the processed context doesn't define ${field}`);
		return iri;
	};
	const statedOf = (field: string, constraint: string): string[] => objectsOf(quads, shapeOf(pathOf(field)), constraint).map(({ value }) => value);

	beforeEach(async () => {
		clearKeyDocuments();
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		definitions = await resolveTermDefinitions(context, [TICKET, PERSON]);
		quads = projectShapeQuads(domains, context, definitions);
	});

	it("targets the type's class, and closes the shape over the fields and edges the type declares", () => {
		expect(objectsOf(quads, SHAPE, RDF.type).map(({ value }) => value)).toEqual([SH.NodeShape]);
		expect(objectsOf(quads, SHAPE, SH.targetClass).map(({ value }) => value)).toEqual([`${HAIBUN_NS}${TICKET}`]);
		expect(objectsOf(quads, SHAPE, SH.closed).map(({ value }) => value)).toEqual(["true"]);
	});

	it("lets each record state its class and that it is the resource its own id addresses, which no type declares", () => {
		const [ignored] = objectsOf(quads, SHAPE, SH.ignoredProperties);
		if (ignored === undefined) throw new Error("the shape doesn't state the properties it ignores");
		const stated = (new Store(quads).extractLists()[ignored.value] ?? []).map(({ value }) => value);
		expect(stated).toEqual(expect.arrayContaining([RDF.type, OWL.sameAs]));
	});

	it("states a field's datatype from the processed context or its JSON Schema, and no datatype for a number that isn't an integer", () => {
		expect(statedOf("count", SH.datatype)).toEqual([XSD.integer]);
		expect(statedOf("name", SH.datatype)).toEqual([XSD.string]);
		expect(statedOf("generatedAtTime", SH.datatype)).toEqual([XSD.dateTime]);
		expect(statedOf("ratio", SH.datatype)).toEqual([]);
		expect(statedOf("ratio", SH.nodeKind)).toEqual([SH.Literal]);
	});

	it("states a text field's pattern and lengths, requires a field the schema requires, and doesn't require a field a store states", () => {
		expect([statedOf("name", SH.pattern), statedOf("name", SH.minLength), statedOf("name", SH.maxLength)]).toEqual([["^[A-Z]"], ["2"], ["40"]]);
		expect([statedOf("name", SH.minCount), statedOf("ratio", SH.minCount), statedOf("generatedAtTime", SH.minCount)]).toEqual([["1"], [], []]);
	});

	it("requires a value of a list only where the schema states a least length, since an empty list states none", () => {
		expect([statedOf("tags", SH.minCount), statedOf("steps", SH.minCount)]).toEqual([[], ["1"]]);
	});

	it("limits a scalar to one value, leaves a list unlimited, and states an edge as an IRI", () => {
		expect([statedOf("count", SH.maxCount), statedOf("tags", SH.maxCount)]).toEqual([["1"], []]);
		expect(objectsOf(quads, shapeOf(pathOf("attributedTo")), SH.nodeKind).map(({ value }) => value)).toEqual([SH.IRI]);
	});

	it("lists the values a text field enumerates", () => {
		const head = objectsOf(quads, shapeOf(pathOf("priority")), SH.in)[0];
		expect(head?.termType).toBe("BlankNode");
		expect(quads.filter((one) => one.predicate.value === RDF.first && one.object.termType === "Literal").map(({ object }) => object.value)).toEqual(
			expect.arrayContaining(["low", "high"]),
		);
	});
});

describe("the ontology as RDF", () => {
	it("states each persisted type as a class with its declared superclass, from the served context's graph", async () => {
		const quads = await projectOntologyQuads(domains, HAIBUN_NS, RECORDS);
		expect(objectsOf(quads, `${HAIBUN_NS}${TICKET}`, RDF.type).map(({ value }) => value)).toEqual([RDFS.Class]);
		expect(objectsOf(quads, `${HAIBUN_NS}${TICKET}`, RDFS.subClassOf).map(({ value }) => value)).toEqual([`${NAMESPACE.prov}Entity`]);
		expect(objectsOf(quads, `${HAIBUN_NS}${PERSON}`, RDFS.subClassOf).map(({ value }) => value)).toEqual([`${NAMESPACE.prov}Agent`]);
	});

	it("reads a document's literals with their datatypes and language", async () => {
		const quads = await quadsOfJsonLd({ "@id": "urn:t:a", "https://e/p": [1, { "@value": "x", "@language": "en" }, { "@value": "2026-01-01T00:00:00Z", "@type": XSD.dateTime }] });
		expect(
			quads.map(({ object }) => [object.value, object.termType === "Literal" ? object.datatype.value : undefined, object.termType === "Literal" ? object.language : undefined]),
		).toEqual([
			["1", XSD.integer, ""],
			["x", `${NAMESPACE.rdf}langString`, "en"],
			["2026-01-01T00:00:00Z", XSD.dateTime, ""],
		]);
	});
});

describe("the two ontology sources", () => {
	/** The pairs of a predicate the graph view's ontology states, each as the two IRIs the served context expands them to. */
	const viewPairs = (predicates: readonly string[], context: Record<string, unknown>, iriOfProperty: ReadonlyMap<string, string>): string[] =>
		ontologyToQuads(domains)
			.quads.filter((one) => predicates.includes(one.predicate))
			.map(({ subject, object }) => `${iriOfProperty.get(subject) ?? iriIn(context, `hbn:${subject}`)} ${iriOfProperty.get(String(object)) ?? iriIn(context, String(object))}`);

	it("state no property for the field that states a record's classes, which is RDF's own `rdf:type`", async () => {
		const quads = await projectOntologyQuads(domains, HAIBUN_NS, RECORDS);
		expect(quads.filter(({ subject, predicate }) => subject.value === RDF.type || predicate.value.startsWith("@") || subject.value.startsWith("@"))).toEqual([]);
		expect(ontologyToQuads(domains).quads.filter(({ object }) => object === RDF_TYPE_TERM)).toEqual([]);
	});

	it("state the same superclasses and superproperties, so the served axioms and the graph view's ontology don't differ", async () => {
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		const quads = await projectOntologyQuads(domains, HAIBUN_NS, RECORDS);
		const iriOfProperty = new Map(
			ontologyToQuads(domains)
				.quads.filter((one) => one.predicate === ONTOLOGY_FIELD.uri)
				.map(({ subject, object }) => [subject, iriIn(context, String(object))]),
		);
		const served = (predicate: string) => quads.filter((one) => one.predicate.value === predicate).map(({ subject, object }) => `${subject.value} ${object.value}`);
		const classPairs = viewPairs([ONTOLOGY_FIELD.subClassOf, ONTOLOGY_FIELD.classIri], context, new Map());
		expect(served(RDFS.subClassOf).sort()).toEqual(classPairs.sort());
		expect(classPairs).toHaveLength(2);
		const propertyPairs = viewPairs([ONTOLOGY_FIELD.subPropertyOf], context, iriOfProperty);
		expect(served(RDFS.subPropertyOf).filter((pair) => !propertyPairs.includes(pair))).toEqual([]);
	});
});
