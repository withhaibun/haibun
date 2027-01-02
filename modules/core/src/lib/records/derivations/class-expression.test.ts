/**
 * A class expression's parts: named classes, `and`, `or`, `some` and `value` with parentheses, literals, datatype restrictions
 * with OWL 2's facets, a nominal of individuals, a property resolved to a field of the expression's class or to a relation, the refusal of a mix of `and`
 * and `or` without parentheses, and its DL notation and plain-English reading.
 */
import { describe, expect, it } from "vitest";
import {
	CLASS_EXPRESSION_MOST,
	longExpressionRefusal,
	classExpressionRefusal,
	dlOf,
	EXPRESSION_FAULT,
	functionalOf,
	nameRefusal,
	namesOf,
	parseClassExpression,
	patternFacetFault,
	refusedConstructRefusal,
	readingOf,
	resolvedExpression,
	unknownDatatypeFault,
	type TVocabulary,
} from "./class-expression.js";
import { PROV_ENTITY, XSD_DATE_TIME, XSD_STRING } from "../../domains/vocabularies.js";

describe("parseClassExpression", () => {
	it("refuses an expression longer than the most characters", () => {
		const long = "a".repeat(CLASS_EXPRESSION_MOST);
		expect(parseClassExpression(long)).toEqual({ named: long });
		expect(() => parseClassExpression(`${long}a`)).toThrow(longExpressionRefusal(CLASS_EXPRESSION_MOST + 1));
	});

	it("reads a named class, a conjunction, a disjunction, an existential and a value", () => {
		expect(parseClassExpression("Note")).toEqual({ named: "Note" });
		expect(parseClassExpression("Note and prov:Entity")).toEqual({ and: [{ named: "Note" }, { named: PROV_ENTITY }] });
		expect(parseClassExpression("Note or Step")).toEqual({ or: [{ named: "Note" }, { named: "Step" }] });
		expect(parseClassExpression("isPartOf some (Step or Note)")).toEqual({ property: "isPartOf", inverse: false, some: { or: [{ named: "Step" }, { named: "Note" }] } });
		expect(parseClassExpression("isPartOf value Step:s2")).toEqual({ property: "isPartOf", inverse: false, value: "Step:s2" });
		expect(parseClassExpression("inverse isPartOf some Note")).toEqual({ property: "isPartOf", inverse: true, some: { named: "Note" } });
	});

	it("reads a literal, typed or a string, and a datatype restriction with OWL 2's facets", () => {
		expect(parseClassExpression('Email and folder value "In box"')).toEqual({ and: [{ named: "Email" }, { property: "folder", inverse: false, literal: { lexical: "In box" } }] });
		expect(parseClassExpression('dateSent value "2026-01-01T00:00:00Z"^^xsd:dateTime')).toEqual({
			property: "dateSent",
			inverse: false,
			literal: { lexical: "2026-01-01T00:00:00Z", datatype: XSD_DATE_TIME },
		});
		expect(parseClassExpression('dateSent some xsd:dateTime[>= "2026-01-01", < "2026-02-01"]')).toEqual({
			property: "dateSent",
			inverse: false,
			range: {
				datatype: XSD_DATE_TIME,
				facets: [
					{ facet: ">=", literal: { lexical: "2026-01-01" } },
					{ facet: "<", literal: { lexical: "2026-02-01" } },
				],
			},
		});
		expect(parseClassExpression('subject some xsd:string[pattern "invoice"]')).toEqual({
			property: "subject",
			inverse: false,
			range: { datatype: XSD_STRING, facets: [{ facet: "pattern", literal: { lexical: "invoice" } }] },
		});
	});

	it("refuses a facet its datatype doesn't take, a datatype it doesn't read, and an inverse of a literal's property", () => {
		expect(() => parseClassExpression('subject some xsd:string[>= "a"]')).toThrow(
			classExpressionRefusal('subject some xsd:string[>= "a"]', patternFacetFault(">=", "xsd:string"), 5),
		);
		expect(() => parseClassExpression('count some xsd:integer[pattern "1"]')).toThrow(
			classExpressionRefusal('count some xsd:integer[pattern "1"]', patternFacetFault("pattern", "xsd:integer"), 5),
		);
		expect(() => parseClassExpression("count some xsd:float")).toThrow(classExpressionRefusal("count some xsd:float", unknownDatatypeFault("xsd:float"), 4));
		expect(() => parseClassExpression('inverse folder value "x"')).toThrow(classExpressionRefusal('inverse folder value "x"', EXPRESSION_FAULT.inverseLiteral, 4));
	});

	it("refuses a mix of and and or without parentheses, a name it expects, and a word after the end, with the remedy", () => {
		expect(() => parseClassExpression("Note and Step or Note")).toThrow(classExpressionRefusal("Note and Step or Note", EXPRESSION_FAULT.mixedJoin, 4));
		expect(() => parseClassExpression("Note and")).toThrow(classExpressionRefusal("Note and", EXPRESSION_FAULT.expectsName, 3));
		expect(() => parseClassExpression("(Note")).toThrow(classExpressionRefusal("(Note", EXPRESSION_FAULT.closeParenthesis, 3));
		expect(() => parseClassExpression("Note Step")).toThrow(classExpressionRefusal("Note Step", EXPRESSION_FAULT.extraWord, 2));
	});

	it("refuses each construct a query doesn't evaluate, naming it, its reason and the form to write instead", () => {
		expect(() => parseClassExpression("isPartOf only Step")).toThrow(refusedConstructRefusal("isPartOf only Step", "only", 2));
		expect(() => parseClassExpression("not Step")).toThrow(refusedConstructRefusal("not Step", "not", 1));
		expect(() => parseClassExpression("isPartOf exactly 0 Step")).toThrow(refusedConstructRefusal("isPartOf exactly 0 Step", "exactly", 2));
	});

	it("reads a nominal of the individuals it lists, and refuses one whose braces don't close", () => {
		expect(parseClassExpression("{Person:p1}")).toEqual({ oneOf: ["Person:p1"] });
		expect(parseClassExpression("Note or {Step:s1, Step:s2}")).toEqual({ or: [{ named: "Note" }, { oneOf: ["Step:s1", "Step:s2"] }] });
		expect(() => parseClassExpression("{Step:s1, Step:s2")).toThrow(classExpressionRefusal("{Step:s1, Step:s2", EXPRESSION_FAULT.closeNominal, 5));
	});

	it("lists the classes and the properties an expression names, and the individuals its nominals list", () => {
		expect(namesOf(parseClassExpression("Note and isPartOf some Step"))).toEqual({ classes: ["Note", "Step"], properties: ["isPartOf"], individuals: [] });
		expect(namesOf(parseClassExpression("Note or {Step:s1}")).individuals).toEqual(["Step:s1"]);
	});
});

describe("names", () => {
	const vocabulary: TVocabulary = {
		classes: ["Step", "Note", "Email", PROV_ENTITY],
		properties: [
			{ name: "isPartOf", domain: ["Note"], range: ["Step"] },
			{ name: "context", domain: [], range: [] },
			{ name: "Email.folder", domain: ["Email"], range: [], field: "folder" },
			{ name: "Email.account", domain: ["Email"], range: [], field: "account" },
		],
		ancestors: (cls) => new Set([cls, ...(cls === "Note" ? [PROV_ENTITY] : [])]),
	};
	it("holds the ontology's names in their direction", () => {
		expect(nameRefusal(parseClassExpression("Note and isPartOf some Step"), vocabulary)).toBeUndefined();
		expect(nameRefusal(parseClassExpression("inverse isPartOf some Note"), vocabulary)).toBeUndefined();
	});
	it("resolves a property to a field of the class an `and` names beside it, or else to a relation", () => {
		expect(resolvedExpression(parseClassExpression('Email and folder value "Drafts"'), vocabulary)).toEqual({
			and: [{ named: "Email" }, { property: "Email.folder", inverse: false, literal: { lexical: "Drafts" } }],
		});
		expect(resolvedExpression(parseClassExpression('Email and context value "x"'), vocabulary)).toEqual({
			and: [{ named: "Email" }, { property: "context", inverse: false, literal: { lexical: "x" } }],
		});
	});
	it("suggests the nearest name, a field the class declares, and the inverse where a restriction reads against its property's direction", () => {
		expect(nameRefusal(parseClassExpression("Stepp"), vocabulary)).toBe("the ontology has no class named Stepp. The nearest name is Step.");
		expect(nameRefusal(parseClassExpression("isPartof some Step"), vocabulary)).toBe("the ontology has no property named isPartof. The nearest name is isPartOf.");
		expect(nameRefusal(parseClassExpression('Email and foldr value "x"'), vocabulary)).toBe(
			"Email has no field, and the ontology has no property, named foldr. The nearest name is folder.",
		);
		expect(nameRefusal(parseClassExpression("isPartOf some Note"), vocabulary)).toBe(
			"isPartOf reaches Step, and Note is in its other direction. Write `inverse isPartOf some Note`.",
		);
	});
});

describe("an expression's notations", () => {
	it("writes DL notation and a plain-English reading by fixed rules", () => {
		const expression = parseClassExpression("Note and (isPartOf some Step or isPartOf value Step:s2)");
		expect(dlOf(expression)).toBe("Note ⊓ (∃isPartOf.Step ⊔ ∃isPartOf.{Step:s2})");
		expect(readingOf(expression)).toBe("a Note and either something that isPartOf a Step or something whose isPartOf is Step:s2");
		expect(dlOf(parseClassExpression("inverse isPartOf some Note"))).toBe("∃isPartOf⁻.Note");
		const dated = parseClassExpression('Email and dateSent some xsd:dateTime[>= "2026-01-01"]');
		expect(dlOf(dated)).toBe('Email ⊓ ∃dateSent.xsd:dateTime[≥ "2026-01-01"]');
		expect(readingOf(dated)).toBe('a Email and something whose dateSent is a xsd:dateTime at least "2026-01-01"');
	});

	it("writes a nominal as DL notation, OWL 2's ObjectOneOf and a reading", () => {
		const nominal = parseClassExpression("{Step:s1, Step:s2}");
		expect(dlOf(nominal)).toBe("{Step:s1, Step:s2}");
		expect(functionalOf(nominal)).toBe("ObjectOneOf(Step:s1 Step:s2)");
		expect(readingOf(nominal)).toBe("one of Step:s1, Step:s2");
	});
});
