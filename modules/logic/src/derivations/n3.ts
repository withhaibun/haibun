/**
 * N3 through N3.js: a store's values as RDF/JS terms, a record's facts as quads N3.js writes, EYE's N3 output read by N3.js's
 * parser, and the formulas and rules EYE reads. A record is an individual of its type's class, named by its record IRI as the
 * served context expands it.
 *
 * The formula writer is the one exception to writing N3 through N3.js: N3.js writes Turtle, TriG and N-Quads, while N3 states
 * a formula as `{ … }` and a rule with `=>` (W3C Notation3 Language, Community Group report, the grammar's `formula`
 * production and the `=>` of its `verb` production), which N3.js doesn't write. EYE reads N3 only, so each triple pattern of a
 * formula is written by N3.js, which escapes a literal's text, and the writer adds only the braces, a list's parentheses and the
 * rule's arrow. N3.js writes an IRI's text as it stands, so `writableTerm` checks each one first. Text of a literal or an IRI
 * therefore never reads as a statement, a formula or a list. A rule set that doesn't vary with the declarations is an N3 file of
 * its own under `src/rules`.
 */
import { DataFactory, Parser, Store, Writer } from "n3";
import type { Literal, NamedNode, Quad, Quad_Object, Quad_Predicate, Quad_Subject, Term, Variable } from "@rdfjs/types";
import { canonicalJson } from "@haibun/core/lib/domains/content-address.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { writableQuads, writableTerm } from "@haibun/core/lib/domains/iri.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { REL_CONTEXT, type TRecordNamespace, type TRel } from "@haibun/core/lib/domains/resources.js";
import { edgeReach, isVocabularyEdge, type TConcernCatalog, iriIn } from "@haibun/core/lib/domains/hypermedia.js";
import { classIriOf } from "@haibun/core/lib/domains/context-terms.js";
import { LOG, RDF, XSD } from "@haibun/core/lib/domains/vocabularies.js";
import { recordIri, recordOfAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import {
	statedDefinition,
	TERM_KIND,
	valueIri,
	type TClassDefinition,
	type TTermDefinition,
	type TTermDefinitions,
} from "@haibun/core/lib/records/derivations/term-definitions.js";
import { referencedName } from "@haibun/core/lib/records/domains/unit.js";
import type { TFact } from "../domains/logic.js";

const { namedNode, literal, blankNode } = DataFactory;
const writer = new Writer({ format: MEDIA_TYPE.n3 });

/** Returns a value as a JSON literal in canonical form (RFC 8785), as the JSON-LD processor writes a value of type @json. */
const jsonLiteral = (value: unknown): Literal => literal(canonicalJson(value), namedNode(RDF.JSON));

/** Returns a value as a literal, whatever its form: a string as a string literal, a finite number, a boolean and a time as typed
 *  literals, and a structured value as a JSON literal, as JSON-LD states a value of type @json. A literal other than a JSON literal
 *  takes `datatype` where a field's definition coerces one. Throws where a value isn't one of these. */
export function literalOf(value: unknown, datatype?: string): Literal {
	const typed = (lexical: string, native: string): Literal => literal(lexical, namedNode(datatype ?? native));
	if (value instanceof Date && !Number.isNaN(value.getTime())) return typed(value.toISOString(), XSD.dateTime);
	if (typeof value === "string") return datatype === undefined ? literal(value) : literal(value, namedNode(datatype));
	if (typeof value === "number" && Number.isFinite(value)) return typed(String(value), Number.isInteger(value) ? XSD.integer : XSD.decimal);
	if (typeof value === "boolean") return typed(String(value), XSD.boolean);
	if (typeof value === "object" && value !== null) return jsonLiteral(value);
	throw new Error(`a store's value ${JSON.stringify(value)} can't be written as an N3 term. Store a string, a finite number, a boolean, a time or a JSON value.`);
}

/** A formula: the patterns between its braces. */
export type TN3Formula = { formula: readonly TN3Pattern[] };
/** A list, which N3 writes in parentheses: each item a term, a formula or a list. */
export type TN3List = { list: readonly TN3Part[] };
/** A part of a pattern N3 writes: a term, a formula or a list. */
export type TN3Part = Term | TN3Formula | TN3List;
/** A triple pattern of a formula, whose subject or object may be a formula or a list of its own. */
export type TN3Pattern = { subject: Quad_Subject | TN3Formula | TN3List; predicate: Quad_Predicate; object: Quad_Object | TN3Formula | TN3List };

/** Returns a literal as a quad's subject. An N3 subject is any expression, a literal among them (W3C Notation3 Language, the grammar's
 *  `subject` production), which RDF/JS's quad doesn't type as a subject; N3.js writes one there as N3 reads it. */
export const literalSubject = (term: Literal): Quad_Subject => term as unknown as Quad_Subject;

/** The subject and the predicate N3.js writes a term after, so the term's own text is what follows them. */
const [HOLDER, HOLDING] = [blankNode("s"), namedNode(LOG.equalTo)];
const HELD_AFTER = `_:${HOLDER.value} <${HOLDING.value}> `;

/** Returns a part of a pattern as N3: N3.js writes a term, braces hold a formula's patterns, and parentheses a list's items, so a
 *  literal's text never reads as a formula or a list. */
function partText(part: TN3Part): string {
	if ("formula" in part) return formulaText(part);
	if ("list" in part) return `(${part.list.map((item) => ` ${partText(item)}`).join("")} )`;
	return writer
		.quadToString(HOLDER, HOLDING, writableTerm(part) as Quad_Object)
		.trim()
		.slice(HELD_AFTER.length, -" .".length);
}

/** Returns a pattern as N3: its subject, its predicate and its object, each as `partText` writes it. */
export const patternText = ({ subject, predicate, object }: TN3Pattern): string => `${partText(subject)} ${partText(predicate)} ${partText(object)} .`;

/** Returns a formula as N3, its patterns between braces. */
export const formulaText = ({ formula }: TN3Formula): string => `{ ${formula.map(patternText).join(" ")} }`;

/** Returns a rule as N3: what its body derives as its head. */
export const ruleText = (body: readonly TN3Pattern[], head: readonly TN3Pattern[]): string =>
	patternText({ subject: { formula: body }, predicate: namedNode(LOG.implies), object: { formula: head } });

/** The facts a session gave of `predicate`. */
export const givenBy = (gives: readonly Quad[], predicate: NamedNode): Quad[] => gives.filter((given) => given.predicate.equals(predicate));

/** A query that selects each fact of each of `predicates`, as a session returns them. */
export const selectionQuery = (predicates: readonly NamedNode[]): string =>
	predicates.map((predicate) => ruleText([pattern("?s", predicate, "?o")], [pattern("?s", predicate, "?o")])).join("\n");

/** Each list of a reading's quads, by its head, as N3.js's store extracts them, held once for each array of quads. */
const listsByQuads = new WeakMap<readonly Quad[], Record<string, Term[]>>();

/** Returns the items of the list whose head is `node`, as quads N3.js read state it through `rdf:first` and `rdf:rest`. N3.js
 *  extracts the quads' lists once for each array, so reading a list takes time in its length. */
export function listItems(quads: readonly Quad[], node: Term): Term[] {
	if (node.value === RDF.nil) return [];
	let lists = listsByQuads.get(quads);
	if (lists === undefined) {
		lists = new Store([...quads]).extractLists();
		listsByQuads.set(quads, lists);
	}
	const items = lists[node.value];
	if (items === undefined) throw new Error(`the reasoner's output refers to a list ${node.value} that its quads don't define. Check the rules that derive it.`);
	return items;
}

/** Returns the factory of a namespace's terms: each local name as its IRI. */
export const termIn =
	(namespace: string) =>
	(name: string): NamedNode =>
		namedNode(`${namespace}${name}`);

/** A time as an xsd:dateTime literal. */
export const dateTimeOf = (at: string): Literal => literal(at, namedNode(XSD.dateTime));

/** Returns quads as N3, each a triple N3.js writes. */
export const quadsText = (quads: readonly Quad[]): string => writer.quadsToString(writableQuads(quads));

/** A triple pattern of terms, with an IRI where a term is a vocabulary's or a variable's name after `?`. */
export const pattern = (
	subject: Quad_Subject | TN3Formula | TN3List | string,
	predicate: Quad_Predicate | string,
	object: Quad_Object | TN3Formula | TN3List | string,
): TN3Pattern => ({
	subject: typeof subject === "string" ? termNamed(subject) : subject,
	predicate: typeof predicate === "string" ? termNamed(predicate) : predicate,
	object: typeof object === "string" ? termNamed(object) : object,
});
/** A variable written `?name`, or else a named node. */
const termNamed = (name: string): NamedNode | Variable => (name.startsWith("?") ? DataFactory.variable(name.slice(1)) : namedNode(name));

/** Returns the quads of N3 text, read by N3.js's parser in N3 mode, which reads formulas and rules. */
export const quadsOf = (text: string): Quad[] => new Parser({ format: MEDIA_TYPE.n3 }).parse(text);

/** Returns a field's value as the term its definition states: a class a record states as the class's IRI, a string of a field whose values are IRIs as the named node of the
 *  IRI it expands to, a value of a JSON field as a JSON literal, and every other value as a literal, whatever its form. A string of
 *  an IRI field that doesn't expand to an absolute IRI is a literal: the record's JSON-LD doesn't state a triple for it, and a rule
 *  reads the value. */
function valueTerm(definition: TTermDefinition | TClassDefinition, value: unknown): NamedNode | Literal {
	if ("classes" in definition) return namedNode(classIriOf(definition.classes, String(value)));
	if (definition.kind === TERM_KIND.json) return jsonLiteral(value);
	const iri = definition.kind === TERM_KIND.literal || typeof value !== "string" ? undefined : valueIri(definition, value);
	return iri === undefined ? literalOf(value, definition.datatype) : namedNode(iri);
}

/** A field's or an edge's definition, which states its IRI and the kind of term its value is, with the types an edge reaches. A field doesn't reach a type. */
type TFieldTerm = { targets: readonly string[]; definition: TTermDefinition | TClassDefinition };
/** A type's terms as N3 states them: its label, its class, each field by its IRI, and each edge by its IRI. A key the type declares
 *  as both holds the field's literals beside the edge's references. The id field that a published context names a record by has no term, since the
 *  record's IRI states it. */
type TTypeTerms = { label: string; idField: string; classIri: NamedNode; fields: Map<string, TFieldTerm>; edges: Map<string, TFieldTerm> };

/** What a fact's term is read from: its type, its key and its object. */
type TKeyed = Pick<TFact, "namedGraph" | "predicate" | "object">;

/** The N3 terms of the records of the persisted types: each record as an individual of its type's class, and each of its
 *  facts as a triple whose predicate is the IRI its field or edge declares. An edge's value is the record it reaches. */
export type TRecordTerms = {
	/** A type's records and their facts as quads, each record stated a member of its class. */
	statements: (label: string, facts: readonly TFact[]) => Quad[];
	/** The class of each record the objects of `quads` name, once each: a record's IRI states its type, whether or not a store holds
	 *  the record. */
	objectClasses: (quads: readonly Quad[]) => Quad[];
	classIri: (label: string) => NamedNode;
	/** The key of the field or edge whose IRI is `predicate` in the type of the record `individual` names, or undefined where the type doesn't declare one. */
	keyOf: (individual: Term, predicate: Term) => string | undefined;
	/** The store's pattern of an individual and a field's IRI, as a read built-in names them. */
	patternOf: (subject: Term, predicate: Term) => Required<Pick<TFact, "subject" | "predicate" | "namedGraph">>;
	/** A fact's object as a term. */
	objectOf: (fact: TFact) => Quad_Object;
	/** The definition of a field whose IRI is `predicate` and whose values are a vocabulary's terms, where a type declares one. */
	vocabularyOf: (predicate: Term) => TTermDefinition | undefined;
	/** The address of the record an individual names. */
	addressOf: (individual: Term) => { persistedAs: string; id: string };
	/** The address of the record an individual names, and undefined where it doesn't name one, as a class or a query's term doesn't. */
	recordAt: (individual: Term) => { persistedAs: string; id: string } | undefined;
	/** The individual that is the record at an address, `Type:id`. */
	individualAt: (address: string) => NamedNode;
};

/** The refusal of an IRI that is no record's IRI of a persisted type. */
export const notRecordIriRefusal = (iri: string): string => `${iri} isn't the IRI of a record of a persisted type. Build a record's IRI with recordIri.`;

/** The refusal of a label that names no persisted type, which has no N3 terms. */
export const notPersistedTypeRefusal = (label: string): string => `${label} isn't a persisted type, so its records have no N3 terms. Use a type the steppers declare.`;

/** The refusal of a served context that binds no namespace for the records' prefix. */
export const noNamespaceRefusal = (prefix: string): string => `the served context has no namespace for the records' prefix ${prefix}. Pass the records to getJsonLdContext.`;

/** Returns the N3 terms of the records of the types a concern catalog states, under the served context, which binds the records'
 *  prefix. Each field's and edge's IRI, and the kind of term a field's value is, are those of `definitions`, the context's processed
 *  definitions, as a JSON-LD processor expands a record of the type. */
export function recordTerms(catalog: TConcernCatalog, context: Record<string, unknown>, records: TRecordNamespace, definitions: TTermDefinitions): TRecordTerms {
	const namespace = context[records.prefix];
	if (typeof namespace !== "string") throw new Error(noNamespaceRefusal(records.prefix));
	const types = new Map(
		Object.values(catalog.persisted).map((concern): [string, TTypeTerms] => {
			const { label, idField, properties, edges } = concern;
			const defined = definitions.get(label) ?? new Map<string, TTermDefinition>();
			const termOfKey = (key: string, targets: readonly string[]): [string, TFieldTerm][] => {
				const definition = statedDefinition(concern, defined, key);
				return definition === undefined ? [] : [[key, { targets, definition }]];
			};
			const fields = Object.keys(properties).flatMap((field) => termOfKey(field, []));
			const edgeTerms = Object.entries(edges).flatMap(([edge, { targets }]) => termOfKey(edge, targets));
			return [label, { label, idField, classIri: namedNode(iriIn(context, label)), fields: new Map(fields), edges: new Map(edgeTerms) }];
		}),
	);
	const vocabularies = new Map(
		[...types.values()].flatMap(({ fields }) =>
			[...fields.values()].flatMap(({ definition }) => (!("classes" in definition) && definition.kind === TERM_KIND.vocabulary ? [[definition.iri, definition] as const] : [])),
		),
	);
	const byLowerLabel = new Map([...types.keys()].map((label) => [label.toLowerCase(), label]));
	const typeOf = (label: string): TTypeTerms => {
		const held = types.get(label);
		if (held === undefined) throw new Error(notPersistedTypeRefusal(label));
		return held;
	};
	/** The IRI of a record of a persisted type: its record IRI, expanded through the context. */
	const individualOf = (label: string, id: string): NamedNode => namedNode(iriIn(context, recordIri(typeOf(label).label, id)));
	/** Returns the term of a fact's key: its edge where the fact's object is a reference or the type doesn't declare the key a field,
	 *  and its field otherwise, or undefined where the type declares neither. */
	const termOf = ({ namedGraph: label, predicate: key, object }: TKeyed): TFieldTerm | undefined => {
		const { fields, edges } = typeOf(label);
		return referencedName(object) !== undefined || !fields.has(key) ? edges.get(key) : fields.get(key);
	};
	const undeclared = ({ namedGraph: label, predicate: key }: TKeyed): Error =>
		new Error(`${label} doesn't declare the field ${key}, so its facts have no N3 predicate. Declare the field in the type's topology.`);
	/** Returns the predicate of a fact: its key's IRI, or the IRI of a vocabulary edge, such as a record's provenance, which a store states on a type that doesn't
	 *  declare it. */
	const predicateOf = (fact: TKeyed): NamedNode => {
		const held = termOf(fact);
		if (held !== undefined) return namedNode(held.definition.iri);
		if (referencedName(fact.object) !== undefined && isVocabularyEdge(fact.predicate)) return namedNode(iriIn(context, REL_CONTEXT[fact.predicate as TRel]));
		throw undeclared(fact);
	};
	const objectOf = (fact: TFact): Quad_Object => {
		const { namedGraph, predicate, object } = fact;
		// A reference names its record by its typed CURIE, of a type the loaded steppers may not declare.
		const referenced = referencedName(object);
		if (referenced !== undefined) return namedNode(iriIn(context, recordIri(referenced.label, referenced.id)));
		const held = termOf(fact);
		if (held === undefined) throw undeclared(fact);
		const { targets, definition } = held;
		// An open range reaches a record of any type or an IRI, so a value that isn't a typed reference is the IRI its definition reads it as.
		if (targets.length === 0 || edgeReach(targets, [...types.keys()]).open) return valueTerm(definition, object);
		if (targets.length > 1)
			throw new Error(
				`the edge ${predicate} of ${namedGraph} reaches ${targets.join(", ")}, so its value ${String(object)} doesn't name one record. Reference the record by its typed CURIE.`,
			);
		return individualOf(itemAt(targets, 0), String(object));
	};
	const recordAt = (individual: Term): { persistedAs: string; id: string } | undefined => {
		const iri = individual.value;
		const named = individual.termType === "NamedNode" ? recordOfAddress({ ...records, namespace }, iri) : undefined;
		const label = named === undefined ? undefined : byLowerLabel.get(named.lowerLabel);
		return named === undefined || label === undefined ? undefined : { persistedAs: label, id: named.id };
	};
	const addressOf = (individual: Term): { persistedAs: string; id: string } => {
		const address = recordAt(individual);
		if (address === undefined) throw new Error(notRecordIriRefusal(individual.value));
		return address;
	};
	const keyIn = (label: string, predicate: Term): string | undefined => {
		const { fields, edges } = typeOf(label);
		return [...fields, ...edges].find(([, { definition }]) => definition.iri === predicate.value)?.[0];
	};
	return {
		classIri: (label) => typeOf(label).classIri,
		statements: (label, facts) => {
			const { classIri, idField, fields } = typeOf(label);
			const typed = [...new Set(facts.map(({ subject }) => subject))].map((id) => DataFactory.quad(individualOf(label, id), namedNode(RDF.type), classIri));
			const stated = fields.has(idField) ? facts : facts.filter(({ predicate }) => predicate !== idField);
			return [...typed, ...stated.map((fact) => DataFactory.quad(individualOf(label, fact.subject), predicateOf({ ...fact, namedGraph: label }), objectOf(fact)))];
		},
		objectClasses: (quads) => {
			const labels = new Map(quads.flatMap(({ object }) => [recordAt(object)].flatMap((named) => (named === undefined ? [] : [[object.value, named.persistedAs] as const]))));
			return [...labels].map(([iri, label]) => DataFactory.quad(namedNode(iri), namedNode(RDF.type), typeOf(label).classIri));
		},
		keyOf: (individual, predicate) => keyIn(addressOf(individual).persistedAs, predicate),
		patternOf: (subject, predicate) => {
			const { persistedAs: label, id } = addressOf(subject);
			const key = keyIn(label, predicate);
			if (key === undefined) throw new Error(`${label} doesn't declare a field whose IRI is ${predicate.value}. Read a field the type declares.`);
			return { subject: id, predicate: key, namedGraph: label };
		},
		objectOf,
		vocabularyOf: (predicate) => vocabularies.get(predicate.value),
		addressOf,
		recordAt,
		individualAt: (address) => {
			const colon = address.indexOf(":");
			if (colon <= 0) throw new Error(`${address} isn't a record's address. Write it as Type:id.`);
			return individualOf(address.slice(0, colon), address.slice(colon + 1));
		},
	};
}
