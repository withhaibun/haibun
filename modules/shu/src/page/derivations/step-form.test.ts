import { describe, expect, it } from "vitest";
import { NODE_KEY, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import {
	INPUT_KIND,
	choicesOf,
	inputKindOf,
	paramsFromValues,
	recordExpectedRefusal,
	recordKeys,
	remedyInputs,
	rowsExpectedRefusal,
	startValues,
	withoutRow,
	type TInputProperty,
	type TInputSchema,
	fixedAs,
} from "./step-form.js";

const text: TInputProperty = { type: "string" };
const [PERSON, GROUP] = ["Person", "Group"];
/** A reference to a record of one of `types`. */
const reference = (...types: string[]): TInputProperty => ({ type: "object", properties: { [NODE_KEY.id]: text }, required: [NODE_KEY.id], recordTypes: types });
const RECORDS: TInputSchema = {
	properties: {
		author: { type: "string", recordTypes: [PERSON] },
		readers: { type: "array", items: { type: "string", recordTypes: [PERSON] } },
		about: { type: "object", properties: { persistedAs: text, id: text }, recordTypes: [PERSON, GROUP] },
		note: { type: "object", properties: { id: text }, recordTypes: [PERSON] },
		actor: { type: "array", maxItems: 1, items: reference(PERSON, GROUP), of: "Post", link: "actor" },
		cites: { type: "array", items: reference(PERSON), of: "Post", link: "cites" },
	},
};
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
		level: { type: "string", enum: ["low", "high"] },
		done: { type: "boolean" },
		motivation: { type: "string", const: "tagging" },
		bits: { anyOf: [{ type: "number", const: 1 }, { type: "number", const: 8 }, { type: "null" }] },
		days: { type: "array", items: { type: "string", enum: ["Monday", "Tuesday"] } },
		any: {},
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
			level: INPUT_KIND.choice,
			done: INPUT_KIND.choice,
			motivation: INPUT_KIND.choice,
			bits: INPUT_KIND.choice,
			days: INPUT_KIND.rows,
			any: INPUT_KIND.text,
		});
	});

	it("states a record a property names as a pick, and a list of them as a row for each", () => {
		const kinds = Object.fromEntries(Object.entries(RECORDS.properties ?? {}).map(([name, prop]) => [name, inputKindOf(prop)]));
		expect(kinds).toEqual({
			author: INPUT_KIND.record,
			readers: INPUT_KIND.rows,
			about: INPUT_KIND.record,
			note: INPUT_KIND.record,
			actor: INPUT_KIND.rows,
			cites: INPUT_KIND.rows,
		});
	});

	it("offers the values a schema lists, whether as an enum, as one value or as a union of values, and a boolean's two", () => {
		const { level, done, motivation, bits } = SCHEMA.properties ?? {};
		expect([level, done, motivation, bits].map(choicesOf)).toEqual([["low", "high"], ["true", "false"], ["tagging"], ["1", "8"]]);
	});
});

describe("recordKeys", () => {
	it("names the inputs of a record by the fields of the value they build, so a refusal of a field names its input", () => {
		const { author, about, note, actor, cites } = RECORDS.properties ?? {};
		const keys = [author, about, note, actor?.items, cites?.items].map((prop) => (prop === undefined ? undefined : recordKeys("p", prop)));
		expect(keys).toEqual([{ id: "p" }, { type: "p.persistedAs", id: "p.id" }, { id: "p.id" }, { type: "p.@type", id: "p.@id" }, { id: "p.@id" }]);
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

	it("builds a choice as the value its schema lists, and any JSON value as its structure or its text", () => {
		const params = paramsFromValues({ level: "high", done: "false", bits: "8", "days.0": "Tuesday", "days.1": "Monday", any: '{"a":1}' }, SCHEMA);
		expect(params).toEqual({ level: "high", done: false, bits: 8, days: ["Tuesday", "Monday"], any: { a: 1 } });
		expect(paramsFromValues({ any: "plain" }, SCHEMA)).toEqual({ any: "plain" });
		expect(paramsFromValues({ any: "-1.5e2" }, SCHEMA)).toEqual({ any: -150 });
		expect(paramsFromValues({ any: "null" }, SCHEMA)).toEqual({ any: null });
		expect(paramsFromValues({ any: "007" }, SCHEMA)).toEqual({ any: "007" });
	});

	it("builds a record as its schema takes it: its id, its address, or a reference by its type and id", () => {
		const params = paramsFromValues(
			{
				author: "ann",
				"readers.0": "bo",
				"about.persistedAs": GROUP,
				"about.id": "g1",
				"note.id": "n1",
				"actor.0.@type": GROUP,
				"actor.0.@id": "g2",
				"cites.0.@id": "cy",
				"cites.1.@id": "di",
			},
			RECORDS,
		);
		expect(params).toEqual({
			author: "ann",
			readers: ["bo"],
			about: { persistedAs: GROUP, id: "g1" },
			note: { id: "n1" },
			actor: [referenceTo(GROUP, "g2")],
			cites: [referenceTo(PERSON, "cy"), referenceTo(PERSON, "di")],
		});
	});

	it("builds a reference whose type or id isn't stated as an empty one, which the schema refuses for its missing id", () => {
		expect(paramsFromValues({ "actor.0.@type": GROUP }, RECORDS)).toEqual({ actor: [{}] });
		expect(paramsFromValues({ "actor.0.@id": "g2" }, RECORDS)).toEqual({ actor: [{}] });
	});

	it("takes a field the schema doesn't state as text, as a reference's id is", () => {
		expect(paramsFromValues({ "note.id": "n-1" }, { properties: { note: { type: "object", properties: { id: text } } } })).toEqual({ note: { id: "n-1" } });
	});
});

describe("fixedAs", () => {
	it("states a record as its id where the property is text, and an id as a record where it is an object, in the arguments of another step too", () => {
		const args: TInputProperty = { type: "object", properties: { id: { type: "object", properties: { id: { type: "string" } } }, name: { type: "string" } } };
		expect(fixedAs(args, { id: "mill", name: { id: "Mill" }, other: 1 })).toEqual({ id: { id: "mill" }, name: "Mill", other: 1 });
		expect(fixedAs({ type: "object", properties: { args } }, { args: { id: "mill" } })).toEqual({ args: { id: { id: "mill" } } });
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

	it("starts a record's inputs from its id, its address or a reference, and a relation's rows from one reference or a list", () => {
		const start = (name: string, held: unknown) => startValues(name, RECORDS.properties?.[name], held);
		expect(start("author", "ann").values).toEqual({ author: "ann" });
		expect(start("note", "n1").values).toEqual({ "note.id": "n1" });
		expect(start("about", `{"persistedAs":"${GROUP}","id":"g1"}`).values).toEqual({ "about.persistedAs": GROUP, "about.id": "g1" });
		expect(start("actor", referenceTo(GROUP, "g2"))).toEqual({ values: { "actor.0.@type": GROUP, "actor.0.@id": "g2" }, rows: { actor: 1 } });
		expect(start("cites", [referenceTo(PERSON, "cy"), referenceTo(PERSON, "di")])).toEqual({ values: { "cites.0.@id": "cy", "cites.1.@id": "di" }, rows: { cites: 2 } });
	});

	it("refuses a record of a type the property doesn't name, and a value that names none", () => {
		const cites = RECORDS.properties?.cites;
		for (const held of [referenceTo(GROUP, "g1"), { [NODE_KEY.id]: "untyped" }])
			expect(() => startValues("cites", cites, [held])).toThrow(recordExpectedRefusal("cites.0", [PERSON], held));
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

	it("drops the row counts of the lists the row holds, and moves up those of the rows after it", () => {
		const start = {
			values: { "claims.0.kinds.0.name": "a", "claims.1.kinds.0.name": "b", "claims.1.kinds.1.name": "c" },
			rows: { claims: 2, "claims.0.kinds": 1, "claims.1.kinds": 2, others: 3 },
		};
		expect(withoutRow(start, "claims", 0)).toEqual({ values: { "claims.0.kinds.0.name": "b", "claims.0.kinds.1.name": "c" }, rows: { claims: 1, "claims.0.kinds": 2, others: 3 } });
	});

	it("moves up a row that is one input, whose key is the row's own", () => {
		expect(withoutRow({ values: { "days.0": "Monday", "days.1": "Tuesday" }, rows: { days: 2 } }, "days", 0)).toEqual({ values: { "days.0": "Tuesday" }, rows: { days: 1 } });
	});
});

describe("remedyInputs", () => {
	it("fixes a text a remedy states and starts the inputs of a record it states, so the form holds each value the remedy does", () => {
		const record = { id: "door", title: "The door" };
		expect(remedyInputs({ label: "Note", data: record })).toEqual({ args: { label: "Note" }, values: { data: JSON.stringify(record) } });
		expect(remedyInputs(undefined)).toEqual({ args: {}, values: {} });
	});
});
