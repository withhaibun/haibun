/**
 * The RDF of the served JSON-LD: a document's quads as the jsonld processor expands them through the registered documents, and the
 * ontology the served context's `@graph` states, as RDF/JS quads. A projection of records reads the same documents, so the quads of a
 * record's JSON-LD and of its projection are those one processor and one context state.
 */
import { DataFactory } from "n3";
import type { BlankNode, NamedNode, Quad, Quad_Object, Quad_Subject } from "@rdfjs/types";
import { documentLoader, jsonld as jsonldRaw } from "../../domains/jsonld-loader.js";
import { getJsonLdContext } from "../../domains/hypermedia.js";
import type { TRecordNamespace, TRegisteredDomain } from "../../domains/resources.js";

const { namedNode, blankNode, literal, quad } = DataFactory;

/** A term as the jsonld processor's `toRDF` states it. */
type TProcessedTerm = { termType: string; value: string; datatype?: { value: string }; language?: string };
type TProcessedQuad = { subject: TProcessedTerm; predicate: TProcessedTerm; object: TProcessedTerm; graph: TProcessedTerm };
const jsonld: { toRDF: (document: unknown, options: { documentLoader: typeof documentLoader }) => Promise<TProcessedQuad[]> } = jsonldRaw;

const TERM_TYPE = { namedNode: "NamedNode", blankNode: "BlankNode", literal: "Literal" } as const;

function nodeOf({ termType, value }: TProcessedTerm): NamedNode | BlankNode {
	if (termType === TERM_TYPE.namedNode) return namedNode(value);
	if (termType === TERM_TYPE.blankNode) return blankNode(value.replace(/^_:/, ""));
	throw new Error(`the jsonld processor produced a ${termType} where a named node or a blank node is required. Check the document's @id values.`);
}

function objectOf(term: TProcessedTerm): Quad_Object {
	if (term.termType !== TERM_TYPE.literal) return nodeOf(term);
	if (term.language) return literal(term.value, term.language);
	if (term.datatype === undefined) throw new Error(`the jsonld processor produced the literal ${term.value} without a datatype. Check the document's values.`);
	return literal(term.value, namedNode(term.datatype.value));
}

/** Returns the quads of a JSON-LD document as RDF/JS quads in the default graph, as the jsonld processor expands them through the
 *  registered documents, which it doesn't fetch. */
export async function quadsOfJsonLd(document: unknown): Promise<Quad[]> {
	const processed = await jsonld.toRDF(document, { documentLoader });
	return processed.map(({ subject, predicate, object }) => quad(nodeOf(subject) as Quad_Subject, nodeOf(predicate) as NamedNode, objectOf(object)));
}

/** Returns the ontology the served context states: each persisted type as an `rdfs:Class` with its superclasses, and each term as an
 *  `rdf:Property` with its superproperties and the relation hint, from the `@graph` the served context document holds. */
export const projectOntologyQuads = (domains: Record<string, TRegisteredDomain>, haibunNs: string, records: TRecordNamespace): Promise<Quad[]> =>
	quadsOfJsonLd(getJsonLdContext(domains, haibunNs, records));
