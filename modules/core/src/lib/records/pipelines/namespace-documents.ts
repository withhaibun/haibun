/**
 * What the haibun namespace states, by the name of each document under it: the ontology of the declared types, each class and property, each
 * type's shape, and each vocabulary whose terms are the fragments of one document, such as `shu#`. An instance serves each document at its
 * address, and a generator writes each one to a file, so what a term's address states is the same in both. The namespace is that of the host
 * that serves it, so a term is an IRI of that host. A vocabulary of fragments keeps its canonical IRI.
 */
import { DataFactory } from "n3";
import type { Quad } from "@rdfjs/types";
import { fieldTermOf, getJsonLdContext } from "../../domains/hypermedia.js";
import { hypermediaDomainMap } from "../../domains/domains.js";
import { ORIGIN_IN } from "../../domains/declared-at.js";
import { HAIBUN_NS, HAIBUN_PREFIX, type TRecordNamespace } from "../../domains/resource-identity.js";
import { topologyEdges, type TRegisteredDomain } from "../../domains/resources.js";
import * as vocabularies from "../../domains/vocabularies.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { runSteppers, type TWorld } from "../../actuality/domains/world.js";
import { declaredTargets } from "../../steps/domains/stepper.js";
import { heldPerEntries, recordEntries } from "../../steps/derivations/held-per-entries.js";
import { ONTOLOGY_NAME, type TNamespaceDocuments, type TNamespaceSource } from "../domains/namespace.js";
import { projectShapeQuads } from "../derivations/shapes.js";
import { projectOntologyQuads } from "./rdf-projection.js";
import { resolveTermDefinitions } from "./term-definitions.js";

const { namedNode, literal, quad } = DataFactory;
const { NAMESPACE, RDFS, SCHEMA } = vocabularies;

type TDomains = Record<string, TRegisteredDomain>;

/** Each text a value holds, at any depth. */
const textsIn = (value: unknown): string[] => (typeof value === "string" ? [value] : typeof value === "object" && value !== null ? Object.values(value).flatMap(textsIn) : []);
const COMPACT = `${HAIBUN_PREFIX}:`;
/** The local name of each term of haibun's namespace that a constant names: the vocabularies' and the link relations'. A record states such a term
 *  whether or not a loaded type declares it. */
const constantTerms = (): string[] => [
	...new Set(textsIn([vocabularies, LinkRelations]).flatMap((text) => (text.startsWith(COMPACT) && text !== COMPACT ? [text.slice(COMPACT.length)] : []))),
];
/** Each IRI a constant names under a vocabulary of fragments of haibun's. */
const constantFragments = (): string[] => [
	...new Set(textsIn(vocabularies).filter((text) => text.startsWith(HAIBUN_NS) && fragmentVocabularyOf(text) !== undefined && !text.endsWith("#"))),
];

/** The name of the vocabulary of fragments that an IRI is a term of, such as `shu` of `<haibun>/ns/shu#pane`, or undefined for another IRI. */
function fragmentVocabularyOf(iri: string): string | undefined {
	const hash = iri.indexOf("#");
	return iri.startsWith(HAIBUN_NS) && hash > HAIBUN_NS.length ? iri.slice(HAIBUN_NS.length, hash) : undefined;
}

/** The quads whose subject is one of `roots`, with those of each blank node they reach, as a shape's property shapes and lists are. */
function statementsOf(quads: readonly Quad[], roots: readonly string[]): Quad[] {
	const bySubject = Map.groupBy(quads, ({ subject }) => subject.value);
	const reached = new Set(roots);
	const stated: Quad[] = [];
	// A set returns what is added to it while it is read, so each blank node is read once, however many statements reach it.
	for (const subject of reached)
		for (const each of bySubject.get(subject) ?? []) {
			stated.push(each);
			if (each.object.termType === "BlankNode") reached.add(each.object.value);
		}
	return stated;
}

/** Returns the IRI of a compact term, by the prefixes the context binds and the vocabularies core names. */
function expanded(term: string, prefixes: Readonly<Record<string, string>>): string {
	const at = term.indexOf(":");
	const bound = { ...NAMESPACE, ...prefixes }[term.slice(0, at)];
	return bound === undefined ? term : `${bound}${term.slice(at + 1)}`;
}

// C-DECISION: the ontology states the label of every class, and the description of a class only where a module declares its type. Its label is in the
// served context already, and a person can write private text in the description of a type they author, which an unproved request would then read.
/** The label of each class, the description of each class a module declares, and the class that each field's term is stated of. */
function describedTypes(domains: TDomains, namespace: string, prefixes: Readonly<Record<string, string>>): Quad[] {
	const ours = (iri: string): boolean => iri.startsWith(namespace) || iri.startsWith(HAIBUN_NS);
	return [...hypermediaDomainMap(domains)].flatMap(([label, { topology, description, origin }]) => {
		const type = namedNode(`${namespace}${label}`);
		const terms = new Set(
			[...Object.keys(topology.properties), ...Object.keys(topologyEdges(topology))].map((field) => expanded(fieldTermOf(topology, field), prefixes)).filter(ours),
		);
		return [
			quad(type, namedNode(RDFS.label), literal(label)),
			...(origin.in === ORIGIN_IN.module ? [quad(type, namedNode(RDFS.comment), literal(description))] : []),
			...[...terms].map((term) => quad(namedNode(term), namedNode(SCHEMA.domainIncludes), type)),
		];
	});
}

/** The description of each page target, by the IRI its concern stands for. */
const describedTargets = (targets: TNamespaceSource["targets"], prefixes: Readonly<Record<string, string>>): Quad[] =>
	targets.map(({ concern, description }) => quad(namedNode(expanded(concern, prefixes)), namedNode(RDFS.comment), literal(description)));

/** Builds the documents of `namespace` from what `source` declares. `ontologyName` names the document that defines each term. */
export async function documentsOf(
	{ domains, targets }: TNamespaceSource,
	namespace: string,
	records: TRecordNamespace,
	ontologyName: string = ONTOLOGY_NAME,
): Promise<TNamespaceDocuments> {
	const context = getJsonLdContext(domains, namespace, records)["@context"];
	const prefixes = Object.fromEntries(Object.entries(context).filter((entry): entry is [string, string] => typeof entry[1] === "string" && !entry[0].startsWith("@")));
	const types = [...hypermediaDomainMap(domains).keys()];
	const declared = [...(await projectOntologyQuads(domains, namespace, records)), ...describedTypes(domains, namespace, prefixes), ...describedTargets(targets, prefixes)];
	const shapes = projectShapeQuads(domains, context, await resolveTermDefinitions(context, types));
	const named = [...declared, ...shapes]
		.flatMap(({ subject, predicate, object }) => [subject, predicate, object])
		.flatMap(({ termType, value }) => (termType === "NamedNode" ? [value] : []));
	const terms = new Set([
		...constantTerms(),
		...named.flatMap((iri) => (iri.startsWith(namespace) && fragmentVocabularyOf(iri) === undefined && iri !== namespace ? [iri.slice(namespace.length)] : [])),
	]);
	const fragments = Map.groupBy(new Set([...constantFragments(), ...named.filter((iri) => fragmentVocabularyOf(iri) !== undefined)]), (iri) => String(fragmentVocabularyOf(iri)));
	const defining = namedNode(`${namespace}${ontologyName}`);
	const defined = [...[...terms].map((name) => `${namespace}${name}`), ...[...fragments.values()].flat()].map((iri) => quad(namedNode(iri), namedNode(RDFS.isDefinedBy), defining));
	const ontology = [...declared, ...defined];
	const statements = [...ontology, ...shapes];
	const naming = Map.groupBy(statements, ({ object }) => object.value);
	return {
		namespace,
		prefixes,
		ontology,
		names: [...terms, ...fragments.keys()].sort(),
		about: (name) => {
			const vocabulary = fragments.get(name);
			if (vocabulary !== undefined) return statementsOf(statements, vocabulary);
			if (!terms.has(name)) return undefined;
			const iri = `${namespace}${name}`;
			return [...statementsOf(statements, [iri]), ...(naming.get(iri) ?? []).filter(({ subject }) => subject.termType === "NamedNode" && subject.value !== iri)];
		},
	};
}

/** The most namespaces whose documents are held for one set of declarations. An instance is reached at its configured origins, and in development at each
 *  loopback name and port, so what is held doesn't grow with the names requests use. */
const HELD_NAMESPACES = 8;
/** Each namespace's documents, by the domains and the page targets they are built from. An instance serves one namespace for each origin it is reached at. */
const documentsPer = heldPerEntries(
	(world: TWorld) => [...recordEntries(world.domains), ...runSteppers(world).flatMap(declaredTargets)],
	() => new Map<string, Promise<TNamespaceDocuments>>(),
);

/** Returns the documents of the namespace `namespace` of an instance, built once for one set of declarations. */
export function namespaceDocuments(world: TWorld, namespace: string): Promise<TNamespaceDocuments> {
	const held = documentsPer(world);
	const documents = held.get(namespace) ?? documentsOf({ domains: world.domains, targets: runSteppers(world).flatMap(declaredTargets) }, namespace, world.runtime.records);
	held.set(namespace, documents);
	// A build that fails isn't held, so the next request builds the documents again.
	documents.catch(() => held.get(namespace) === documents && held.delete(namespace));
	const [oldest] = held.keys();
	if (held.size > HELD_NAMESPACES && oldest !== undefined) held.delete(oldest);
	return documents;
}
