import { SOURCES_PATH } from "@haibun/core/lib/domains/served-paths.js";
import { describe, expect, it } from "vitest";
import { UNIFICATION_PARAM } from "../../domains/elements.js";
import { planAddress, producersOf, testsRunsOf } from "./unification-plan.js";
import { DOMAIN_FILE_PATH, DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { EARL_LABEL, TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { RUN_DOMAIN } from "@haibun/core/lib/records/domains/suite.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TStepDefinition } from "@haibun/core/lib/steps/domains/step-discovery.js";

const UNIFICATION = { criteria: [{ address: "Action:hang" }], goals: [{ domain: "discourse-note" }] };

/** The type a domain persists as: Note for its domain, and the domain's own name for another. */
const typeOfDomain = (domain: string) => (domain === "discourse-note" ? "Note" : domain);

describe("planAddress", () => {
	it("plans to a record's own criterion, else to the goal of the domain its type is persisted in, else to nothing", () => {
		expect(planAddress(UNIFICATION, "Action:hang", typeOfDomain)).toEqual({ [UNIFICATION_PARAM.CRITERION]: "Action:hang" });
		expect(planAddress(UNIFICATION, "Note:n1:part", typeOfDomain)).toEqual({ [UNIFICATION_PARAM.GOAL]: "discourse-note" });
		expect(planAddress(UNIFICATION, "Body:b1", typeOfDomain)).toBeUndefined();
	});
});

describe("producersOf", () => {
	it("names the steps that return a domain persisted as the record's type", () => {
		const forward = [
			{ method: StepMethodSchema.parse("NoteStepper-write"), outputDomains: [DomainKeySchema.parse("discourse-note")] },
			{ method: StepMethodSchema.parse("BodyStepper-write"), outputDomains: [DomainKeySchema.parse("body")] },
		];
		expect(producersOf(forward, "Note:n1", typeOfDomain)).toEqual(["NoteStepper-write"]);
		expect(producersOf(forward, "Email:e1", typeOfDomain)).toEqual([]);
	});
});

describe("testsRunsOf", () => {
	const CONFIG = "suite/tests/config.json";
	const feature = (path: string) => ({ kind: TEST_CASE_KIND.feature, record: { persistedAs: EARL_LABEL.testCase, id: featureTestId(CONFIG, path) } });
	const step = (method: string, paramDomains: Record<string, string>) =>
		({ method, paramDomains, contract: { read: false, products: RUN_DOMAIN.started } }) as unknown as TStepDefinition;
	const RUNNER = step("TestRunnerStepper-runTest", { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter });

	it("runs a requirement's feature tests in each config through the step that starts a run of its features matching a filter", () => {
		const waypoint = { kind: TEST_CASE_KIND.waypoint, record: { persistedAs: EARL_LABEL.testCase, id: "urn:waypoint:Opened" } };
		const started = step("InstanceStepper-startRun", { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter, run: RUN_DOMAIN.name });
		expect(testsRunsOf([feature("/features/a.feature"), waypoint, feature("/features/b.feature")], [started, RUNNER])).toEqual([
			{ config: CONFIG, method: RUNNER.method, args: { where: `${SOURCES_PATH}${CONFIG}`, filter: "/features/a.feature,/features/b.feature" } },
		]);
	});

	it("offers no run where no step starts one", () => {
		expect(testsRunsOf([feature("/features/a.feature")], [])).toEqual([]);
	});
});
