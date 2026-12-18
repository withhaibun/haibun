import { beforeAll, describe, it, expect } from "vitest";

import { convert } from "xmlbuilder2";

import OutJUnit from "./out-junit-stepper.js";
import { failWithDefaults, passWithDefaults, warmSteppers } from "@haibun/core/lib/test/lib.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";

beforeAll(() => warmSteppers([TestSteps, LogicStepper]));

describe("AsXML transforms", () => {
	it("transforms single pass result to junit", async () => {
		const features = [{ path: "/features/fails.feature", content: `have a test\npasses` }];
		const result = await passWithDefaults(features, [TestSteps, LogicStepper]);

		expect(result.ok).toBe(true);
		const asJUnit = new OutJUnit();
		const res = await asJUnit.featureResultAsJunit(result);

		const obj = convert(res, { format: "object" });
		expect(obj).toHaveProperty(["testsuites", "testsuite", "testcase", "@name"]);
		expect(obj).toHaveProperty(["testsuites", "@tests"], "1");
		expect(obj).not.toHaveProperty(["testsuites", "testsuite", "testcase", "failure"]);
	});
	it("transforms multi type result to junit", async () => {
		const features = [
			{ path: "/features/passes.feature", content: `have a test\npasses` },
			{ path: "/features/fails.feature", content: `have a test\nfails` },
		];
		const result = await failWithDefaults(features, [TestSteps, LogicStepper]);

		expect(result.ok).toBe(false);
		const asJUnit = new OutJUnit();
		const res = await asJUnit.featureResultAsJunit(result);
		const obj = convert(res, { format: "object" });

		expect(obj).toHaveProperty(["testsuites", "testsuite", "testcase", "length"], 2);
		expect(obj).toHaveProperty(["testsuites", "@tests"], "2");
		expect(obj).toHaveProperty(["testsuites", "@failures"], "1");
		expect(obj).not.toHaveProperty(["testsuites", "testsuite", "testcase", 0, "failure"]);
		expect(obj).toHaveProperty(["testsuites", "testsuite", "testcase", 1, "failure"]);
	});
});
