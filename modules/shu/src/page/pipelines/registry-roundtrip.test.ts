import { describe, expect, it } from "vitest";
import { readStepDefinitions } from "@haibun/core/lib/step-discovery.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { persistedTypeDefinition, stepsShown } from "../../test/setup.js";
import { MemoryDeviceStore } from "../client-cache/adapters/device-store.js";

describe("the registry a device caches", () => {
	it("reads from the device as the page read it from the site, written then read", async () => {
		const concerns = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Note")], resolveOrigin), []);
		const shown = stepsShown([{ method: "A-b", stepperName: "A", stepName: "b", pattern: "b" }], {}, concerns);
		const device = new MemoryDeviceStore(() => undefined);
		await device.setRegistry(shown);
		const cached = await device.registry();
		expect(readStepDefinitions(cached?.response)).toEqual(shown);
	});
});
