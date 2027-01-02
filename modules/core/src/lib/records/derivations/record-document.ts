/**
 * A record as JSON-LD states it: as a node of a document, which an export writes and an import reads, and as the document its address
 * serves. Both state each edge as a reference to a record IRI, which the served context expands to the address of the record it reaches.
 */
import { classIriOf } from "../../domains/context-terms.js";
import { HYPERMEDIA, VERDICT } from "../../domains/protocol.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { isRecord } from "../../domains/json-text.js";
import { CORRECTED_FIELD, MODEL_DERIVED_FIELD, STALE_FIELD, type TIndividualWithEdges } from "../domains/individual-with-edges.js";
import { NODE_KEY, referencedName } from "../domains/unit.js";
import type { TEdgeDeclaration, TPartDeclaration } from "./edge-declarations.js";
import { readDeclarationsOf } from "./read-records.js";
import { recordIri } from "./record-iri.js";
import { edgeFieldOf, namedByField, partDeclarationIn, type TEdgeFields } from "./unit-parts.js";

/** Returns what a write reads of the declaration of a type, by its label, or undefined for a type the domains don't persist. */
export type TPartOf = (label: string) => TPartDeclaration | undefined;

/** Returns what a write reads of each persisted type of `domains`. */
export const partsOfDomains = (domains: Record<string, TRegisteredDomain>): TPartOf => {
	const declarations = readDeclarationsOf(domains);
	return (label) => partDeclarationIn(declarations, label);
};

/** What a node of a document reads of a type's declaration, which a store's declaration and the one a page reads both state. */
export type TNodeDeclaration = Pick<TPartDeclaration, "id" | "idNamesNode" | "classes" | "json"> & TEdgeFields<Pick<TEdgeDeclaration, "ranges">>;
/** Returns what a node reads of the declaration of a type, by its label, or undefined for a type its reader doesn't declare. */
export type TNodeDeclarationOf = (label: string) => TNodeDeclaration | undefined;

/** A reference to a record by its record IRI, as a node states an edge's target. */
const iriReference = ({ label, id }: { label: string; id: string }): { "@id": string } => ({ "@id": recordIri(label, id) });

/**
 * Returns a record a read states, with its edges and the records it owns, as a JSON-LD node. Each value is stated as the document holds
 * it: a reference by its target's record IRI, a record the read embeds as a node, and a literal as it is. A literal under an edge field
 * of the record's type is the id of the edge's target, as a write reads it (`edgeFieldOf`), and the node states it as a reference too. A
 * JSON-LD processor reads the id alone as a relative IRI and drops its statement. The value of a field that holds a JSON literal is stated
 * whole, whatever it holds (`jsonFieldsOf`). A class a record states is stated by its IRI. The node leaves out the record's links, the calls its
 * type offers a reader, which each read derives from the type and no record states. Where a published context of the type names the record
 * by its id field, the node states its `@id` alone, since a JSON-LD processor refuses a node named twice.
 */
export const documentNode =
	(partOf: TNodeDeclarationOf) =>
	(record: Record<string, unknown>): Record<string, unknown> => {
		const label = record["@type"];
		const declaration = typeof label === "string" ? partOf(label) : undefined;
		const stated = (key: string, value: unknown): unknown => {
			const named = referencedName(value);
			if (named !== undefined) return iriReference(named);
			if (isRecord(value)) return documentNode(partOf)(value);
			if (declaration?.classes?.field === key && typeof value === "string") return classIriOf(declaration.classes, value);
			const fieldEdge = edgeFieldOf(declaration, key);
			return fieldEdge === undefined || value === null ? value : iriReference(namedByField(String(label), key, fieldEdge, value));
		};
		const named = declaration?.idNamesNode === true && record[NODE_KEY.id] !== undefined;
		const fields = Object.entries(record).filter(([key]) => key !== HYPERMEDIA.LINKS && !(named && key === declaration.id));
		return Object.fromEntries(
			fields.map(([key, value]) => [key, declaration?.json?.has(key) === true ? value : Array.isArray(value) ? value.map((one) => stated(key, one)) : stated(key, value)]),
		);
	};

/** Returns the JSON-LD document that states `records`, each a record a read states with its `@id` and its `@type`, as nodes under `@graph`, with its `@context` by the address of the context
 *  document. An export writes this form and an import reads it. */
export const recordsDocument = (partOf: TNodeDeclarationOf, context: string, records: readonly Record<string, unknown>[]): TRecordsDocument => ({
	"@context": context,
	"@graph": records.map(documentNode(partOf)),
});
export type TRecordsDocument = { "@context": string; "@graph": Record<string, unknown>[] };

/**
 * Returns the JSON-LD document of a record a read dereferenced: its node under the context the read names, with the links its reader may
 * follow, and the invalidation and the correction that hold over it. Its `qualifiedInfluence` links the influence of each model that took part in it, and the document states where its reader can't
 * read whether one did. The served context maps no term to those keys, so a JSON-LD processor reads the record's statements alone, and a reader of plain JSON reads what it may do next.
 */
export function recordDocument(
	partOf: TPartOf,
	{ vertex, stale, corrected, modelDerived }: Pick<TIndividualWithEdges, "vertex" | "stale" | "corrected" | "modelDerived">,
): Record<string, unknown> {
	const { [HYPERMEDIA.LINKS]: links } = vertex;
	return {
		...documentNode(partOf)(vertex),
		...(links === undefined ? {} : { [HYPERMEDIA.LINKS]: links }),
		...("invalidation" in stale && stale.invalidation !== null ? { [STALE_FIELD]: stale.invalidation } : {}),
		...("correction" in corrected && corrected.correction !== null ? { [CORRECTED_FIELD]: corrected.correction } : {}),
		...(modelDerived.verdict === VERDICT.unknown ? { [MODEL_DERIVED_FIELD]: modelDerived } : {}),
	};
}
