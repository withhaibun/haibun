/**
 * Each control of the page declares the step it runs (A1). A view calls a step by a method a domain declares, which the steps of
 * shu's steppers declare, and each tap action declares the page event that applies it and the step whose products it presents.
 * A view names a step by a string it writes at most as often as page-calls.baseline.json records.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expectWithinBaseline, REPOSITORY_SCAN_MS } from "@haibun/core/lib/test/baseline.js";
import { sourceFiles } from "@haibun/core/lib/test/repository-files.js";
import { createSteppers } from "@haibun/core/lib/domains/util.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { VALIDATE_STEP_METHOD } from "@haibun/core/lib/step-discovery.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import GraphSourceStepper from "../graph-source-stepper.js";
import MonitorStepper from "../monitor-stepper.js";
import ShuStepper from "../shu-stepper.js";
import { RPC_METHOD, SHU_EVENT, SHU_TAP_ACTIONS } from "../domains/elements.js";
import { CLIENT_LOG_METHOD, RECORD_BLIPS_METHOD } from "../page/domains/page-calls.js";
import { SHOW_APPLICABLE_STEPS_METHOD } from "../page/domains/leads-on.js";
import { TAP_ACTION_EVENT, TAP_ACTION_RUNS } from "../page/machines/tap-action.js";
import { pageCallFindings } from "./page-calls-scan.js";

// U-DECISION (A1): the three calls that name an application's steps (getRelated, graphQuery, createTyped) are recorded in the baseline,
// since replacing them is the declared record-operation resolution the design review assigns, not a renamed constant.
const REPOSITORY = join(import.meta.dirname, "..", "..", "..", "..");
const PAGE_SOURCES = ["modules/shu/src/page"];
/** The steppers whose steps a page of shu calls. */
const STEPPERS = [Haibun, LogicStepper, GraphSourceStepper, MonitorStepper, ShuStepper];
/** The methods shu's domains declare for the steps a view calls. */
const DECLARED_METHODS = [...Object.values(RPC_METHOD), CLIENT_LOG_METHOD, RECORD_BLIPS_METHOD, VALIDATE_STEP_METHOD, SHOW_APPLICABLE_STEPS_METHOD];
/** The events through which a page applies a tap action. */
const PAGE_EVENTS = new Set<string>([...Object.values(SHU_EVENT), ...Object.values(TAP_ACTION_EVENT)]);

/** The method of each step shu's steppers declare. */
const declaredSteps = (): Set<string> => new Set(createSteppers(STEPPERS).flatMap((stepper) => Object.keys(stepper.steps).map((step) => stepMethodName(stepper, step))));

describe("the step each control of the page runs (A1)", () => {
	it("names each step a view calls by a method that a step of shu's steppers declares", () => {
		const declared = declaredSteps();
		expect(DECLARED_METHODS.filter((method) => !declared.has(method))).toEqual([]);
	});

	it("declares for each tap action the page event that applies it, and a step that a step of shu's steppers declares where it presents one", () => {
		const declared = declaredSteps();
		const undeclared = SHU_TAP_ACTIONS.flatMap((action) => {
			const { event, step } = TAP_ACTION_RUNS[action];
			return [...(PAGE_EVENTS.has(event) ? [] : [`${action}: event ${event}`]), ...(step === undefined || declared.has(step) ? [] : [`${action}: step ${step}`])];
		});
		expect(undeclared).toEqual([]);
	});

	it(
		"calls each step through a declared method, apart from the calls page-calls.baseline.json records",
		async () => {
			await expectWithinBaseline({
				baselineFile: join(import.meta.dirname, "page-calls.baseline.json"),
				found: pageCallFindings(REPOSITORY, sourceFiles(REPOSITORY, PAGE_SOURCES)),
				testFile: "modules/shu/src/test/page-calls.integration.test.ts",
				fix: "name the step by the method a domain declares, as RPC_METHOD in domains/elements.ts does, so the step catalog resolves it",
			});
		},
		REPOSITORY_SCAN_MS,
	);
});
