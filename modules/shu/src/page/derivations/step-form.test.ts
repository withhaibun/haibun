import { describe, expect, it } from "vitest";
import { INPUT_KIND, inputKindOf, paramsFromValues, rowsExpectedRefusal, startValues, withoutRow, type TInputProperty, type TInputSchema } from "./step-form.js";

const text: TInputProperty = { type: "string" };
const SCHEMA: TInputSchema = {
	properties: {
		title: text,
		count: { type: "number" },
		tags: { type: "array", items: text },
		kinds: { anyOf: [{ type: "string" }, { type: "array", items: text }] },
		issuer: { type: "object", properties: { did: text, address: { type: "object", properties: { city: text, floor: { type: "integer" } } } } },
		claims: { type: "array", items: { type: "object", properties: { name: text, weight: { type: "number" } } } },
		subject: { type: "object", properties: {}, additionalProperties: {} },
		opaque: { type: "object" },
		stated: { type: "object", additionalProperties: { $ref: "#/$defs/json" } },
		statement: { $ref: "#/$defs/statement" },
	},
};

describe("inputKindOf", () => {
	it("states the kind each property is entered as, from its schema", () => {
		const kinds = Object.fromEntries(Object.entries(SCHEMA.properties ?? {}).map(([name, prop]) => [name, inputKindOf(prop)]));
		expect(kinds).toEqual({
			title: INPUT_KIND.text,
			count: INPUT_KIND.number,
			tags: INPUT_KIND.lines,
			kinds: INPUT_KIND.lines,
			issuer: INPUT_KIND.composite,
			claims: INPUT_KIND.rows,
			subject: INPUT_KIND.pairs,
			opaque: INPUT_KIND.text,
			stated: INPUT_KIND.pairs,
			statement: INPUT_KIND.text,
		});
	});
});

describe("paramsFromValues", () => {
	it("builds a list of rows, an object of objects and a record from the paths of the inputs", () => {
		const params = paramsFromValues(
			{
				title: "t",
				count: "3",
				tags: "a\n\nb",
				"issuer.did": "did:key:z",
				"issuer.address.city": "Ottawa",
				"issuer.address.floor": "4",
				"claims.0.name": "first",
				"claims.1.name": "second",
				"claims.1.weight": "2",
				"subject.0.name": "sector",
				"subject.0.value": "unlicensed",
				"stated.0.name": "licence",
				"stated.0.value": "unlicensed",
				"stated.1.name": "regions",
				"stated.1.value": '["north"]',
				statement: '{"functor":"held","args":[]}',
			},
			SCHEMA,
		);
		expect(params).toEqual({
			title: "t",
			count: 3,
			tags: ["a", "b"],
			issuer: { did: "did:key:z", address: { city: "Ottawa", floor: 4 } },
			claims: [{ name: "first" }, { name: "second", weight: 2 }],
			subject: { sector: "unlicensed" },
			stated: { licence: "unlicensed", regions: ["north"] },
			statement: { functor: "held", args: [] },
		});
	});

	it("takes a field the schema doesn't state as text, as a reference's id is", () => {
		expect(paramsFromValues({ "note.id": "n-1" }, { properties: { note: { type: "object", properties: { id: text } } } })).toEqual({ note: { id: "n-1" } });
	});
});

describe("startValues", () => {
	it("starts a form with the structure a statement gave, and states each list's row count", () => {
		const start = startValues("claims", SCHEMA.properties?.claims, '[{"name":"first"},{"name":"second","weight":2}]');
		expect(start).toEqual({ values: { "claims.0.name": "first", "claims.1.name": "second", "claims.1.weight": "2" }, rows: { claims: 2 } });
		expect(startValues("subject", SCHEMA.properties?.subject, '{"sector":"unlicensed"}')).toEqual({
			values: { "subject.0.name": "sector", "subject.0.value": "unlicensed" },
			rows: { subject: 1 },
		});
		expect(startValues("issuer", SCHEMA.properties?.issuer, '{"did":"did:key:z","address":{"city":"Ottawa"}}').values).toEqual({
			"issuer.did": "did:key:z",
			"issuer.address.city": "Ottawa",
		});
		expect(startValues("tags", SCHEMA.properties?.tags, '["a","b"]').values).toEqual({ tags: "a\nb" });
	});

	it("round-trips through the parameters it builds", () => {
		const given = { claims: [{ name: "first" }, { name: "second", weight: 2 }] };
		const { values } = startValues("claims", SCHEMA.properties?.claims, given.claims);
		expect(paramsFromValues(values, SCHEMA)).toEqual(given);
	});

	it("refuses a value that isn't a list for a list of rows", () => {
		expect(() => startValues("claims", SCHEMA.properties?.claims, '{"name":"x"}')).toThrow(rowsExpectedRefusal("claims"));
	});
});

describe("withoutRow", () => {
	it("drops a row's entries and moves the rows after it up", () => {
		const start = { values: { "claims.0.name": "a", "claims.1.name": "b", "claims.2.name": "c", title: "t" }, rows: { claims: 3 } };
		expect(withoutRow(start, "claims", 1)).toEqual({ values: { "claims.0.name": "a", "claims.1.name": "c", title: "t" }, rows: { claims: 2 } });
	});
});
