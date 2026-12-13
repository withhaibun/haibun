import TestSteps from "../test/TestSteps.js";
import { asFeatures } from "../test/resolver-features.js";
import { getDefaultWorld, warmSteppers } from "../test/lib.js";
import { Runner } from "./runner.js";
import { beforeAll, describe, it, expect } from "vitest";

beforeAll(() => warmSteppers([TestSteps]));

describe("runFeaturesAndBackgrounds", () => {
	it("should pass a basic test", async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "debug" });
		const runner = new Runner(world);
		const features = asFeatures([{ path: "/features/test.feature", content: `passes` }]);
		const steppers = [TestSteps];
		const result = await runner.runFeaturesAndBackgrounds(steppers, { features, backgrounds: [] });
		expect(result.ok).toBe(true);
	});
	it("should fail a basic test", async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "debug" });
		const runner = new Runner(world);
		const features = asFeatures([{ path: "/features/test.feature", content: `fails` }]);
		const steppers = [TestSteps];
		const result = await runner.runFeaturesAndBackgrounds(steppers, { features, backgrounds: [] });
		expect(result.ok).toBe(false);
	});
});
