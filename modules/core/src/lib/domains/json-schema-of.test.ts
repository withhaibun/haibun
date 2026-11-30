import { describe, expect, it } from "vitest";
import * as z from "zod";
import { UI_ONLY, jsonSchemaFor, uiOnly, withoutUiOnly } from "./json-schema-of.js";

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
