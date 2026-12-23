/**
 * Writes a class expression as the N3 rules that derive its members, and as the facts of a member that stands for any member of
 * it, which a subsumption reads. Core reads the expression and resolves its names; a literal is an N3 literal, a datatype
 * restriction's facets are the N3 built-ins that compare a value, and a nominal's members are the individuals it lists and each
 * individual entailed owl:sameAs one of them.
 */
import { DataFactory } from "n3";
import type { Literal, NamedNode, Quad_Object, Quad_Subject } from "@rdfjs/types";
import { MATH, NAMESPACE, OWL, RDF, STRING } from "@haibun/core/lib/domains/vocabularies.js";
import {
	DATATYPE,
	FACET,
	XSD_PREFIX,
	type TClassExpression,
	type TDataRange,
	type TFacet,
	type TLiteral,
	type TRestricted,
} from "@haibun/core/lib/records/domains/class-expression.js";
import { REFUSAL_CAUSE, RefusalError, REMEDY } from "@haibun/core/lib/domains/refusal.js";
import { valueIri, type TTermDefinition } from "@haibun/core/lib/records/derivations/term-definitions.js";
import { pattern, patternText, ruleText, type TN3Pattern } from "./n3.js";

/** The rules that derive an expression's members, the query of its members, and the query of one individual's membership. */
type TExpressionRules = { rules: string; query: string; membership: (individual: NamedNode) => string };
/** The IRIs of an expression's names: a class's, a property's and an individual's by its address, and the definition of a property
 *  whose values are a vocabulary's terms, which a record states as IRIs. */
export type TExpressionIris = {
	classIri: (name: string) => NamedNode;
	propertyIri: (name: string) => NamedNode;
	individualIri: (address: string) => NamedNode;
	vocabularyOf: (property: NamedNode) => TTermDefinition | undefined;
};

/** The issues of a restriction over a property whose values are a vocabulary's terms. */
const VOCABULARY_ISSUE = {
	facet: "a facet compares text, but the property's values are terms of a vocabulary",
	term: "the value isn't a term of the property's vocabulary",
} as const;

/** Returns the refusal of a restriction over the vocabulary property `property`, whose remedy is an edit of the expression. */
const vocabularyRefusal = (property: string, issue: string, said: string): RefusalError =>
	new RefusalError({ cause: REFUSAL_CAUSE.invalid, field: property, issue }, { do: REMEDY.edit, field: property }, said);

/** Returns the value a restriction states of a property as the term a record states: a string of a property whose values are a
 *  vocabulary's terms as the term's IRI, as the property's definition expands it, and any other literal as an N3 literal. Throws the
 *  refusal of a string that doesn't name a term of the vocabulary. */
function statedValue({ property }: TRestricted, literal: TLiteral, iris: TExpressionIris): NamedNode | Literal {
	const definition = literal.datatype === undefined ? iris.vocabularyOf(iris.propertyIri(property)) : undefined;
	if (definition === undefined) return n3Literal(literal);
	const iri = valueIri(definition, literal.lexical);
	if (iri === undefined)
		throw vocabularyRefusal(
			property,
			VOCABULARY_ISSUE.term,
			`the class expression has ${property} value "${literal.lexical}", which isn't a term of the property's vocabulary. Use a term of the vocabulary.`,
		);
	return DataFactory.namedNode(iri);
}

/** Throws the refusal of a datatype restriction over a property whose values are a vocabulary's terms: a facet compares text, and a
 *  record states such a value as an IRI, so the restriction wouldn't have a member. */
function assertTextRange({ property }: TRestricted, iris: TExpressionIris): void {
	if (iris.vocabularyOf(iris.propertyIri(property)) !== undefined)
		throw vocabularyRefusal(
			property,
			VOCABULARY_ISSUE.facet,
			`the class expression restricts ${property} with a datatype's facets, but the property's values are terms of a vocabulary, not text. Give a term with \`${property} value "<term>"\`.`,
		);
}

/** The comparison built-ins of a facet: a number compares as a number, and a time or a date as its lexical form, which orders as
 *  time does in the UTC form a record states. */
const COMPARISON: Record<Exclude<TFacet, typeof FACET.pattern>, { math: string; string: string }> = {
	[FACET.atLeast]: { math: MATH.notLessThan, string: STRING.notLessThan },
	[FACET.above]: { math: MATH.greaterThan, string: STRING.greaterThan },
	[FACET.atMost]: { math: MATH.notGreaterThan, string: STRING.notGreaterThan },
	[FACET.below]: { math: MATH.lessThan, string: STRING.lessThan },
};
const NUMERIC: ReadonlySet<string> = new Set([DATATYPE.integer, DATATYPE.decimal]);

/** A literal as an N3 term, with its datatype's IRI where it isn't a string. */
const n3Literal = ({ lexical, datatype }: TLiteral): Literal =>
	datatype === undefined ? DataFactory.literal(lexical) : DataFactory.literal(lexical, DataFactory.namedNode(`${NAMESPACE.xsd}${datatype.slice(XSD_PREFIX.length)}`));

/** The N3 condition a facet states of a value: a comparison with its literal, or a string's pattern. */
function facetCondition(value: Quad_Subject, datatype: string, { facet, literal }: TDataRange["facets"][number]): TN3Pattern {
	if (facet === FACET.pattern) return pattern(value, STRING.matches, DataFactory.literal(literal.lexical));
	const numeric = NUMERIC.has(datatype);
	return pattern(value, numeric ? COMPARISON[facet].math : COMPARISON[facet].string, numeric ? n3Literal(literal) : DataFactory.literal(literal.lexical));
}

const member = (subject: Quad_Subject, cls: NamedNode): TN3Pattern => pattern(subject, RDF.type, cls);
const sameAs = (subject: Quad_Subject, individual: NamedNode): TN3Pattern => pattern(subject, OWL.sameAs, individual);
/** A restriction's fact between a member and the value it reaches, in the property's direction. */
const restricted = ({ property, inverse }: TRestricted, iris: TExpressionIris, subject: Quad_Subject, object: Quad_Object): TN3Pattern =>
	inverse ? pattern(object as Quad_Subject, iris.propertyIri(property), subject) : pattern(subject, iris.propertyIri(property), object);
const [X, Y, V] = [DataFactory.variable("x"), DataFactory.variable("y"), DataFactory.variable("v")];

/** Returns the N3 rules that derive an expression's members as members of a class in `namespace`, with each name's IRI from `iris`. */
export function expressionRules(expression: TClassExpression, namespace: string, iris: TExpressionIris): TExpressionRules {
	const rules: string[] = [];
	let count = 0;
	const classOf = (part: TClassExpression): NamedNode => {
		if ("named" in part) return iris.classIri(part.named);
		count += 1;
		const cls = DataFactory.namedNode(`${namespace}e${count}`);
		const derive = (body: TN3Pattern[]) => rules.push(ruleText(body, [member(X, cls)]));
		if ("or" in part) for (const alternative of part.or) derive([member(X, classOf(alternative))]);
		else if ("oneOf" in part)
			for (const individual of part.oneOf.map(iris.individualIri)) {
				rules.push(patternText(member(individual, cls)));
				derive([sameAs(X, individual)]);
			}
		else if ("and" in part) derive(part.and.map((each) => member(X, classOf(each))));
		else if ("some" in part) derive([restricted(part, iris, X, Y), member(Y, classOf(part.some))]);
		else if ("range" in part) {
			assertTextRange(part, iris);
			derive([restricted(part, iris, X, V), ...part.range.facets.map((facet) => facetCondition(V, part.range.datatype, facet))]);
		} else derive([restricted(part, iris, X, "literal" in part ? statedValue(part, part.literal, iris) : iris.individualIri(part.value))]);
		return cls;
	};
	const queried = classOf(expression);
	const queryOf = (subject: Quad_Subject) => ruleText([member(subject, queried)], [member(subject, queried)]);
	return { rules: rules.join("\n"), query: queryOf(X), membership: queryOf };
}

/** The most alternatives an expression has where a member of each is supposed. C-DECISION: each alternative runs a session of the
 *  reasoner, so an expression with more is refused before any alternative is built. */
export const ALTERNATIVES_MOST = 64;
/** The refusal of an expression with more alternatives than `ALTERNATIVES_MOST`. */
export const alternativesRefusal = (): string =>
	`the class expression has more than ${ALTERNATIVES_MOST} alternatives, counting each combination of the alternatives it joins with \`and\`. State fewer alternatives, or ask about each separately.`;

/** Returns how many alternatives an expression has: those of its parts added over a union, and multiplied over a conjunction. */
function alternativesOf(part: TClassExpression): number {
	if ("or" in part) return part.or.reduce((sum, alternative) => sum + alternativesOf(alternative), 0);
	if ("oneOf" in part) return part.oneOf.length;
	if ("and" in part) return part.and.reduce((product, each) => product * alternativesOf(each), 1);
	return "some" in part ? alternativesOf(part.some) : 1;
}

/** Returns, for each alternative of an expression, the facts of a member that stands for any member of that alternative: the
 *  individual `subject`, with a fresh individual in `namespace` for each value an existential reaches. A datatype restriction
 *  states the value's fact and not its facets. A facet doesn't entail a class under the rules of OWL 2 RL, so a supposed member
 *  without it entails a membership or a contradiction only where every member of the restriction entails it. An expression
 *  subsumes another where each alternative's member is a member of the other. Throws the refusal of an expression with more
 *  alternatives than `ALTERNATIVES_MOST`. */
export function frozenMembers(expression: TClassExpression, subject: NamedNode, namespace: string, iris: TExpressionIris): TN3Pattern[][] {
	if (alternativesOf(expression) > ALTERNATIVES_MOST)
		throw new RefusalError({ cause: REFUSAL_CAUSE.invalid, field: "expression", issue: "too many alternatives" }, { do: REMEDY.edit, field: "expression" }, alternativesRefusal());
	let count = 0;
	const factsOf = (part: TClassExpression, of: NamedNode): TN3Pattern[][] => {
		if ("named" in part) return [[member(of, iris.classIri(part.named))]];
		if ("or" in part) return part.or.flatMap((alternative) => factsOf(alternative, of));
		if ("oneOf" in part) return part.oneOf.map((individual) => [sameAs(of, iris.individualIri(individual))]);
		if ("and" in part) return part.and.reduce<TN3Pattern[][]>((joined, each) => joined.flatMap((facts) => factsOf(each, of).map((more) => [...facts, ...more])), [[]]);
		if ("value" in part) return [[restricted(part, iris, of, iris.individualIri(part.value))]];
		if ("literal" in part) return [[restricted(part, iris, of, statedValue(part, part.literal, iris))]];
		count += 1;
		const reached = DataFactory.namedNode(`${namespace}v${count}`);
		if ("range" in part) {
			assertTextRange(part, iris);
			return [[restricted(part, iris, of, reached)]];
		}
		return factsOf(part.some, reached).map((facts) => [restricted(part, iris, of, reached), ...facts]);
	};
	return factsOf(expression, subject);
}
