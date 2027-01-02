import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, type THypermediaTopology } from "../../domains/resources.js";
import { recordsAt } from "../../domains/resource-identity.js";
import { SOURCES_PATH } from "../../domains/served-paths.js";
import { NAMESPACE } from "../../domains/vocabularies.js";
import { JSON_VALUES } from "../../test/json-values.js";
import { StatedFields } from "./stated-fields.js";

const VOCAB = "https://vocabulary.example/";
const topology: THypermediaTopology = {
	persistedAs: "Reminder",
	accessLevel: Access.confidential,
	id: "id",
	identity: [{ key: ["day"] }],
	properties: {
		id: LinkRelations.IDENTIFIER.rel,
		day: LinkRelations.BY_DAY.rel,
		colour: { rel: LinkRelations.TAG.rel, iri: "schema:color", vocab: VOCAB },
		page: LinkRelations.SAME_AS.rel,
		said: LinkRelations.TAG.rel,
		sourcePath: LinkRelations.SOURCE_PATH.rel,
	},
};
const fields = new StatedFields(
	topology,
	z.object({
		id: z.string(),
		day: z
			.array(z.enum(["schema:Monday", "schema:Friday"]))
			.min(1)
			.readonly()
			.optional(),
		colour: z.string(),
		page: z.string().optional(),
		said: z.union([z.string(), z.array(z.string()), z.record(z.string(), z.unknown())]),
		sourcePath: z.string(),
	}),
);
const records = recordsAt("https://records.example");

describe("StatedFields", () => {
	it.each([
		["a list of one value that is stated as the value", "day", "schema:Monday", ["schema:Monday"]],
		[
			"a term stated by its IRI, as the compact name the schema lists",
			"day",
			[`${NAMESPACE.schema}Monday`, { "@id": `${NAMESPACE.schema}Friday` }],
			["schema:Monday", "schema:Friday"],
		],
		["an empty list", "day", [], []],
		["one value stated in a list, as the value", "page", ["https://page.example/"], "https://page.example/"],
		["an address stated as a reference", "page", { "@id": "https://page.example/" }, "https://page.example/"],
		["a term of the field's vocabulary stated as a reference", "colour", { "@id": `${VOCAB}red` }, "red"],
		["a list of one value where the field takes a list or a value", "said", ["one"], ["one"]],
		["a structured value that the schema takes as it is", "said", { "@id": "a", more: 1 }, { "@id": "a", more: 1 }],
		["the address of a file on the instance of the records, as its path", "sourcePath", { "@id": `https://records.example${SOURCES_PATH}core/a.ts` }, "core/a.ts"],
		["a field the schema doesn't hold, as it is stated", "other", ["one"], ["one"]],
	])("reads %s", (_, field, stated, value) => {
		expect(fields.read(field, stated, records)).toEqual(value);
	});

	it.each(JSON_VALUES.map((value) => [value]))("reads %j, a value of a field that holds any JSON, as it is stated", (value) => {
		expect(new StatedFields(topology, z.object({ id: z.string(), said: z.unknown() })).read("said", value, records)).toEqual(value);
	});

	it("reads one structured value as a list where the field holds a list of them", () => {
		const parts = new StatedFields(topology, z.object({ id: z.string(), said: z.array(z.object({ part: z.string() })) }));
		expect(parts.read("said", { part: "a" })).toEqual([{ part: "a" }]);
		expect(parts.read("said", [{ part: "a" }])).toEqual([{ part: "a" }]);
	});

	it("names the fields that hold a list and that a record requires", () => {
		expect(new StatedFields(topology, z.object({ id: z.string(), day: z.array(z.string()), page: z.array(z.string()).optional() })).requiredLists()).toEqual(["day"]);
	});
});
