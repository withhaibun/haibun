/**
 * The registered vocabularies' axioms over an ontology's classes, which the server adds to the ontology it derives from the
 * declarations, so the graph and the Class records state what the reasoner applies: each class a registered vocabulary
 * defines names the vocabulary's published file, its superclasses in that vocabulary are classes of the ontology up to the
 * vocabulary's roots, so a type's chain to its standard classes reads as a path, two classes of the ontology a
 * vocabulary states disjoint are linked as disjoint, and each class takes its designation from the classes above it.
 */
import { CLASS_LABEL } from "../../domains/resources.js";
import { expandedIri, NAMESPACE } from "../../domains/vocabularies.js";
import { registeredVocabularies, vocabularyOf } from "../../domains/vocabulary-registry.js";
import type { TClusteredQuads, TQuad } from "../../steps/domains/quad-types.js";
import { ONTOLOGY_FIELD } from "../domains/ontology.js";
import { categoryOf, classesAbove, quadOf } from "./ontology.js";

/** The name an IRI of a registered vocabulary takes: the vocabulary's prefix and the IRI's local name. */
function nameOfIri(iri: string): string | undefined {
	const held = vocabularyOf(iri);
	return held === undefined ? undefined : `${held.entry.prefix}:${iri.slice(NAMESPACE[held.entry.prefix].length)}`;
}

/** Returns the ontology with the registered vocabularies' axioms over its classes. An ontology is returned as it is where a
 *  vocabulary isn't registered. */
export function withVocabularyAxioms(ontology: TClusteredQuads): TClusteredQuads {
	const vocabularies = registeredVocabularies();
	if (vocabularies.length === 0) return ontology;
	// Each class's superclasses in its vocabulary, by their names.
	const supers = new Map<string, string[]>();
	for (const { subClassOf } of vocabularies)
		for (const [sub, sup] of subClassOf) {
			const [name, supName] = [nameOfIri(sub), nameOfIri(sup)];
			if (name === undefined || supName === undefined) continue;
			const held = supers.get(name);
			supers.set(name, held === undefined ? [supName] : [...held, supName]);
		}
	const classCluster = ontology.clusters.find((c) => c.type === CLASS_LABEL);
	if (classCluster === undefined) throw new Error(`this ontology is missing its ${CLASS_LABEL} cluster`);
	const names = new Set(classCluster.sampledSubjects);
	const added: TQuad[] = [];
	const subjects = [...classCluster.sampledSubjects];
	const labels = { ...classCluster.displayLabels };
	const addClass = (name: string): void => {
		if (names.has(name)) return;
		names.add(name);
		subjects.push(name);
		labels[name] = name;
		added.push(quadOf(name, ONTOLOGY_FIELD.name, name, CLASS_LABEL));
	};
	// The chain of each class goes up to its vocabulary's roots.
	const pending = [...names];
	while (pending.length > 0) {
		const name = pending.pop();
		const held = name === undefined ? undefined : supers.get(name);
		if (name === undefined || held === undefined) continue;
		for (const supName of held) {
			if (!names.has(supName)) pending.push(supName);
			addClass(supName);
			added.push(quadOf(name, ONTOLOGY_FIELD.subClassOf, supName, CLASS_LABEL, CLASS_LABEL));
		}
	}
	for (const name of names) {
		const iri = expandedIri(name);
		const held = iri === undefined ? undefined : vocabularyOf(iri);
		if (held !== undefined) added.push(quadOf(name, ONTOLOGY_FIELD.definedBy, held.entry.source, CLASS_LABEL));
	}
	// The standard class a type names as its own isn't a class of the ontology, and its chain in its vocabulary designates the type.
	const above = new Map([...supers, ...classesAbove([...ontology.quads, ...added])]);
	for (const name of names) added.push(quadOf(name, ONTOLOGY_FIELD.category, categoryOf(name, above), CLASS_LABEL));
	for (const { disjointWith } of vocabularies)
		for (const [a, b] of disjointWith) {
			const [aName, bName] = [nameOfIri(a), nameOfIri(b)];
			if (aName !== undefined && bName !== undefined && names.has(aName) && names.has(bName))
				added.push(quadOf(aName, ONTOLOGY_FIELD.disjointWith, bName, CLASS_LABEL, CLASS_LABEL));
		}
	const clusters = ontology.clusters.map((c) => (c === classCluster ? { ...c, sampledSubjects: subjects, displayLabels: labels } : c));
	return { quads: [...ontology.quads.filter(({ predicate }) => predicate !== ONTOLOGY_FIELD.category), ...added], clusters };
}
