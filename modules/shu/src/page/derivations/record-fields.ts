/**
 * A record's fields as a view shows them: the fields its field table shows, its governance fields and its body literals, each read through
 * the relations its type declares, and an object's handle. Its id, its title and its time are the record's own (`RecordEntity`).
 */
import { recordOfIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { isProjectionKey } from "@haibun/core/lib/quad-types.js";
import { getRelPresentation, REL_PRESENTATION } from "@haibun/core/lib/domains/resources.js";
import { STORED_TYPE_PROP } from "../../domains/elements.js";
import { curieOf, referencedName, type TRecordName, type TReference } from "@haibun/core/lib/records/domains/unit.js";

/** A type's fields by the relation each declares. */
export type TFieldRels = Readonly<Record<string, string>>;

/** The keys a field table doesn't show that a relation doesn't route elsewhere: the property the consumer's graph store
 *  stamps on a parsed row, a storage internal. A key with a domain meaning has a relation in `LinkRelations`, whose
 *  presentation routes it. */
export const SPA_PROPS = new Set([STORED_TYPE_PROP]);

/** The type of a row a reader opens: the type the row states, else the type the view lists. A row whose type neither states
 *  isn't opened as a record of another type, so it is refused. */
export function rowTypeOf(id: string, stated: string | undefined, listed: string | undefined): string {
	const type = stated ?? listed;
	if (type === undefined) throw new Error(`the row ${id} doesn't state its type, and the view doesn't list one type, so it doesn't open as a record`);
	return type;
}

/** Returns the record a typed reference or JSON-LD node names, or undefined for a literal. */
export function referenceOf(value: unknown): { name: TRecordName; text: string } | undefined {
	const reference = referencedName(value);
	if (reference !== undefined) return { name: reference, text: curieOf(reference) };
	if (!value || typeof value !== "object" || Array.isArray(value) || !("@id" in value) || !("@type" in value)) return undefined;
	const { "@id": id, "@type": type } = value;
	if (typeof id !== "string" || id.length === 0 || typeof type !== "string" || type.length === 0) return undefined;
	const named = recordOfIri(id);
	return { name: { label: type, id: named === undefined ? id : named.id }, text: id };
}

/** Whether every item is a reference that states only a typed CURIE, rather than a record with its fields. */
export const isReferenceList = (value: unknown): value is TReference[] => Array.isArray(value) && value.every((item) => referencedName(item) !== undefined);

/** Returns the handle of a graph object from its type and id. The column pane's id, a page target's key, the graph view's node and a
 *  test address an object by it; the store's vertex id stays the object's own id. */
export const objectId = (type: string, id: string): string => `${type}:${id}`;

/** Whether a relation routes its field to the body or the governance section. */
const routedElsewhere = (rel: string): boolean => {
	const presentation = getRelPresentation(rel);
	return presentation === REL_PRESENTATION.body || presentation === REL_PRESENTATION.governance;
};

/** Whether the field table shows key `k`, where `rels` are its type's field relations, or undefined for a record without a
 *  type. A key it doesn't show is a projection key (`@…`, `_…`), a key of `SPA_PROPS`, or a key whose own name or declared
 *  relation routes it to the body or the governance section. */
export function isVisibleKey(k: string, rels: TFieldRels | undefined): boolean {
	if (isProjectionKey(k) || SPA_PROPS.has(k) || routedElsewhere(k)) return false;
	const rel = rels?.[k];
	return rel === undefined || !routedElsewhere(rel);
}

/** Returns the fields of a record whose relation is a governance relation: who may see it, what it allows, whether it is
 *  revoked. The field table leaves them out, and the governance section shows them. */
export function governanceFields(vertex: Readonly<Record<string, unknown>>, rels: TFieldRels | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(vertex)) {
		if (isProjectionKey(k) || v === undefined || v === null) continue;
		const rel = rels?.[k] ?? k;
		if (getRelPresentation(rel) === REL_PRESENTATION.governance) out[k] = typeof v === "string" ? v : JSON.stringify(v);
	}
	return out;
}

/** Whether the references section shows an edge: an edge whose relation routes it to the body or the governance
 *  section shows there. */
export const isReferenceEdge = (edgeType: string): boolean => !routedElsewhere(edgeType);

/** Returns a record's fields as the field table shows them: each visible key's scalar or list of scalars as text. A list of
 *  objects shows in the items table. */
export function extractFieldEntries(vertex: Readonly<Record<string, unknown>>, rels: TFieldRels | undefined): Record<string, string | string[]> {
	const fields: Record<string, string | string[]> = {};
	for (const [k, v] of Object.entries(vertex)) {
		if (!isVisibleKey(k, rels)) continue;
		if (isReferenceList(v)) {
			fields[k] = v.map((item) => JSON.stringify(item));
			continue;
		}
		if (Array.isArray(v) && v.length > 0 && typeof v[0] === "object") continue;
		fields[k] = Array.isArray(v) ? (v as unknown[]).map((x) => String(x)) : v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
	}
	return fields;
}

/** Returns a record's literal body fields: an inline text whose relation is a body relation, as a SeqPath's `stepText`
 *  carries `content`. The field table leaves body fields out, and the body section shows a linked body, so these show
 *  inline. A linked body, a list of Body records, isn't a text. */
export function extractBodyLiterals(vertex: Readonly<Record<string, unknown>>, rels: TFieldRels | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(vertex)) {
		if (typeof v !== "string" || v.length === 0 || isProjectionKey(k)) continue;
		const rel = getRelPresentation(k) ? k : rels?.[k];
		if (rel !== undefined && getRelPresentation(rel) === REL_PRESENTATION.body) out[k] = v;
	}
	return out;
}
