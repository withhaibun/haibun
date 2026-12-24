/**
 * The claims over class expressions, proved through the reasoner: the members an expression entails, and whether one
 * expression subsumes another. Each reads the ontology as OWL 2 and the rules of OWL 2 RL. A query of members also reads the
 * records of each type an expression's name can reach, under the caller's authority, as open facts, so a member the records
 * don't entail may still exist. A subsumption reads the ontology alone: it holds where a member that stands for any member
 * of the first expression is entailed a member of the second.
 */
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { getJsonLdContext, iriIn, nameIn } from "@haibun/core/lib/domains/hypermedia.js";
import { CLASS_LABEL, HAIBUN_NS, PROPERTY_LABEL, isPersisted, type TRecordNamespace, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import type { TEntailed } from "@haibun/core/lib/actuality/ports.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { ancestorsWith, ontologyToQuads } from "@haibun/core/lib/records/derivations/ontology.js";
import { ontologyOwl } from "@haibun/core/lib/records/derivations/owl.js";
import { withVocabularyAxioms } from "@haibun/core/lib/records/derivations/vocabulary-axioms.js";
import { ONTOLOGY_FIELD } from "@haibun/core/lib/records/domains/ontology.js";
import { DL_SYMBOL, STATED_BY, statedBySaid, type TClaimWitness, type TStatedBy } from "@haibun/core/lib/records/domains/axioms.js";
import { DeclarationOriginSchema, type TDeclarationOrigin } from "@haibun/core/lib/domains/declared-at.js";
import { manchesterName } from "@haibun/core/lib/records/derivations/axioms.js";
import { QUERY_NAMESPACE, REASONING_READ_CEILING, RULE_SET } from "../domains/reasoning.js";
import { DataFactory } from "n3";
import type { NamedNode, Quad, Term } from "@rdfjs/types";
import { OWL } from "@haibun/core/lib/domains/vocabularies.js";
import { recordOfCurie } from "@haibun/core/lib/records/domains/unit.js";
import { registeredVocabularies, vocabularyOf } from "@haibun/core/lib/domains/vocabulary-registry.js";
import { dlOf, nameRefusal, namesOf, parseClassExpression, readingOf, resolvedExpression, type TVocabulary } from "@haibun/core/lib/records/derivations/class-expression.js";
import type { TClassExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import { expressionRules, frozenMembers, type TExpressionIris } from "../derivations/class-expression.js";
import { patternText, quadsText, type TRecordTerms } from "../derivations/n3.js";
import { recordTermsOf } from "./record-terms.js";
import type { TReasoner } from "../ports.js";
import { extractedBy, functionalAxiom } from "../derivations/proof.js";
import { vocabularyClosure } from "../derivations/vocabulary.js";
import { readerOf } from "./reads.js";
import { explain, reason } from "./reason.js";
import { factsOf } from "./translated.js";

/** The rule sets a query over class expressions reads: the rules of OWL 2 RL. */
const CLASS_RULE_SETS = [RULE_SET.owlRl];

/** What a query over the declarations reads: the IRIs of its classes and properties, the records' N3 terms under the records'
 *  namespace, the ontology as OWL 2, the vocabulary its names are checked against, and the types
 *  each class subsumes. */
type TQueryBasis = {
	iris: Omit<TExpressionIris, "individualIri" | "vocabularyOf">;
	termsOf: (records: TRecordNamespace) => Promise<TRecordTerms>;
	axioms: string;
	/** The closure of the ontology's classes under the registered vocabularies, derived once for the basis. */
	closure: string;
	/** The axioms and the closure as the engine's fact terms, made once for the basis, so a check on the engine asserts the ontology
	 *  without reading its N3 again on every call. */
	ontologyFacts: string[];
	/** The name of a class's or a property's IRI in the served context. */
	nameOf: (iri: string) => string;
	/** The origin of the type whose declaration states the disjointness of the classes two IRIs name, where a type states it. */
	declaredIn: (a: string, b: string) => TDeclarationOrigin | undefined;
	vocabulary: TVocabulary;
	typesReached: (expression: TClassExpression) => string[];
};

/** The IRIs of a query's names, with each record named by its IRI under the records' namespace. */
const irisOf = (basis: TQueryBasis, terms: TRecordTerms): TExpressionIris => ({ ...basis.iris, individualIri: terms.individualAt, vocabularyOf: terms.vocabularyOf });

/** What a query read, by the declarations it was derived from, with the count of those declarations and of the vocabularies
 *  registered when it was derived. */
const basisFor = new WeakMap<Record<string, TRegisteredDomain>, { size: number; vocabularies: number; basis: TQueryBasis }>();

/** Returns what a query over the declarations reads, derived again where a declaration was added or a vocabulary registered since. */
export function queryBasis(domains: Record<string, TRegisteredDomain>): TQueryBasis {
	const [size, vocabularies] = [Object.keys(domains).length, registeredVocabularies().length];
	const held = basisFor.get(domains);
	if (held !== undefined && held.size === size && held.vocabularies === vocabularies) return held.basis;
	const basis = derivedBasis(domains);
	basisFor.set(domains, { size, vocabularies, basis });
	return basis;
}

/** Derives what a query over the declarations reads. */
function derivedBasis(domains: Record<string, TRegisteredDomain>): TQueryBasis {
	const context = getJsonLdContext(domains, HAIBUN_NS)["@context"];
	const ontology = withVocabularyAxioms(ontologyToQuads(domains));
	const stated = (label: string, field: string) => ontology.quads.filter((q) => q.namedGraph === label && q.predicate === field);
	const declared = (field: string, name: string): string[] =>
		stated(PROPERTY_LABEL, field)
			.filter((q) => q.subject === name)
			.map((q) => String(q.object));
	const propertyUri = new Map(stated(PROPERTY_LABEL, ONTOLOGY_FIELD.uri).map((q) => [q.subject, String(q.object)]));
	const propertyIri = (name: string) => {
		const uri = propertyUri.get(name);
		if (uri === undefined) throw new Error(`the class expression uses the property ${name}, which isn't in the ontology. Use a link relation that \`show ontology\` lists.`);
		return DataFactory.namedNode(iriIn(context, uri));
	};
	const parents = [...stated(CLASS_LABEL, ONTOLOGY_FIELD.classIri), ...stated(CLASS_LABEL, ONTOLOGY_FIELD.subClassOf)];
	const parentsOfTerms = Map.groupBy([...parents, ...stated(PROPERTY_LABEL, ONTOLOGY_FIELD.subPropertyOf)], (q) => q.subject);
	/** The immediate parents of each class and of each property. */
	const supers = new Map([...parentsOfTerms].map(([subject, held]) => [subject, held.map((q) => String(q.object))]));
	const classes = [...new Set([...stated(CLASS_LABEL, ONTOLOGY_FIELD.name).map(({ subject }) => subject), ...parents.map((q) => String(q.object))])];
	const fieldOf = new Map(stated(PROPERTY_LABEL, ONTOLOGY_FIELD.field).map((q) => [q.subject, String(q.object)]));
	const vocabulary: TVocabulary = {
		classes,
		properties: [...propertyUri.keys()].map((name) => {
			const field = fieldOf.get(name);
			return { name, domain: declared(ONTOLOGY_FIELD.domain, name), range: declared(ONTOLOGY_FIELD.range, name), ...(field === undefined ? {} : { field }) };
		}),
		ancestors: (cls) => ancestorsWith(cls, supers),
	};
	const origins = new Map(stated(CLASS_LABEL, ONTOLOGY_FIELD.declaredIn).map((q) => [q.subject, DeclarationOriginSchema.parse(q.object)]));
	const declaring = stated(CLASS_LABEL, ONTOLOGY_FIELD.disjointWith).filter((q) => origins.has(q.subject));
	/** The origin of the type that states two classes disjoint, either way round. */
	const declaredDisjointness = (a: string, b: string): TDeclarationOrigin | undefined => {
		const stating = declaring.find((q) => (q.subject === a && q.object === b) || (q.subject === b && q.object === a));
		return stating === undefined ? undefined : origins.get(stating.subject);
	};
	const labels = Object.values(domains).flatMap(({ topology }) => (isPersisted(topology) ? [topology.persistedAs] : []));
	const typesReached = (expression: TClassExpression): string[] => {
		const { classes: named, properties, individuals } = namesOf(expression);
		const iris = new Set(named.map((name) => iriIn(context, name)));
		// An edge of a property beneath a named one is an edge of the named one, so the types it connects are read.
		const beneath = [...propertyUri.keys()].filter((property) => properties.some((name) => ancestorsWith(property, supers).has(name)));
		const connected = new Set([
			...beneath.flatMap((name) => [...declared(ONTOLOGY_FIELD.domain, name), ...declared(ONTOLOGY_FIELD.range, name)]),
			...individuals.map((address) => {
				const record = recordOfCurie(address);
				if (record === undefined) throw new Error(`the nominal lists ${address}, which isn't an individual's address. Write it as Type:id.`);
				return record.label;
			}),
		]);
		return labels.filter((label) => connected.has(label) || [...ancestorsWith(label, supers)].some((cls) => iris.has(iriIn(context, cls))));
	};
	const axioms = ontologyOwl(ontology, context);
	const closure = vocabularyClosure(
		classes.map((name) => iriIn(context, name)),
		parents.map((q) => [iriIn(context, q.subject), iriIn(context, String(q.object))] as const),
		stated(CLASS_LABEL, ONTOLOGY_FIELD.disjointWith).map((q) => [iriIn(context, q.subject), iriIn(context, String(q.object))] as const),
	);
	return {
		iris: { classIri: (name) => DataFactory.namedNode(iriIn(context, name)), propertyIri },
		termsOf: (records) => recordTermsOf(domains, records),
		axioms,
		closure,
		ontologyFacts: factsOf(`${axioms}\n${closure}`),
		nameOf: (iri) => nameIn(context, iri),
		declaredIn: (a, b) => declaredDisjointness(nameIn(context, a), nameIn(context, b)),
		vocabulary,
		typesReached,
	};
}

/** Returns an expression's parts with each property resolved to the vocabulary's, refusing one whose names the vocabulary
 *  doesn't hold or whose restriction reads against its property's direction. */
export function checkedExpression(text: string, basis: TQueryBasis): TClassExpression {
	const expression = parseClassExpression(text);
	const refusal = nameRefusal(expression, basis.vocabulary);
	if (refusal !== undefined) throw new Error(`the class expression \`${text}\`: ${refusal}`);
	const resolved = resolvedExpression(expression, basis.vocabulary);
	if ("refused" in resolved) throw new Error(`the class expression \`${text}\`: ${resolved.refused}`);
	return resolved;
}

/** Returns the expressions that complete `text`: its last word replaced by each class or property name of the ontology that
 *  begins with that word, as a reader typing a name is offered the names that continue it. */
export function expressionCompletions(text: string, domains: Record<string, TRegisteredDomain>): string[] {
	const { vocabulary } = queryBasis(domains);
	const last = text.split(/[\s()]+/).at(-1);
	if (last === undefined || last.length === 0) return [];
	// A field is offered by its name within a class the text names; a relation and a class by their own names.
	const named = vocabulary.classes.filter((cls) => text.split(/[\s()]+/).includes(cls));
	const fields = vocabulary.properties.flatMap(({ field, domain }) => (field !== undefined && domain.some((cls) => named.includes(cls)) ? [field] : []));
	const relations = vocabulary.properties.flatMap(({ name, field }) => (field === undefined ? [name] : []));
	const names = [...vocabulary.classes, ...relations, ...fields];
	const head = text.slice(0, text.length - last.length);
	return [...new Set(names)].filter((name) => name.startsWith(last) && name !== last).map((name) => `${head}${name}`);
}

/** Returns a class expression in DL notation and as its plain-English reading, refusing one the vocabulary doesn't hold. */
export function expressionReading(text: string, domains: Record<string, TRegisteredDomain>): string {
	const expression = checkedExpression(text, queryBasis(domains));
	return `${dlOf(expression)} · ${readingOf(expression)}`;
}

/** The members as a counted list: a count of what the reads entail, which is a floor where a read stopped at its ceiling. */
export const countedMembers = ({ members, truncated }: TEntailed) => ({ members, total: members.length, saturated: truncated.length > 0 });

/** Why an unproved membership stays unknown beyond the open world: the types whose reads stopped at the reasoning's ceiling. */
export const truncationOf = ({ truncated }: Pick<TEntailed, "truncated">): string =>
	truncated.length === 0 ? "" : ` The reads of ${truncated.join(", ")} stopped at ${REASONING_READ_CEILING} records, and the records after them weren't read.`;

/** Returns the addresses of the records read that a class expression entails as its members, so each opens for the caller, and the types
 *  whose reads stopped at the reasoning's ceiling. */
export async function entailedMembers(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	text: string,
): Promise<TEntailed> {
	const basis = queryBasis(domains);
	const terms = await basis.termsOf(records);
	const expression = checkedExpression(text, basis);
	const { sources, held, truncated } = await sourcesOf(store, basis, terms, expression, []);
	const { rules, query } = expressionRules(expression, QUERY_NAMESPACE, irisOf(basis, terms));
	const derived = await reason(reasoner, store, domains, records, { ruleSets: CLASS_RULE_SETS, rules: [sources, rules].join("\n"), query, closedOver: [] });
	const entailed = new Set(derived.map(({ subject }) => subject.value));
	const members = [...held].filter((iri) => entailed.has(iri)).map((iri) => terms.addressOf(DataFactory.namedNode(iri)));
	return { members, truncated };
}

/** What a query of an expression's members reasons over: the ontology as OWL 2, its closure under the registered vocabularies and
 *  the facts of each type the expression reaches and each type of `checked`, read under the caller's authority; the IRI of each record
 *  read; and the types whose reads stopped at the reasoning's ceiling. */
async function sourcesOf(
	store: IQuadStore,
	basis: TQueryBasis,
	terms: TRecordTerms,
	expression: TClassExpression,
	checked: readonly string[],
): Promise<Omit<TTypeFacts, "facts"> & { sources: string }> {
	const { facts, ...read } = await factsOfTypes(store, terms, [...new Set([...basis.typesReached(expression), ...checked])]);
	return { sources: [basis.axioms, basis.closure, facts].join("\n"), ...read };
}

/** What a store states of the records of some types, as N3; the IRI of each record read; and the types whose reads stopped at the
 *  reasoning's ceiling. */
type TTypeFacts = { facts: string; held: ReadonlySet<string>; truncated: string[] };

/** Returns the facts of the records of each of `labels`, with the class of each record an edge of theirs reaches, so a restriction over
 *  the edge finds a target the store holds only as a reference. */
export async function factsOfTypes(store: IQuadStore, terms: TRecordTerms, labels: readonly string[]): Promise<TTypeFacts> {
	const reader = readerOf(store);
	const reads = await Promise.all(labels.map(async (label) => ({ label, ...(await reader.records(label)) })));
	const stated = reads.flatMap(({ label, facts }) => terms.statements(label, facts));
	const held = new Set(stated.map(({ subject }) => subject.value));
	return { facts: quadsText([...stated, ...terms.objectClasses(stated)]), held, truncated: reads.flatMap(({ label, truncated }) => (truncated ? [label] : [])) };
}

/** Returns the premises by which K entails the record at `address` as a member of `text`: the axioms, the records' facts and the
 *  standard axioms the reasoner's proof read, each in OWL 2 functional syntax, apart from the facts of the query's own classes; or
 *  undefined premises where K doesn't entail the membership. Also returns the types whose reads stopped at the reasoning's ceiling. */
export async function membershipProof(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	address: TIndividualAddress,
	text: string,
): Promise<{ premises?: string[]; truncated: string[] }> {
	const basis = queryBasis(domains);
	const terms = await basis.termsOf(records);
	const expression = checkedExpression(text, basis);
	// The checked record's type is read with the types the expression reaches, so the facts that make the record a member are stated.
	const { sources, truncated } = await sourcesOf(store, basis, terms, expression, [address.persistedAs]);
	const { rules, membership } = expressionRules(expression, QUERY_NAMESPACE, irisOf(basis, terms));
	const query = membership(terms.individualAt(addressText(address)));
	const { proof } = await explain(reasoner, store, domains, records, { ruleSets: CLASS_RULE_SETS, rules: [sources, rules].join("\n"), query, closedOver: [] });
	if (proof.gives.length === 0) return { truncated };
	const { axiomOf } = premisesIn(basis, terms);
	const queried = (read: Quad) => [read.subject, read.object].some((term) => term.value.startsWith(QUERY_NAMESPACE));
	return {
		premises: [
			...new Set(
				extractedBy(proof)
					.filter((read) => !queried(read))
					.map(axiomOf),
			),
		].sort(),
		truncated,
	};
}

/** The individual that stands for any member of an expression in a subsumption. */
const FROZEN = DataFactory.namedNode(`${QUERY_NAMESPACE}member`);

/** An individual's address as a claim names it: its type and its id. */
export const addressText = ({ persistedAs, id }: TIndividualAddress): string => `${persistedAs}:${id}`;

/** Returns the witness of a subsumption the ontology doesn't entail, as data and as text: the subsumption in DL notation, and the
 *  entailed members of `sub` that `sup` doesn't hold. */
export async function subsumptionWitness(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	sub: string,
	sup: string,
): Promise<{ exceeding: string; witness: TClaimWitness }> {
	const basis = queryBasis(domains);
	const subsumption = `${dlOf(checkedExpression(sub, basis))} ${DL_SYMBOL.subsumedBy} ${dlOf(checkedExpression(sup, basis))}`;
	const held = new Set((await entailedMembers(reasoner, store, domains, records, sup)).members.map(addressText));
	const members = (await entailedMembers(reasoner, store, domains, records, sub)).members.filter((member) => !held.has(addressText(member)));
	const exceeding = members.length === 0 ? "none of the records is a member that exceeds it" : `the witness that exceeds it is ${members.map(addressText).join(", ")}`;
	return { exceeding, witness: { subsumption, sub, sup, members } };
}

/** Returns whether the ontology entails that every member of `sub` is a member of `sup`. */
export async function subsumes(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	sub: string,
	sup: string,
): Promise<boolean> {
	const basis = queryBasis(domains);
	const iris = irisOf(basis, await basis.termsOf(records));
	const [narrower, wider] = [checkedExpression(sub, basis), checkedExpression(sup, basis)];
	const { rules, query } = expressionRules(wider, QUERY_NAMESPACE, iris);
	for (const facts of frozenMembers(narrower, FROZEN, QUERY_NAMESPACE, iris)) {
		const derived = await reason(reasoner, store, domains, records, {
			ruleSets: CLASS_RULE_SETS,
			rules: [basis.axioms, basis.closure, rules, ...facts.map(patternText)].join("\n"),
			query,
			closedOver: [],
		});
		if (!derived.some(({ subject }) => subject.equals(FROZEN))) return false;
	}
	return true;
}

/** Returns the axioms, in OWL 2 functional syntax, by which K entails that `subject` isn't a member of `expression`: where each way
 *  of being a member makes it a member of two classes an axiom states disjoint (the rule cax-dw of OWL 2 RL), the axioms, records
 *  of `labels` and standard axioms the reasoner's proof of each read, apart from the membership supposed. Returns undefined where a
 *  way of being a member doesn't contradict a disjointness, so K doesn't entail the membership's contradiction. */
async function disjointnessMet(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	labels: readonly string[],
	subject: NamedNode,
	expression: TClassExpression,
): Promise<TDisjointnessMet | undefined> {
	const basis = queryBasis(domains);
	const terms = await basis.termsOf(records);
	const { facts } = await factsOfTypes(store, terms, labels);
	const { axiomOf, statedBy } = premisesIn(basis, terms);
	const query = reasoner.rules(RULE_SET.disjointnessQuery);
	const met = new Set<string>();
	let disjoint: TDisjointnessMet["disjoint"] | undefined;
	for (const supposed of frozenMembers(expression, subject, QUERY_NAMESPACE, irisOf(basis, terms))) {
		const supposition = supposed.map(patternText);
		const rules = [basis.axioms, basis.closure, facts, ...supposition].join("\n");
		const { proof } = await explain(reasoner, store, domains, records, { ruleSets: CLASS_RULE_SETS, rules, query, closedOver: [] });
		if (proof.gives.length === 0) return undefined;
		for (const read of extractedBy(proof)) if (!supposition.includes(patternText(read))) met.add(axiomOf(read));
		const clash = proof.gives.find((given) => given.predicate.value === OWL.disjointWith);
		if (clash !== undefined) {
			disjoint = { classes: [basis.nameOf(clash.subject.value), basis.nameOf(clash.object.value)], statedBy: statedBy(clash.subject.value, clash.object.value) };
		}
	}
	if (disjoint === undefined) throw new Error("the reasoner's proof of a disjointness doesn't include the disjointness axiom it used. Check the disjointness query.");
	return { axioms: [...met].sort(), disjoint };
}

/** Returns how a proof's premises are named: each read in OWL 2 functional syntax, a record by its address and a disjointness
 *  with what states it, the vocabulary by its title and version, or the declaration of either class. */
function premisesIn(basis: TQueryBasis, terms: TRecordTerms): { axiomOf: (read: Quad) => string; statedBy: (a: string, b: string) => TStatedBy } {
	const nameOf = (term: Term): string => {
		if (term.termType === "Literal") return JSON.stringify(term.value);
		const address = terms.recordAt(term);
		return manchesterName(address === undefined ? basis.nameOf(term.value) : addressText(address));
	};
	const statedBy = (a: string, b: string): TStatedBy => {
		const vocabulary = vocabularyOf(a);
		if (vocabulary !== undefined) return { by: STATED_BY.vocabulary, title: vocabulary.entry.title, version: vocabulary.entry.version };
		const origin = basis.declaredIn(a, b);
		if (origin === undefined)
			throw new Error(`the disjointness of ${a} and ${b} doesn't come from a vocabulary or a declaration. Declare it in a type, or register its vocabulary.`);
		return { by: STATED_BY.declaration, origin };
	};
	const axiomOf = (read: Quad): string =>
		read.predicate.value === OWL.disjointWith
			? `${functionalAxiom(read, nameOf)} (${statedBySaid(statedBy(read.subject.value, read.object.value))})`
			: functionalAxiom(read, nameOf);
	return { axiomOf, statedBy };
}

/** What a membership of two disjoint classes states: the axioms the reasoner's proof read, and the two disjoint classes with the
 *  vocabulary that states them disjoint. */
type TDisjointnessMet = { axioms: string[]; disjoint: { classes: [string, string]; statedBy: TStatedBy } };

/** Returns the axioms by which K entails that the record at `address` isn't a member of `text`, or undefined where it doesn't. */
export async function membershipRefuted(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	address: TIndividualAddress,
	text: string,
): Promise<TDisjointnessMet | undefined> {
	const basis = queryBasis(domains);
	const individual = (await basis.termsOf(records)).individualAt(addressText(address));
	return disjointnessMet(reasoner, store, domains, records, [address.persistedAs], individual, checkedExpression(text, basis));
}

/** Returns the axioms by which the ontology entails that a member of `sub` isn't a member of `sup`: an individual that stands for any
 *  member of both is a member of two disjoint classes. Undefined where it doesn't. */
export function disjointExpressions(
	reasoner: TReasoner,
	store: IQuadStore,
	domains: Record<string, TRegisteredDomain>,
	records: TRecordNamespace,
	sub: string,
	sup: string,
): Promise<TDisjointnessMet | undefined> {
	const basis = queryBasis(domains);
	return disjointnessMet(reasoner, store, domains, records, [], FROZEN, { and: [checkedExpression(sub, basis), checkedExpression(sup, basis)] });
}
