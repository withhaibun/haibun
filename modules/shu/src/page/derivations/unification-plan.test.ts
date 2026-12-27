import { describe, expect, it } from "vitest";
import { producersOf, testsRunsOf } from "./unification-plan.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { EARL_LABEL, TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { RUN_DOMAIN, featureTestId, runOfFeatures } from "@haibun/core/lib/records/domains/suite.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TStepDefinition } from "@haibun/core/lib/steps/domains/step-discovery.js";

const WRITE = stepMethodName("NoteStepper", "write");

/** The type a domain persists as: Note for its domain, and the domain's own name for another. */
const typeOfDomain = (domain: string) => (domain === "discourse-note" ? "Note" : domain);

describe("producersOf", () => {
	it("names the steps that return a domain persisted as the record's type", () => {
		const forward = [
			{ method: WRITE, outputDomains: [DomainKeySchema.parse("discourse-note")] },
			{ method: stepMethodName("BodyStepper", "write"), outputDomains: [DomainKeySchema.parse("body")] },
		];
		expect(producersOf(forward, "Note:n1", typeOfDomain)).toEqual([WRITE]);
		expect(producersOf(forward, "Email:e1", typeOfDomain)).toEqual([]);
	});
});

describe("testsRunsOf", () => {
	const CONFIG = "suite/tests/config.json";
	const feature = (path: string) => ({
		address: path,
		kind: TEST_CASE_KIND.feature,
		record: { persistedAs: EARL_LABEL.testCase, id: featureTestId({ config: CONFIG, path, name: path }) },
	});
	const step = (method: string, paramDomains: Record<string, string>) =>
		({ method, paramDomains, contract: { read: false, products: RUN_DOMAIN.started } }) as unknown as TStepDefinition;
	const RUNNER = step(stepMethodName("TestRunnerStepper", "runTest"), { where: RUN_DOMAIN.place, filter: RUN_DOMAIN.featureFilter });

	it("runs a requirement's feature tests in each config through the step that starts a run of its features matching a filter", () => {
		const waypoint = { address: "Opened", kind: TEST_CASE_KIND.waypoint, record: { persistedAs: EARL_LABEL.testCase, id: "urn:waypoint:Opened" } };
		const started = step(stepMethodName("InstanceStepper", "startRun"), { where: RUN_DOMAIN.place, filter: RUN_DOMAIN.featureFilter, run: RUN_DOMAIN.name });
		expect(testsRunsOf([feature("/features/a.feature"), waypoint, feature("/features/b.feature")], [started, RUNNER])).toEqual([
			{
				config: CONFIG,
				method: RUNNER.method,
				args: runOfFeatures(CONFIG, ["/features/a.feature", "/features/b.feature"]),
				judges: ["/features/a.feature", "/features/b.feature"],
			},
		]);
	});

	it("offers no run where no step starts one", () => {
		expect(testsRunsOf([feature("/features/a.feature")], [])).toEqual([]);
	});
});
