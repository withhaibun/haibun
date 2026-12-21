import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { FIELD_REQUIRED, notOneOfRefusal, notUriRefusal, validateStepInput } from "./step-input.js";

describe("validateStepInput", () => {
	it("doesn't return an error when every required field passes its schema", () => {
		const schema = { type: "object", properties: { owner: { type: "string", format: "uri" }, name: { type: "string" } }, required: ["owner"] };
		const errors = validateStepInput({ owner: "did:web:tethys.osf", name: "Tethys" }, schema);
		expect(errors).toEqual([]);
	});

	it("flags a non-URI value at a `format: uri` field with a helpful message that names the bad value", () => {
		const schema = { type: "object", properties: { owner: { type: "string", format: "uri" } }, required: ["owner"] };
		const errors = validateStepInput({ owner: "name1" }, schema);
		expect(errors).toHaveLength(1);
		expect(itemAt(errors, 0).field).toBe("owner");
		expect(itemAt(errors, 0).message).toBe(notUriRefusal("name1"));
	});

	it("flags a missing required field per-path so the form can render the message next to the field", () => {
		const schema = { type: "object", properties: { owner: { type: "string", format: "uri" } }, required: ["owner"] };
		const errors = validateStepInput({}, schema);
		expect(errors).toEqual([{ field: "owner", message: FIELD_REQUIRED }]);
	});

	it("recurses into nested objects and reports the full dot-path of the failing field", () => {
		const schema = {
			type: "object",
			properties: { record: { type: "object", properties: { subject: { type: "string", format: "uri" } }, required: ["subject"] } },
			required: ["record"],
		};
		const errors = validateStepInput({ record: { subject: "subj1" } }, schema);
		expect(errors).toHaveLength(1);
		expect(itemAt(errors, 0).field).toBe("record.subject");
		expect(itemAt(errors, 0).message).toContain(notUriRefusal("subj1"));
	});

	it("validates each array element against the `items` schema and tags errors with the index", () => {
		const schema = { type: "object", properties: { type: { type: "array", items: { type: "string" } } } };
		const errors = validateStepInput({ type: ["Document", 42] }, schema);
		expect(errors.some((e) => e.field === "type[1]" && e.message.includes("must be a string"))).toBe(true);
	});

	it("rejects enum violations and lists the allowed values", () => {
		const schema = { type: "object", properties: { status: { type: "string", enum: ["pending", "completed"] } } };
		const errors = validateStepInput({ status: "weird" }, schema);
		expect(itemAt(errors, 0).message).toBe(notOneOfRefusal(["pending", "completed"]));
	});

	it("accepts an `undefined inputSchema` as a schema that doesn't validate a field (it doesn't return an error)", () => {
		const errors = validateStepInput({ foo: "bar" }, undefined);
		expect(errors).toEqual([]);
	});
});
