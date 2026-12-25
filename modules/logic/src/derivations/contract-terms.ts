/**
 * The terms of a call's check against its step's contract. A statement asserts the list of its arguments related to true by its
 * relation's predicate; in a call's check each argument is the call's value of it: a parameter's value, the products, the
 * principal, a field, or the record a derivation names by the call's values of its arguments. A node that states a record's type and
 * id, or a reference to a record by its typed CURIE, is that record's IRI. The call's facts state each record a node of the call states
 * and each record the check read, as the records' terms state them: each field under the IRI its type declares, so a relation's
 * rules and the ontology's axioms read one vocabulary. The query selects each relation's triples.
 */
import { DataFactory } from "n3";
import type { NamedNode, Quad, Term } from "@rdfjs/types";
import { LOG, N3_BUILT_INS, RDF } from "@haibun/core/lib/domains/vocabularies.js";
import { curieOf, NODE_KEY, recordOfCurie, referenceTo, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { declaredFieldIri } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import {
	ACTUALITY_PRINCIPAL,
	FIELD_NAMESPACE,
	RELATION_NAMESPACE,
	type TContractArgument,
	type TContractCall,
	type TDerived,
	type TField,
	type TRelation,
	type TStatement,
} from "@haibun/core/lib/steps/domains/contract.js";
import type { TNamedRecord } from "../pipelines/reads.js";
import { persistedDomainOf } from "@haibun/core/lib/domains/domains.js";
import type { TFact } from "../domains/logic.js";
import { isAbsoluteIri } from "@haibun/core/lib/domains/iri.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { listItems, literalOf, pattern, quadsOf, quadsText, ruleText, type TN3List, type TN3Part, type TN3Pattern, type TRecordTerms } from "./n3.js";

const { namedNode } = DataFactory;

/** The refusal of a statement that refers to the products of a call that has none yet. */
export const STATEMENT_REFERS_TO_PRODUCTS = "a contract's statement refers to the products, which a call has only after its action returns. Put the statement in `states`";

/** A value of a call as a part of a statement: a term, or a list of a value that is a list. */
type TCallTerm = Term | TN3List;

/** The predicate a relation's triples state. */
export const relationPredicate = ({ name }: Pick<TRelation, "name">): NamedNode => namedNode(`${RELATION_NAMESPACE}${name}`);

/** Returns the record a value refers to by its typed CURIE, where it is a reference. */
const referenceOf = (value: unknown): TRecordName | undefined =>
	typeof value === "object" && value !== null && NODE_KEY.id in value ? recordOfCurie((value as Record<string, unknown>)[NODE_KEY.id]) : undefined;

/** Returns the IRI of the record a name names. */
export type TIndividualOf = (name: TRecordName) => NamedNode;

/** Returns the record a node of a call states by its type and id, where the value is such a node. */
function statedName(value: unknown): TRecordName | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value) || referenceOf(value) !== undefined) return undefined;
	const { [NODE_KEY.type]: label, id } = value as Record<string, unknown>;
	if (typeof id !== "string") return undefined;
	if (typeof label !== "string")
		throw new Error(
			`a call's value refers to the record ${id} without its type, so the record's IRI can't be built for the check. Declare the value's domain as a stored type, or reference the record by its typed CURIE`,
		);
	return { label, id };
}

/** Returns the record a value of a call names: a node that states it, or a reference. */
const namedBy = (value: unknown): TRecordName | undefined => referenceOf(value) ?? statedName(value);

/** Returns a value of a call as a term: a record by its IRI, a list by its items, and every other value as a literal, whatever its
 *  form, since a parameter's or a product's value that isn't a record is text, a number, a boolean or a time. */
function callTermOf(value: unknown, individualOf: TIndividualOf): TCallTerm {
	const named = namedBy(value);
	if (named !== undefined) return individualOf(named);
	if (Array.isArray(value)) return { list: value.map((item) => callTermOf(item, individualOf)) };
	return literalOf(value);
}

/** Returns the principal a call states. Throws where the call doesn't state one. */
function principalOf(call: TContractCall): string {
	if (call.principal === undefined) throw new Error("a contract's statement refers to the principal, but this call was made by actuality itself, which has no principal");
	return call.principal;
}

/** Returns a value of a call that is an IRI by declaration as a named node, so a rule compares it with a field whose values are
 *  IRIs. A principal and a parameter the step declares in the link domain hold an IRI. Throws where the value isn't an absolute IRI. */
function iriTerm(value: unknown, what: string): NamedNode {
	if (typeof value !== "string" || !isAbsoluteIri(value))
		throw new Error(`a call's ${what} ${JSON.stringify(value)} isn't an absolute IRI, so the check has no term for it. Give it as an absolute IRI.`);
	return namedNode(value);
}

/** Returns the term of the party a call acts as: the IRI of the key the caller proved, which a rule compares with a field whose values
 *  are IRIs, such as a grant's controller, or, `asRecord`, the Principal record the IRI names, which a rule compares with an edge to a
 *  Principal, such as a capability's controller. Actuality acting as itself is `ACTUALITY_PRINCIPAL`, which a rule states by its IRI. */
const principalTerm = (principal: NamedNode, asRecord: boolean, individualOf: TIndividualOf): NamedNode =>
	!asRecord || principal.value === ACTUALITY_PRINCIPAL ? principal : individualOf({ label: PRINCIPAL_LABEL, id: principal.value });

/** Returns the value of a derived argument from the derivation and the call's values of its arguments. In a dispatch check it is the
 *  reference to the record whose id the derivation returns. */
export type TDerive = (derived: TDerived, values: readonly string[]) => unknown;
const derivedRecord: TDerive = ({ persistedAs, derivation }, values) => referenceTo(persistedAs, derivation(...values));

/** Returns the call's value of an argument: the parameter's value, the products, the principal, or the derived record's value
 *  `derive` returns. Throws where the call doesn't state the value, or the argument is a field. */
function argumentValueOf(call: TContractCall, argument: TContractArgument, derive: TDerive): unknown {
	if ("parameter" in argument) {
		if (!(argument.parameter in call.parameters)) throw new Error(`a contract's statement refers to {${argument.parameter}}, which isn't among the call's parameters`);
		return call.parameters[argument.parameter];
	}
	if ("products" in argument) {
		if (call.products === undefined) throw new Error(STATEMENT_REFERS_TO_PRODUCTS);
		return call.products;
	}
	if ("principal" in argument) return principalOf(call);
	if (!("derived" in argument))
		throw new Error(`a derivation was given the field ${argument.persistedAs}.${argument.key} as an argument, and a derivation takes only values of the call`);
	const values = argument.derived.args.map((inner) => argumentValueOf(call, inner, derive));
	const text = values.filter((value) => typeof value === "string");
	if (text.length !== values.length) throw new Error(`the derivation ${argument.derived.derivation.name} was given a value that isn't text, and a derivation takes only text`);
	return derive(argument.derived, text);
}

/** Returns the term of a statement's argument in a call: the field's IRI, the IRI of the principal or of a link parameter, or the term of
 *  the call's value of it. */
function argumentTermOf(call: TContractCall, argument: TContractArgument, derive: TDerive, individualOf: TIndividualOf): TCallTerm {
	if ("key" in argument) return namedNode(`${FIELD_NAMESPACE}${argument.persistedAs}.${argument.key}`);
	const value = argumentValueOf(call, argument, derive);
	if ("principal" in argument) return principalTerm(iriTerm(value, "principal"), argument.asRecord === true, individualOf);
	return "parameter" in argument && call.links?.includes(argument.parameter) ? iriTerm(value, `parameter {${argument.parameter}}`) : callTermOf(value, individualOf);
}

/** Returns the triple a statement asserts in a call, each derived argument's value as `derive` returns it, and each record as
 *  `individualOf` names it. */
export const statementTriple = (call: TContractCall, { relation, args }: TStatement, derive: TDerive, individualOf: TIndividualOf): TN3Pattern =>
	pattern({ list: args.map((argument) => argumentTermOf(call, argument, derive, individualOf)) }, relationPredicate(relation), literalOf(true));
/** Returns the triple a statement asserts in a dispatch check, each derived argument the reference to its record, and each record
 *  its IRI in `terms`. */
export const callTriple = (call: TContractCall, statement: TStatement, terms: TRecordTerms): TN3Pattern =>
	statementTriple(call, statement, derivedRecord, (name) => terms.individualAt(curieOf(name)));

/** Returns the records a call's values and the derived arguments of `statements` refer to by their typed CURIEs, which its check reads. */
export function referencedRecords(call: TContractCall, statements: readonly TStatement[]): TRecordName[] {
	const derived = statements.flatMap(({ args }) => args.flatMap((argument) => ("derived" in argument ? [argumentValueOf(call, argument, derivedRecord)] : [])));
	const values = [...Object.values(call.parameters), ...(call.products === undefined ? [] : [call.products]), ...derived];
	return values.flatMap((value) => {
		const named = referenceOf(value);
		return named === undefined ? [] : [named];
	});
}

/** Returns the records that a statement names by a reference in the call. A record whose id a derivation returns isn't among them. */
// C-DECISION: a derived record's id is computed from the call's values and can't be mistyped, so its absence is a fact a contract reads, such as a
// grant that wasn't made.
export const statedRecords = (call: TContractCall, { args }: TStatement): TRecordName[] =>
	args.flatMap((argument) => ("derived" in argument ? [] : [referenceOf(argumentValueOf(call, argument, derivedRecord)) ?? []].flat()));

/** Returns the facts of a record's fields, a list field as one fact of each item. An `@` key, the id, and a field that isn't
 *  stated, or that holds a value other than a reference or a time, don't state a fact. */
const factsOf = ({ label, id }: TRecordName, fields: Readonly<Record<string, unknown>>): TFact[] =>
	Object.entries(fields).flatMap(([key, held]) =>
		(Array.isArray(held) ? held : [held]).flatMap((object: unknown): TFact[] =>
			key === "id" ||
			key.startsWith("@") ||
			object === undefined ||
			object === null ||
			(typeof object === "object" && !(object instanceof Date) && referenceOf(object) === undefined)
				? []
				: [{ subject: id, predicate: key, object, namedGraph: label }],
		),
	);

/** Returns the facts of a call as `terms` states them: each record a node of the call states, and each record `read` holds. */
export function callFacts(call: TContractCall, read: readonly TNamedRecord[], terms: TRecordTerms): string {
	const values = [...Object.values(call.parameters), ...(call.products === undefined ? [] : [call.products])];
	const stated = values.flatMap((value): TNamedRecord[] => {
		const name = statedName(value);
		return name === undefined ? [] : [{ name, fields: value as Record<string, unknown> }];
	});
	return quadsText([...stated, ...read].flatMap(({ name, fields }) => terms.statements(name.label, factsOf(name, fields))));
}

/** The IRI a field states as a fact: the IRI its type declares for it. Throws where the steppers don't declare the type. */
export function fieldPredicate(domains: Record<string, TRegisteredDomain>, { persistedAs, key }: TField): string {
	const domain = persistedDomainOf(domains, persistedAs);
	if (domain === undefined) throw new Error(`a contract refers to the field ${persistedAs}.${key}, but none of the loaded steppers declares the type ${persistedAs}`);
	return declaredFieldIri(domain.topology, key);
}

/** The predicates that state a list's structure, as a rule states the list of a relation's arguments, which a record doesn't state. */
const LIST_STRUCTURE: ReadonlySet<string> = new Set([RDF.first, RDF.rest]);
/** Whether a premise of a rule reads a record's field: it isn't a built-in or a list's structure. */
const readsField = (predicate: string): boolean => !predicate.startsWith(N3_BUILT_INS) && !LIST_STRUCTURE.has(predicate);

/** Returns the fields each relation's rules read, by their IRIs, with those of each relation its rules read. */
export function relationReads(relations: readonly TRelation[]): Map<string, ReadonlySet<string>> {
	const direct = new Map(
		relations.map((relation) => {
			const quads = quadsOf(relation.rules);
			const conclusions = new Set(quads.filter(({ predicate }) => predicate.value === LOG.implies).map(({ object }) => object.value));
			const premises = quads.filter(({ graph }) => graph.termType !== "DefaultGraph" && !conclusions.has(graph.value)).map(({ predicate }) => predicate.value);
			return [relationPredicate(relation).value, premises] as const;
		}),
	);
	const readsOf = (predicate: string, seen: ReadonlySet<string>): string[] => {
		const premises = direct.get(predicate);
		if (premises === undefined || seen.has(predicate)) return [];
		const within = new Set([...seen, predicate]);
		return premises.flatMap((read) => (read.startsWith(RELATION_NAMESPACE) ? readsOf(read, within) : readsField(read) ? [read] : []));
	};
	return new Map(relations.map(({ name }) => [name, new Set(readsOf(relationPredicate({ name }).value, new Set()))]));
}

/** Returns the query that selects each triple of each relation. */
export const relationsQuery = (relations: readonly TRelation[]): string =>
	relations.map((relation) => ruleText([pattern("?arguments", relationPredicate(relation), "?holds")], [pattern("?arguments", relationPredicate(relation), "?holds")])).join("\n");

/** Returns a part of a triple as the key a comparison reads: a term by its type and value, a list by its items. A list the quads
 *  state through `rdf:first` and `rdf:rest` reads as its items. */
function partKey(part: TN3Part, quads: readonly Quad[]): string {
	if ("formula" in part) throw new Error("a relation's triple has a formula as an argument, and a statement's argument must be a term or a list");
	if ("list" in part) return `(${part.list.map((item) => partKey(item, quads)).join(" ")})`;
	if (part.termType === "BlankNode" || (part.termType === "NamedNode" && part.value === RDF.nil))
		return `(${listItems(quads, part)
			.map((item) => partKey(item, quads))
			.join(" ")})`;
	return `${part.termType} ${part.value}`;
}

/** Returns the key of a relation's triple: its predicate, and its arguments' list. */
export const tripleKey = (subject: TN3Part, predicate: Term, quads: readonly Quad[]): string => `${predicate.value} ${partKey(subject, quads)}`;
