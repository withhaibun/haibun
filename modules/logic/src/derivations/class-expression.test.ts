/**
 * A class expression's rules: one class per part in the rules that derive its members, a literal as an N3 literal, a datatype
 * restriction's facets as the built-ins that compare a value, a nominal's individuals and each individual the same as one, and a member that stands for any member of each alternative.
 */
import { describe, expect, it } from "vitest";
import { DataFactory } from "n3";
import type { NamedNode } from "@rdfjs/types";
import { REFUSAL_CAUSE, RefusalError, REMEDY } from "@haibun/core/lib/domains/refusal.js";
import { LOG, MATH, NAMESPACE, OWL, RDF, STRING } from "@haibun/core/lib/domains/vocabularies.js";
import { TERM_KIND, type TTermDefinition } from "@haibun/core/lib/records/derivations/term-definitions.js";
import { parseClassExpression } from "@haibun/core/lib/records/derivations/class-expression.js";
import { patternText } from "./n3.js";
import { ALTERNATIVES_MOST, alternativesRefusal, expressionRules, frozenMembers } from "./class-expression.js";

/** The definition of `outcome`, whose values are EARL's terms. */
const OUTCOME: TTermDefinition = { iri: "urn:p:outcome", kind: TERM_KIND.vocabulary, scope: { terms: new Map(), prefixes: new Map(), vocab: NAMESPACE.earl } };
const IRIS = {
	classIri: (name: string) => DataFactory.namedNode(`urn:c:${name}`),
	propertyIri: (name: string) => DataFactory.namedNode(`urn:p:${name}`),
	individualIri: (address: string) => DataFactory.namedNode(`urn:i:${address}`),
	vocabularyOf: (property: NamedNode) => (property.value === "urn:p:outcome" ? OUTCOME : undefined),
};
const IMPLIES = `<${LOG.implies}>`;
const TYPE = `<${RDF.type}>`;
const rulesOf = (text: string): string => expressionRules(parseClassExpression(text), "urn:q#", IRIS).rules;

describe("expressionRules", () => {
	it("derives a named class's members by its own class, and each other part by a class of the query", () => {
		expect(expressionRules({ named: "Note" }, "urn:q#", IRIS).rules).toBe("");
		const { rules, query } = expressionRules(parseClassExpression("Note and isPartOf some Step"), "urn:q#", IRIS);
		expect(rules.split("\n")).toEqual([
			`{ ?x <urn:p:isPartOf> ?y . ?y ${TYPE} <urn:c:Step> . } ${IMPLIES} { ?x ${TYPE} <urn:q#e2> . } .`,
			`{ ?x ${TYPE} <urn:c:Note> . ?x ${TYPE} <urn:q#e2> . } ${IMPLIES} { ?x ${TYPE} <urn:q#e1> . } .`,
		]);
		expect(query).toBe(`{ ?x ${TYPE} <urn:q#e1> . } ${IMPLIES} { ?x ${TYPE} <urn:q#e1> . } .`);
	});

	it("states a literal as an N3 literal, and a datatype restriction's facets as the built-ins that compare its value", () => {
		expect(rulesOf('folder value "Drafts"')).toBe(`{ ?x <urn:p:folder> "Drafts" . } ${IMPLIES} { ?x ${TYPE} <urn:q#e1> . } .`);
		expect(rulesOf('dateSent some xsd:dateTime[>= "2026-01-01T00:00:00Z", < "2026-02-01T00:00:00Z"]')).toBe(
			`{ ?x <urn:p:dateSent> ?v . ?v <${STRING.notLessThan}> "2026-01-01T00:00:00Z" . ?v <${STRING.lessThan}> "2026-02-01T00:00:00Z" . } ${IMPLIES} { ?x ${TYPE} <urn:q#e1> . } .`,
		);
		expect(rulesOf("count some xsd:integer[> 3]")).toContain(`?v <${MATH.greaterThan}> 3 .`);
		expect(rulesOf('subject some xsd:string[pattern "invoice"]')).toContain(`?v <${STRING.matches}> "invoice" .`);
	});

	it("states a nominal's individual its member, and each individual owl:sameAs it a member, and queries one individual's membership", () => {
		const { rules, membership } = expressionRules(parseClassExpression("{Person:p1}"), "urn:q#", IRIS);
		expect(rules.split("\n")).toEqual([`<urn:i:Person:p1> ${TYPE} <urn:q#e1> .`, `{ ?x <${OWL.sameAs}> <urn:i:Person:p1> . } ${IMPLIES} { ?x ${TYPE} <urn:q#e1> . } .`]);
		expect(membership(DataFactory.namedNode("urn:i:Person:p2"))).toBe(`{ <urn:i:Person:p2> ${TYPE} <urn:q#e1> . } ${IMPLIES} { <urn:i:Person:p2> ${TYPE} <urn:q#e1> . } .`);
	});
});

describe("an expression's member", () => {
	it("refuses an expression whose combinations of alternatives are more than the most, before it builds one", () => {
		const union = (count: number) => `(${Array.from({ length: count }, (_, at) => `Type${at}`).join(" or ")})`;
		const supposed = (text: string) => frozenMembers(parseClassExpression(text), DataFactory.namedNode("urn:m"), "urn:q#", IRIS);
		expect(supposed(union(ALTERNATIVES_MOST))).toHaveLength(ALTERNATIVES_MOST);
		expect(() => supposed(union(ALTERNATIVES_MOST + 1))).toThrow(alternativesRefusal());
		expect(() => supposed(Array.from({ length: 40 }, () => union(4)).join(" and "))).toThrow(alternativesRefusal());
	});

	it("states a member that stands for any member of each alternative, with a fresh individual for each value an existential or a datatype restriction reaches", () => {
		const expression = parseClassExpression('Note and (isPartOf some Step or isPartOf value Step:s2 or title value "x")');
		expect(frozenMembers(expression, DataFactory.namedNode("urn:m"), "urn:q#", IRIS).map((facts) => facts.map(patternText))).toEqual([
			[`<urn:m> ${TYPE} <urn:c:Note> .`, "<urn:m> <urn:p:isPartOf> <urn:q#v1> .", `<urn:q#v1> ${TYPE} <urn:c:Step> .`],
			[`<urn:m> ${TYPE} <urn:c:Note> .`, "<urn:m> <urn:p:isPartOf> <urn:i:Step:s2> ."],
			[`<urn:m> ${TYPE} <urn:c:Note> .`, '<urn:m> <urn:p:title> "x" .'],
		]);
		expect(frozenMembers(parseClassExpression("{Step:s1, Step:s2}"), DataFactory.namedNode("urn:m"), "urn:q#", IRIS).map((facts) => facts.map(patternText))).toEqual([
			[`<urn:m> <${OWL.sameAs}> <urn:i:Step:s1> .`],
			[`<urn:m> <${OWL.sameAs}> <urn:i:Step:s2> .`],
		]);
		expect(frozenMembers(parseClassExpression("count some xsd:integer[> 3]"), DataFactory.namedNode("urn:m"), "urn:q#", IRIS).map((facts) => facts.map(patternText))).toEqual([
			["<urn:m> <urn:p:count> <urn:q#v1> ."],
		]);
	});
});

describe("a restriction over a property whose values are a vocabulary's terms", () => {
	it("states a value as the term's IRI, as a record states it, in the rules and in a member that stands for any member", () => {
		expect(rulesOf('outcome value "passed"')).toContain(`?x <urn:p:outcome> <${NAMESPACE.earl}passed> .`);
		expect(rulesOf('subject value "passed"'), "a value of a text property is a literal").toContain('?x <urn:p:subject> "passed" .');
		const frozen = frozenMembers(parseClassExpression('outcome value "passed"'), DataFactory.namedNode("urn:i:a"), "urn:q#", IRIS);
		expect(frozen.flat().map(patternText)).toEqual([`<urn:i:a> <urn:p:outcome> <${NAMESPACE.earl}passed> .`]);
	});

	it("refuses a value that doesn't name a term, and a datatype's facets, each with the edit that remedies it", () => {
		const refusalOf = (text: string): unknown => {
			try {
				return rulesOf(text);
			} catch (refused) {
				return refused instanceof RefusalError ? { refused: refused.refused, remedy: refused.remedy } : refused;
			}
		};
		const remedy = { do: REMEDY.edit, field: "outcome" };
		expect(refusalOf('outcome value "not a term"')).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "outcome" }, remedy });
		expect(refusalOf('outcome some xsd:string[pattern "pass"]')).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "outcome" }, remedy });
	});
});
