import { describe, expect, it } from "vitest";
import * as z from "zod";
import { type TDomainDefinition } from "../../domains/resources.js";
import { principalDomainDefinition, specificResourceDomainDefinition } from "../../domains/resource-domains.js";
import { PRINCIPAL_LABEL, SPECIFIC_RESOURCE_LABEL } from "../../domains/record-labels.js";
import { declareDomain } from "../../domains/declared-at.js";
import { storedShapes, storedTypeSchemas } from "./stored-shapes.js";

describe("storedTypeSchemas", () => {
	it("holds each stored type once, in the order of their names, and no domain that isn't stored", () => {
		const text = declareDomain({ selectors: ["test-text"], schema: z.string(), description: "A text a step takes" });
		const definitions = [specificResourceDomainDefinition, text, principalDomainDefinition, specificResourceDomainDefinition];
		expect(Object.keys(storedTypeSchemas(definitions))).toEqual([PRINCIPAL_LABEL, SPECIFIC_RESOURCE_LABEL]);
	});

	it("throws where two schemas declare one type, naming it", () => {
		const another: TDomainDefinition = { ...principalDomainDefinition, schema: z.object({ id: z.string() }) };
		expect(() => storedTypeSchemas([principalDomainDefinition, another])).toThrow(PRINCIPAL_LABEL);
	});
});

describe("storedShapes", () => {
	const shapesOf = (schema: z.ZodType) => storedShapes([{ ...principalDomainDefinition, schema } as TDomainDefinition])[PRINCIPAL_LABEL];

	it("states one digest for one shape, and another where a field becomes required", () => {
		const optional = z.object({ id: z.string(), name: z.string().optional() });
		expect(shapesOf(optional)).toBe(shapesOf(z.object({ id: z.string(), name: z.string().optional() })));
		expect(shapesOf(z.object({ id: z.string(), name: z.string() }))).not.toBe(shapesOf(optional));
	});

	it("states the same digest where a description's words or the order of the fields change, since each held record is read as before", () => {
		const described = z.object({ name: z.string().describe("The name a person reads"), id: z.string() }).describe("A person");
		expect(shapesOf(described)).toBe(shapesOf(z.object({ id: z.string(), name: z.string() })));
		expect(shapesOf(z.object({ id: z.string(), name: z.string(), description: z.string() })), "a field named as a description is a field").not.toBe(shapesOf(described));
	});
});
