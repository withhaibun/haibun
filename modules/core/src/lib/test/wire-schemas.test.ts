import { describe, expect, it } from "vitest";
import * as z from "zod";
import { type TDomainDefinition } from "../domains/resources.js";
import { principalDomainDefinition, specificResourceDomainDefinition } from "../domains/resource-domains.js";
import { PRINCIPAL_LABEL, SPECIFIC_RESOURCE_LABEL } from "../domains/record-labels.js";
import { declareDomain } from "../domains/declared-at.js";
import { storedTypeSchemas } from "./wire-schemas.js";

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
