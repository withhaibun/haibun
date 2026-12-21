import { describe, expect, it } from "vitest";
import { UNIFICATION_PARAM } from "../../domains/elements.js";
import { planAddress, testsRunsOf } from "./unification-plan.js";
import { DOMAIN_FILE_PATH } from "@haibun/core/lib/domains/domains.js";
import { EARL_LABEL, TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { RUN_DOMAIN } from "@haibun/core/lib/records/domains/suite.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import type { TStepDefinition } from "@haibun/core/lib/steps/domains/step-discovery.js";

const UNIFICATION = { criteria: [{ address: "Action:hang" }], goals: [{ domain: "Note" }] };

describe("planAddress", () => {
	it("plans to a record's own criterion, else to the goal of its type, else to nothing", () => {
		expect(planAddress(UNIFICATION, "Action:hang")).toEqual({ [UNIFICATION_PARAM.CRITERION]: "Action:hang" });
		expect(planAddress(UNIFICATION, "Note:n1:part")).toEqual({ [UNIFICATION_PARAM.GOAL]: "Note" });
		expect(planAddress(UNIFICATION, "Body:b1")).toBeUndefined();
	});
});

describe("testsRunsOf", () => {
	const CONFIG = "file:///suite/tests/config.json";
	const feature = (path: string) => ({ kind: TEST_CASE_KIND.feature, record: { persistedAs: EARL_LABEL.testCase, id: featureTestId(CONFIG, path) } });
	const step = (method: string, paramDomains: Record<string, string>) =>
		({ method, paramDomains, contract: { read: false, products: RUN_DOMAIN.started } }) as unknown as TStepDefinition;
	const RUNNER = step("TestRunnerStepper-runTest", { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter });

	it("runs a requirement's feature tests in each config through the step that starts a run of its features matching a filter", () => {
		const waypoint = { kind: TEST_CASE_KIND.waypoint, record: { persistedAs: EARL_LABEL.testCase, id: "urn:waypoint:Opened" } };
		const started = step("InstanceStepper-startRun", { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter, run: RUN_DOMAIN.name });
		expect(testsRunsOf([feature("/features/a.feature"), waypoint, feature("/features/b.feature")], [started, RUNNER])).toEqual([
			{ config: CONFIG, method: RUNNER.method, args: { where: "/suite/tests/config.json", filter: "/features/a.feature,/features/b.feature" } },
		]);
	});

	it("offers no run where no step starts one", () => {
		expect(testsRunsOf([feature("/features/a.feature")], [])).toEqual([]);
	});
});
