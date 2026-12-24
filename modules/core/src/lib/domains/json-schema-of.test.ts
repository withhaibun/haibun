import { describe, expect, it } from "vitest";
import * as z from "zod";
import { UI_ONLY, dependentFieldRefusal, dependentRequired, jsonSchemaFor, uiOnly, withoutUiOnly } from "./json-schema-of.js";

/** A read whose presentation only the page sets, nested in a step's parameter as a domain nests it. */
const Read = z.object({ label: z.string(), present: uiOnly(z.enum(["row", "card"])), limit: z.number().optional() }).strict();
const Step = { type: "object", properties: { query: jsonSchemaFor("the read", Read, "input") }, required: ["query"] };

describe("a field that only the page sets", () => {
	it("carries the UI-only keyword in the JSON Schema of its domain", () => {
		expect(jsonSchemaFor("the read", Read, "input")).toMatchObject({ properties: { present: { [UI_ONLY]: true } } });
	});

	it("is left out of a model's tool at any depth, with its name in the required list", () => {
		const offered = withoutUiOnly(Step) as { properties: { query: { properties: Record<string, unknown>; required: string[] } } };
		expect(Object.keys(offered.properties.query.properties)).toEqual(["label", "limit"]);
		expect(offered.properties.query.required).toEqual(["label"]);
		expect(withoutUiOnly(Step).required, "a field the page doesn't alone set stays required").toEqual(["query"]);
	});
});

describe("a field another field requires", () => {
	const Grant = z.object({ id: z.string(), parent: z.string().optional(), expires: z.string().optional() }).describe("A grant.");
	const Delegated = dependentRequired(Grant, { parent: ["expires"] });

	it("is refused as missing only of a record that states the other", () => {
		expect(Delegated.safeParse({ id: "root" }).success).toBe(true);
		expect(Delegated.safeParse({ id: "grant", parent: "root", expires: "2030-01-01T00:00:00Z" }).success).toBe(true);
		expect(Delegated.safeParse({ id: "grant", parent: "root" }).error?.issues).toMatchObject([{ path: ["expires"], message: dependentFieldRefusal("expires", "parent") }]);
	});

	it("is stated by the schema's JSON Schema, beside the description the schema had", () => {
		expect(jsonSchemaFor("a grant", Delegated, "input")).toMatchObject({ description: "A grant.", required: ["id"], dependentRequired: { parent: ["expires"] } });
	});
});
