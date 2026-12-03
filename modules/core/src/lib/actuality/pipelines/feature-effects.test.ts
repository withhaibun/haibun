/**
 * A feature's trace of the store (L5): what its steps read and wrote, and whether its steppers each declare that their effects stay in
 * the store, so the trace is whole.
 */
import { describe, expect, it } from "vitest";
import { getDefaultWorld, passWithDefaults } from "../../test/lib.js";
import { storeDeclaring } from "../../test/declared-types.js";
import TestSteps from "../../test/TestSteps.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { STORE_WIDE } from "../domains/feature-trace.js";
import { FeatureEffects } from "./feature-effects.js";

describe("a feature's trace of the store", () => {
	it("states each key read once, with its first fingerprint, and each record written with its type and the store", async () => {
		const effects = new FeatureEffects(getDefaultWorld());
		const label = "Note";
		const store = storeDeclaring({ [label]: {} });
		store.observeWith(effects);
		await store.versionOf({ label, id: "n1" });
		await store.query({});
		await store.clear(label);
		const trace = effects.trace(() => true);
		expect(trace.used).toEqual({ [`${label}:n1`]: expect.any(String), [STORE_WIDE]: "" });
		expect(trace.generated).toEqual([STORE_WIDE, label].sort());
		expect(trace.recorded).toBe(true);
	});

	it("is whole where each stepper whose steps acted declares that its effects stay in the store, and isn't where one doesn't", async () => {
		const stored = await passWithDefaults("The value is noted.\nset noted to 1\nvariable noted is 1", [Haibun, VariablesStepper]);
		expect(stored.featureResults?.[0]?.trace.recorded).toBe(true);
		const elsewhere = await passWithDefaults("set noted to 1\npasses", [VariablesStepper, TestSteps]);
		expect(elsewhere.featureResults?.[0]?.trace.recorded, "TestSteps doesn't declare that its effects stay in the store").toBe(false);
	});
});
