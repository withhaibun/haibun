import { describe, expect, it } from "vitest";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { INSTRUMENTATION_TYPES, URAKATA_LABEL, urakataTaskDomainDefinition } from "../../domains/urakata.js";
import { requireTargetTypes, tickerRefusals, type TDeclaredTicker } from "./ticker-declarations.js";

/** Domains that declare the Urakata type, which records actuality itself. */
const DOMAINS = mapDefinitionsToDomains([urakataTaskDomainDefinition]);
const ticker = (id: string, starts: boolean, stepper = "AStepper"): TDeclaredTicker => ({ stepper, id, targetCollection: [URAKATA_LABEL], starts });

describe("the tickers steppers declare", () => {
	it("name the instrumentation types, or each persisted type they name, and a type the domains don't declare is refused", () => {
		expect(requireTargetTypes(INSTRUMENTATION_TYPES, DOMAINS, "retention")).toEqual([URAKATA_LABEL]);
		expect(requireTargetTypes([URAKATA_LABEL], DOMAINS, "monitor")).toEqual([URAKATA_LABEL]);
		expect(() => requireTargetTypes(["Nowhere"], DOMAINS, "stray")).toThrow("the ticker stray names Nowhere, which a stepper doesn't declare as a persisted type");
		expect(() => requireTargetTypes([], DOMAINS, "empty")).toThrow("the ticker empty doesn't name a type of record");
	});

	it("are refused where they work over the instrumentation types and the domains don't declare one, as an empty list is refused", () => {
		expect(() => requireTargetTypes(INSTRUMENTATION_TYPES, {}, "retention")).toThrow(
			"the ticker retention works over the instrumentation types, and a loaded stepper doesn't declare one",
		);
	});

	it("are refused where one starts without the stepper that owns the registry, two state one id, or one names an undeclared type", () => {
		expect(tickerRefusals([ticker("quiet", false)], false, DOMAINS), "a ticker the options don't start").toEqual([]);
		expect(tickerRefusals([ticker("busy", true, "BusyStepper")], false, DOMAINS)).toEqual([
			"BusyStepper starts the ticker busy, which ticks through the urakata registry, and actuality doesn't hold one; load urakata-stepper",
		]);
		expect(tickerRefusals([ticker("twice", true, "A"), ticker("twice", false, "B")], true, DOMAINS)).toEqual([
			"the ticker twice is declared by A and B; give each ticker its own id",
		]);
		expect(tickerRefusals([{ ...ticker("stray", true), targetCollection: ["Nowhere"] }], true, DOMAINS)).toEqual([
			"the ticker stray names Nowhere, which a stepper doesn't declare as a persisted type",
		]);
	});
});
