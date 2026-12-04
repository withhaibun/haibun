import { describe, expect, it } from "vitest";
import ResourcesStepper from "../../steps/resources-stepper.js";
import { CORE_PERSISTED_DOMAINS } from "./core-domains.js";
import { isPersisted } from "./resources.js";

describe("core's persisted record types", () => {
	it("hold every persisted type the resources stepper registers", () => {
		const registered = (new ResourcesStepper().cycles.getConcerns?.().domains ?? []).filter(({ topology }) => isPersisted(topology));
		const listed = new Set(CORE_PERSISTED_DOMAINS);
		expect(registered.filter((domain) => !listed.has(domain)).map(({ topology }) => topology?.persistedAs)).toEqual([]);
	});
});
