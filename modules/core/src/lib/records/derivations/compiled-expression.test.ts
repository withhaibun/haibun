/**
 * The compilation of a class expression to a store's index: the type, a field's value, an `or` of one field's values, facets and
 * plain-text patterns run as filters, and the rest is entailed by the reasoner, with where each part ran.
 */
import { describe, expect, it } from "vitest";
import { parseClassExpression } from "./class-expression.js";
import { compiledExpression, type TFilterable } from "./compiled-expression.js";
import { manchesterOf, hasValue, conditionExpression, textComparison, textPattern } from "../domains/class-expression.js";
import { SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import { boxCoveringCondition, exactBoxConditions } from "./spatial-cell.js";
import { PROV_ENTITY, XSD_INTEGER } from "../../domains/vocabularies.js";
import { LinkRelations } from "../../domains/resources.js";

const { IN_REPLY_TO, NARRATE, CONTEXT } = LinkRelations;
/** An Email's relations: a reply, a forward the type declares beneath it under its own name, and a mailbox, whose name isn't the relation that classifies it. */
const EMAIL_RELS = { [IN_REPLY_TO.rel]: IN_REPLY_TO.rel, forwards: IN_REPLY_TO.rel, mailbox: CONTEXT.rel };
const FILTERABLE: TFilterable = {
	types: ["Email", "Person"],
	fieldsOf: (label) => (label === "Email" ? ["folder", "dateSent", "subject", ...Object.keys(EMAIL_RELS)] : ["name"]),
	relsOf: (label) => (label === "Email" ? EMAIL_RELS : {}),
};
const compiled = (text: string, label?: string) => compiledExpression(parseClassExpression(text), label, FILTERABLE);

describe("an expression's compilation to the index", () => {
	it("reads a named type, a field's value, an or of one field's values, facets and a plain-text pattern as filters", () => {
		expect(compiled('Email and folder value "Drafts"')).toEqual({
			label: "Email",
			filters: [{ predicate: "folder", operator: "eq", value: "Drafts" }],
			ran: { index: 'Email and folder value "Drafts"' },
		});
		expect(compiled('folder value "Drafts" or folder value "Sent"', "Email").filters).toEqual([
			{ predicate: "folder", operator: "in", value: "Drafts", values: ["Drafts", "Sent"] },
		]);
		expect(compiled('dateSent some xsd:dateTime[>= "2026-01-01T00:00:00Z", < "2026-02-01T00:00:00Z"]', "Email").filters).toEqual([
			{ predicate: "dateSent", operator: "gte", value: "2026-01-01T00:00:00Z" },
			{ predicate: "dateSent", operator: "lt", value: "2026-02-01T00:00:00Z" },
		]);
		expect(compiled('subject some xsd:string[pattern "invoice"]', "Email").filters).toEqual([{ predicate: "subject", operator: "contains", value: "invoice" }]);
		expect(compiled('subject some xsd:string[pattern "^Re"]', "Email").filters).toEqual([{ predicate: "subject", operator: "startsWith", value: "Re" }]);
	});

	it("names in a relation's filter each relation beneath it that a record of the type may state, so the index finds what the reasoner entails", () => {
		const [filter] = compiled("inReplyTo value Email:m1", "Email").filters;
		expect(filter).toMatchObject({ predicate: IN_REPLY_TO.rel, operator: "eq", value: "Email:m1" });
		expect(filter?.beneath, "the type's own and the shared vocabulary's").toEqual(expect.arrayContaining(["forwards", NARRATE.rel]));
		expect(filter?.beneath).not.toContain(CONTEXT.rel);
		expect(compiled("inReplyTo value Email:m1 or inReplyTo value Email:m2", "Email").filters).toEqual([{ ...filter, operator: "in", values: ["Email:m1", "Email:m2"] }]);
		expect(compiled("mailbox value Mailbox:inbox", "Email").filters, "a relation named apart from what classifies it").toEqual([
			{ predicate: "mailbox", operator: "eq", value: "Mailbox:inbox" },
		]);
	});

	it("states a text comparison as a pattern of plain text, which reads back as the comparison, a pattern's syntax and case kept", () => {
		for (const operator of ["contains", "startsWith"] as const)
			for (const value of ["a_b%c", "x\\y", "Mixed.Case*"]) expect(textComparison(textPattern(operator, value))).toEqual({ operator, value });
		expect(textComparison("^Re.*:"), "a pattern that is more than plain text").toBeUndefined();
	});

	it("leaves to the reasoner what needs entailment, and states where each part ran", () => {
		const { label, filters, entailed, ran } = compiled('Email and folder value "Drafts" and (inverse inReplyTo some Email) and subject some xsd:string[pattern "^Re.*:"]');
		expect({ label, filters }).toEqual({ label: "Email", filters: [{ predicate: "folder", operator: "eq", value: "Drafts" }] });
		expect(entailed).toEqual(parseClassExpression('(inverse inReplyTo some Email) and subject some xsd:string[pattern "^Re.*:"]'));
		expect(ran).toEqual({ index: 'Email and folder value "Drafts"', reasoner: 'inverse inReplyTo some Email and subject some xsd:string[pattern "^Re.*:"]' });
		expect(compiled(PROV_ENTITY).ran).toEqual({ reasoner: PROV_ENTITY });
		expect(compiled('folder value "Drafts" or name value "x"', "Email").entailed).toBeDefined();
	});

	it("writes an expression in Manchester syntax that reads back as the same expression", () => {
		const text = 'Email and (folder value "Drafts" or folder value "Sent") and dateSent some xsd:dateTime[>= "2026-01-01T00:00:00Z"^^xsd:dateTime]';
		expect(parseClassExpression(manchesterOf(parseClassExpression(text)))).toEqual(parseClassExpression(text));
		expect(manchesterOf(hasValue("count", "3", XSD_INTEGER))).toBe('count value "3"^^xsd:integer');
	});

	it("compiles a multi-prefix box expression back to the store's startsWith filter", () => {
		const box = boxCoveringCondition({ south: 43.6, north: 43.7, west: -79.45, east: -79.35 });
		const expression = conditionExpression(box);
		if (expression === undefined) throw new Error("expected conditionExpression to encode box");
		const placeFilterable: TFilterable = { types: ["SpatialPlace"], fieldsOf: () => [SPATIAL_CELL_FIELD], relsOf: () => ({}) };
		const result = compiledExpression(expression, "SpatialPlace", placeFilterable);
		expect(result.entailed).toBeUndefined();
		expect(result.filters).toEqual([box]);
	});

	it("round-trips an outside longitude condition through Manchester syntax without the reasoner", () => {
		const [, , outsideLon] = exactBoxConditions(
			{ south: -20, north: -15, west: 175, east: -175 },
			{ latitude: LinkRelations.LATITUDE.rel, longitude: LinkRelations.LONGITUDE.rel },
		);
		if (outsideLon === undefined) throw new Error("expected outside longitude condition");
		const expression = conditionExpression(outsideLon);
		if (expression === undefined) throw new Error("expected conditionExpression to encode outside");
		const text = manchesterOf(expression);
		const placeFilterable: TFilterable = { types: ["SpatialPlace"], fieldsOf: () => [SPATIAL_CELL_FIELD, "latitude", "longitude"], relsOf: () => ({}) };
		const result = compiledExpression(parseClassExpression(text), "SpatialPlace", placeFilterable);
		expect(result.entailed).toBeUndefined();
		expect(result.filters).toEqual([outsideLon]);
	});
});
