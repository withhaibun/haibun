/** An instance's record is a persisted type the concern catalog accepts, and the outcome an instance proves quotes its origin. */
import { describe, expect, it } from "vitest";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { toRegisteredDomain } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { INSTANCE_LABEL, INSTANCE_RECORD_DOMAIN, instanceRecordDomainDefinition, instanceServes } from "./instance.js";

describe("an instance's record", () => {
	it("is a persisted type the concern catalog accepts, identified by its origin", () => {
		const catalog = buildConcernCatalog({ [INSTANCE_RECORD_DOMAIN]: toRegisteredDomain(instanceRecordDomainDefinition, resolveOrigin) }, []);
		expect(Object.keys(catalog.persisted)).toContain(INSTANCE_LABEL);
	});

	it("states the outcome its handshake proves with its origin quoted", () => {
		expect(instanceServes("http://localhost:8737")).toBe('instance "http://localhost:8737" serves');
	});
});
