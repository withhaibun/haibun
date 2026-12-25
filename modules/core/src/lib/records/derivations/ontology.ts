/**
 * Derives the ontology from the declarations as quads and as records. A Class is each persisted type and each class a
 * type names as its superclass, with its `subClassOf` edges. A Property is each link relation, with its `subPropertyOf`
 * edges and its `domain` and `range` edges to the classes it connects. A graph view draws the quads, and the store of
 * the ontology's records reads the records.
 */
import {
	AS_ACTIVITY,
	AS_APPLICATION,
	AS_GROUP,
	AS_ORGANIZATION,
	AS_PERSON,
	AS_SERVICE,
	EARL_ASSERTOR,
	FOAF_AGENT,
	PROV_ACTIVITY,
	PROV_AGENT,
	PROV_ENTITY,
	SCHEMA_ACTION,
	SCHEMA_PERSON,
	SOSA_OBSERVATION,
} from "../../domains/vocabularies.js";
import { originSource } from "../../domains/declared-at.js";
import {
	Access,
	CLASS_LABEL,
	edgeRanges,
	fieldIri,
	fieldPropertyId,
	isPersisted,
	LinkRelations,
	PROPERTY_LABEL,
	propertyIriOf,
	REL_CONTEXT,
	type TRegisteredDomain,
	edgeRelOf,
} from "../../domains/resources.js";
import { classFieldOf } from "../../domains/context-terms.js";
import { relOf } from "../../domains/hypermedia.js";
import type { TCluster, TClusteredQuads, TQuad } from "../../steps/domains/quad-types.js";
import { ONTOLOGY_FIELD } from "../domains/ontology.js";
import { recordsOfQuads, type THeldRecord } from "./read-records.js";

/** A term of a standard vocabulary that a type conforms to and doesn't model, with its IRI. */
export type TStandardTerm = { term: string; iri: string };

/** The timestamp a quad's shape requires, which each quad of the ontology states alike, since nothing records when a term was declared. A record
 *  of the ontology states no time. */
const ONTOLOGY_TS = 0;

/** Returns a term and every term it reaches through an immediate-parents map. */
export function ancestorsWith(term: string, supers: Map<string, string[]>): Set<string> {
	const out = new Set<string>([term]);
	const stack = [term];
	while (stack.length) {
		const at = stack.pop();
		if (at === undefined) break;
		const parents = supers.get(at);
		if (parents !== undefined) for (const parent of parents) if (!out.has(parent)) out.add(parent), stack.push(parent);
	}
	return out;
}

/** Returns the terms each term of a projected ontology states by one of `relations`, by the term. */
function statedBy(quads: readonly TQuad[], relations: readonly string[]): Map<string, string[]> {
	const parents = quads.filter((q) => relations.includes(q.predicate));
	return new Map([...Map.groupBy(parents, (q) => q.subject)].map(([subject, held]) => [subject, held.map((q) => String(q.object))]));
}

/** Returns the immediate `subClassOf` and `subPropertyOf` parents of every term of a projected ontology. */
export const superMap = (quads: readonly TQuad[]): Map<string, string[]> => statedBy(quads, [ONTOLOGY_FIELD.subClassOf, ONTOLOGY_FIELD.subPropertyOf]);

/** Returns the classes immediately above every class of a projected ontology: the standard class a type names as its own, and its superclasses. */
export const classesAbove = (quads: readonly TQuad[]): Map<string, string[]> => statedBy(quads, [ONTOLOGY_FIELD.classIri, ONTOLOGY_FIELD.subClassOf]);

/** Maps each standard class to the designation of the classes beneath it: PROV's and SOSA's own, and the classes of other
 *  vocabularies that say the same and don't state PROV's as their superclass. `sosa:Observation` is a subclass of
 *  `prov:Activity`, so it precedes Activity. A bundler keeps an object with computed keys, so it is built by a pure call, which a bundle that
 *  doesn't read it leaves out. */
const CATEGORY_ANCHOR: Record<string, string> = /* @__PURE__ */ (() => ({
	[PROV_AGENT]: "agent",
	[FOAF_AGENT]: "agent",
	[SCHEMA_PERSON]: "agent",
	[EARL_ASSERTOR]: "agent",
	[AS_APPLICATION]: "agent",
	[AS_GROUP]: "agent",
	[AS_ORGANIZATION]: "agent",
	[AS_PERSON]: "agent",
	[AS_SERVICE]: "agent",
	[SOSA_OBSERVATION]: "observation",
	[PROV_ACTIVITY]: "activity",
	[AS_ACTIVITY]: "activity",
	[SCHEMA_ACTION]: "activity",
	[PROV_ENTITY]: "artifact",
}))();
const CATEGORY_PRECEDENCE = ["agent", "observation", "activity", "artifact"] as const;

/** Returns a class's designation: the first of the designations that the classes above it reach, or artifact. */
export function categoryOf(cls: string, above: Map<string, string[]>): string {
	const reached = new Set<string>();
	for (const ancestor of ancestorsWith(cls, above)) if (CATEGORY_ANCHOR[ancestor]) reached.add(CATEGORY_ANCHOR[ancestor]);
	return CATEGORY_PRECEDENCE.find((category) => reached.has(category)) ?? "artifact";
}

/** Returns the persisted types that declare a rel as an edge or a property, in registration order: the union that is the rel's domain.
 *  An abstract super-property and a rel the types don't use return an empty list. */
export function typesDeclaringRel(domains: Record<string, TRegisteredDomain>, rel: string): string[] {
	const labels: string[] = [];
	for (const d of Object.values(domains)) {
		if (!isPersisted(d.topology)) continue;
		const t = d.topology;
		const inEdges = (t.edges === undefined ? [] : Object.entries(t.edges)).some(([edge, def]) => edgeRelOf(edge, def) === rel);
		const inProps = Object.values(t.properties).some((p) => (typeof p === "string" ? p : p.rel) === rel);
		if (inEdges || inProps) labels.push(t.persistedAs);
	}
	return labels;
}

const cluster = (type: string, subjects: string[], displayLabels: Record<string, string>): TCluster => ({
	type,
	totalCount: subjects.length,
	sampledCount: subjects.length,
	omittedCount: 0,
	sampledSubjects: subjects,
	displayLabels,
});

export const quadOf = (subject: string, predicate: string, object: unknown, namedGraph: string, objectType?: string): TQuad => ({
	subject,
	predicate,
	object,
	namedGraph,
	timestamp: ONTOLOGY_TS,
	// The ontology is served to every reader as the `@context`, so each of its terms states the public level.
	accessLevel: Access.public,
	...(objectType ? { objectType } : {}),
});

/**
 * Returns the ontology as quads in two clusters, Class and Property. A Class quad set states each persisted type and
 * each superclass a type names, with `subClassOf` edges and the class's category. A Property quad set states each link
 * relation, with its IRI, `abstract` where it is abstract, its `subPropertyOf` edges, and `domain` and `range` edges to
 * the classes it connects. The relations alone give the property hierarchy where `domains` is empty.
 */
export function ontologyToQuads(domains: Record<string, TRegisteredDomain>): TClusteredQuads {
	const quads: TQuad[] = [];
	const classSubjects: string[] = [];
	const propSubjects: string[] = [];
	const classLabels: Record<string, string> = {};
	const propLabels: Record<string, string> = {};

	const addClass = (id: string): void => {
		if (classLabels[id] !== undefined) return;
		classLabels[id] = id;
		classSubjects.push(id);
		quads.push(quadOf(id, ONTOLOGY_FIELD.name, id, CLASS_LABEL));
	};
	for (const d of Object.values(domains)) {
		if (!isPersisted(d.topology)) continue;
		const { persistedAs, type, subClassOf, disjointWith } = d.topology;
		addClass(persistedAs);
		if (type) quads.push(quadOf(persistedAs, ONTOLOGY_FIELD.classIri, type, CLASS_LABEL));
		// A class a type declares carries its declaration's description; a class a type names as its superclass from a
		// standard vocabulary isn't described by a declaration.
		quads.push(quadOf(persistedAs, ONTOLOGY_FIELD.description, d.description, CLASS_LABEL), quadOf(persistedAs, ONTOLOGY_FIELD.declaredIn, d.origin, CLASS_LABEL));
		const { sourcePath } = originSource(d.origin);
		if (sourcePath !== undefined) quads.push(quadOf(persistedAs, ONTOLOGY_FIELD.sourcePath, sourcePath, CLASS_LABEL));
		const supers = subClassOf === undefined ? [] : Array.isArray(subClassOf) ? subClassOf : [subClassOf];
		for (const s of supers) {
			addClass(s);
			quads.push(quadOf(persistedAs, ONTOLOGY_FIELD.subClassOf, s, CLASS_LABEL, CLASS_LABEL));
		}
		// A disjointness a type's declaration states, for a case a standard vocabulary doesn't. Its axiom cites the type's origin.
		for (const other of disjointWith === undefined ? [] : disjointWith) quads.push(quadOf(persistedAs, ONTOLOGY_FIELD.disjointWith, other, CLASS_LABEL, CLASS_LABEL));
	}

	const addProp = (rel: string): void => {
		if (propLabels[rel] !== undefined) return;
		propLabels[rel] = rel;
		propSubjects.push(rel);
		// A declared relation is in the records' data; a standard term withStandardTerms adds states that it isn't.
		quads.push(quadOf(rel, ONTOLOGY_FIELD.name, rel, PROPERTY_LABEL), quadOf(rel, ONTOLOGY_FIELD.inData, true, PROPERTY_LABEL));
	};
	for (const entry of Object.values(LinkRelations)) {
		const rel = entry.rel;
		addProp(rel);
		quads.push(quadOf(rel, ONTOLOGY_FIELD.uri, entry.uri, PROPERTY_LABEL));
		if ((entry as { abstract?: boolean }).abstract) quads.push(quadOf(rel, ONTOLOGY_FIELD.abstract, true, PROPERTY_LABEL));
		// The domain: an edge from the Property to each persisted type that declares it.
		for (const domain of typesDeclaringRel(domains, rel)) quads.push(quadOf(rel, ONTOLOGY_FIELD.domain, domain, PROPERTY_LABEL, CLASS_LABEL));
		const sp = (entry as { subPropertyOf?: string | string[] }).subPropertyOf;
		const parents = sp === undefined ? [] : Array.isArray(sp) ? sp : [sp];
		for (const p of parents) {
			addProp(p);
			quads.push(quadOf(rel, ONTOLOGY_FIELD.subPropertyOf, p, PROPERTY_LABEL, PROPERTY_LABEL));
		}
	}

	// Each field and edge of a type is a property of its own, named by the field within its type, a subproperty of its rel, so
	// fields that share a rel stay apart and a read of the rel reaches each.
	for (const d of Object.values(domains)) {
		const { topology } = d;
		if (!isPersisted(topology)) continue;
		const { persistedAs, edges } = topology;
		// The classes a record states are the object of `rdf:type`, RDF's own property, which isn't a property of the type.
		const classes = classFieldOf(topology)?.field;
		const properties = Object.entries(topology.properties).filter(([field]) => field !== classes);
		const fields = [
			...properties.map(([field, def]) => ({ field, rel: relOf(def), iri: fieldIri(topology, field, relOf(def), propertyIriOf(def)), ranges: [] as string[] })),
			...Object.entries(edges === undefined ? {} : edges).flatMap(([edge, def]) => {
				const rel = edgeRelOf(edge, def);
				return rel === undefined ? [] : [{ field: edge, rel, iri: fieldIri(topology, edge, rel, def.iri), ranges: edgeRanges(def) }];
			}),
		];
		// A field a key names as one its records don't share is inverse functional, on the property that holds its term.
		const keyed = new Set((topology.keys === undefined ? [] : topology.keys).flatMap((key) => ("inverseFunctional" in key ? [key.inverseFunctional] : [])));
		for (const { field, rel, iri } of fields.filter(({ field }) => keyed.has(field)))
			quads.push(quadOf(iri === REL_CONTEXT[rel] ? rel : fieldPropertyId(persistedAs, field), ONTOLOGY_FIELD.inverseFunctional, true, PROPERTY_LABEL));
		// A field named for its rel carries the rel's own term, so the rel's property is the field's.
		for (const { field, rel, iri, ranges } of fields.filter(({ rel, iri }) => iri !== REL_CONTEXT[rel])) {
			const id = fieldPropertyId(persistedAs, field);
			addProp(id);
			quads.push(
				quadOf(id, ONTOLOGY_FIELD.uri, iri, PROPERTY_LABEL),
				quadOf(id, ONTOLOGY_FIELD.field, field, PROPERTY_LABEL),
				quadOf(id, ONTOLOGY_FIELD.domain, persistedAs, PROPERTY_LABEL, CLASS_LABEL),
				quadOf(id, ONTOLOGY_FIELD.subPropertyOf, rel, PROPERTY_LABEL, PROPERTY_LABEL),
				...ranges.map((range) => quadOf(id, ONTOLOGY_FIELD.range, range, PROPERTY_LABEL, CLASS_LABEL)),
			);
		}
	}

	// The range: an edge from each edge's Property to each class in the edge's range.
	for (const d of Object.values(domains)) {
		if (!isPersisted(d.topology)) continue;
		for (const [edge, edgeDef] of d.topology.edges === undefined ? [] : Object.entries(d.topology.edges)) {
			const rel = edgeRelOf(edge, edgeDef);
			if (!rel) continue;
			addProp(rel);
			for (const range of edgeRanges(edgeDef)) {
				addClass(range);
				quads.push(quadOf(rel, ONTOLOGY_FIELD.range, range, PROPERTY_LABEL, CLASS_LABEL));
			}
		}
	}

	const above = classesAbove(quads);
	for (const cls of classSubjects) quads.push(quadOf(cls, ONTOLOGY_FIELD.category, categoryOf(cls, above), CLASS_LABEL));

	return { quads, clusters: [cluster(CLASS_LABEL, classSubjects, classLabels), cluster(PROPERTY_LABEL, propSubjects, propLabels)] };
}

/**
 * Returns an ontology with each type's standard-vocabulary terms added as Property nodes that state `inData: false`.
 * A term already present as a Property is left as it is. Each added term has a `domain` edge to its type's Class, and a
 * type without a Class gains one.
 */
export function withStandardTerms(ontology: TClusteredQuads, standardVocab: ReadonlyMap<string, readonly TStandardTerm[]>): TClusteredQuads {
	const quads = [...ontology.quads];
	const clusters = ontology.clusters.map((c) => ({ ...c, sampledSubjects: [...c.sampledSubjects], displayLabels: { ...c.displayLabels } }));
	const propCluster = clusters.find((c) => c.type === PROPERTY_LABEL);
	const classCluster = clusters.find((c) => c.type === CLASS_LABEL);
	if (!propCluster || !classCluster) throw new Error(`this ontology is missing its ${CLASS_LABEL} cluster or its ${PROPERTY_LABEL} cluster, and an ontology needs both`);
	const propSubjects = new Set(propCluster.sampledSubjects);
	const classSubjects = new Set(classCluster.sampledSubjects);
	const above = classesAbove(quads);
	const ensureClass = (label: string): void => {
		if (classSubjects.has(label)) return;
		classSubjects.add(label);
		classCluster.sampledSubjects.push(label);
		classCluster.displayLabels[label] = label;
		quads.push(quadOf(label, ONTOLOGY_FIELD.name, label, CLASS_LABEL), quadOf(label, ONTOLOGY_FIELD.category, categoryOf(label, above), CLASS_LABEL));
	};
	for (const [typeLabel, terms] of standardVocab) {
		for (const { term, iri } of terms) {
			if (propSubjects.has(term)) continue;
			propSubjects.add(term);
			propCluster.sampledSubjects.push(term);
			propCluster.displayLabels[term] = term;
			ensureClass(typeLabel);
			quads.push(
				quadOf(term, ONTOLOGY_FIELD.name, term, PROPERTY_LABEL),
				quadOf(term, ONTOLOGY_FIELD.uri, iri, PROPERTY_LABEL),
				quadOf(term, ONTOLOGY_FIELD.inData, false, PROPERTY_LABEL),
				quadOf(term, ONTOLOGY_FIELD.domain, typeLabel, PROPERTY_LABEL, CLASS_LABEL),
			);
		}
	}
	for (const c of [propCluster, classCluster]) c.totalCount = c.sampledCount = c.sampledSubjects.length;
	return { quads, clusters };
}

/** Returns the ontology's records: each Class and Property the quads state, with the level every term states. */
export function ontologyRecords(ontology: TClusteredQuads): THeldRecord[] {
	return recordsOfQuads(ontology.quads).map((record) => ({ ...record, fields: { ...record.fields, [ONTOLOGY_FIELD.accessLevel]: Access.public } }));
}
