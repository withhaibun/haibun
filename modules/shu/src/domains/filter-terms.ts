/**
 * The terms the graph filter's controls are named by: each control states the standard term of what it chooses as its label, and the
 * term's IRI as its description, so the page teaches the terms it shows. A view reads its labels here and writes no wording of its own
 * for a term.
 */
import { N_QUADS, PROV, RDF, RDFS, RDF_TYPE_TERM, SHU_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { INSTANCE_OF } from "./ontology.js";

/** A term a control is named by: its label and the IRI that describes it. */
export type TTerm = { readonly label: string; readonly iri: string };

export const FILTER_TERM = {
	/** The groups of types a view hides until a reader shows them (`typeGroupsOf`), which no standard vocabulary names. */
	groups: { label: "type groups", iri: SHU_TERMS.TypeGroup },
	types: { label: "classes", iri: RDFS.Class },
	properties: { label: "properties", iri: RDF.Property },
	perTypeLimit: { label: "records per class", iri: SHU_TERMS.recordsPerClass },
	activity: { label: "generated at time", iri: PROV.generatedAtTime },
	showOnly: { label: "show only", iri: SHU_TERMS.showOnly },
	/** The predicate a graph states a record's type by, which a quad writes as `a`. */
	instanceOf: { label: RDF_TYPE_TERM, iri: RDF.type },
	quads: { label: "RDF quads", iri: N_QUADS },
} as const satisfies Record<string, TTerm>;

/** Returns the term a predicate chip is named by: `rdf:type` for the predicate that states a record's type, else the predicate's own name,
 *  with `iriOf` its IRI where one is declared. */
export const predicateTerm = (predicate: string, iriOf: (predicate: string) => string | undefined): { label: string; iri?: string } => {
	if (predicate === INSTANCE_OF) return FILTER_TERM.instanceOf;
	const iri = iriOf(predicate);
	return iri === undefined ? { label: predicate } : { label: predicate, iri };
};
