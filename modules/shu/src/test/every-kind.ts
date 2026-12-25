/** A unification that lists one entry of each kind, for a test of what every kind of entry has in common. A section that joins the unification has no entry
 *  here until one is stated, which `ENTRY_OF` requires. */
import { DOMAIN_FILE_PATH } from "@haibun/core/lib/domains/domains.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { CRITERION_CLASS, recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { RUN_DOMAIN, featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TEntrySection } from "../page/derivations/unification-entries.js";
import { stepNames } from "./setup.js";
import { offeredSteps, type TOffered } from "./unification-fixture.js";

const CONFIG = "suite/tests/config.json";
const FEATURE = "/features/hang.feature";
const REQUIREMENT = { persistedAs: "Action", id: "hang" };
const FEATURE_CASE = { persistedAs: EARL_LABEL.testCase, id: featureTestId(CONFIG, FEATURE) };
const ENSURE = stepMethodName("Acts", "ensure");

/** The step that starts a run of a config's features, which is a path to each entry a feature judges. */
export const RUN_TESTS = {
	...stepNames("TestRunnerStepper", "runTests"),
	pattern: "run tests {where} matching {filter}",
	paramDomains: { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter },
	contract: { read: false as const, products: RUN_DOMAIN.started },
};

/** The steps the entries' paths start with, as actuality declares them. */
export const PATH_STEPS = [RUN_TESTS, { ...stepNames("Acts", "ensure"), pattern: "ensure {outcome}" }, { ...stepNames("Issue", "issueReport"), pattern: "issue a report" }];

const judged = (kind: string) => ({ persistedAs: EARL_LABEL.testCase, id: `urn:${kind}` });

/** The entry of each section: its address, its name, the step its path ends with, or undefined where no step works toward it, and the address of the test case
 *  its path runs through where another entry decides it. */
export const ENTRY_OF: Record<TEntrySection, { readonly address: string; readonly name: string; readonly starts?: string; readonly through?: string }> = {
	[CRITERION_CLASS.requirement]: { address: recordCriterionAddress(REQUIREMENT), name: "Hang the door", starts: RUN_TESTS.method, through: recordCriterionAddress(FEATURE_CASE) },
	[TEST_CASE_KIND.waypoint]: { address: recordCriterionAddress(waypointTestCase("Door hung")), name: "Door hung", starts: ENSURE },
	[TEST_CASE_KIND.watchedStatement]: { address: recordCriterionAddress(watchedTestCase("q1")), name: "the door" },
	[TEST_CASE_KIND.feature]: { address: recordCriterionAddress(FEATURE_CASE), name: FEATURE, starts: RUN_TESTS.method },
	[TEST_CASE_KIND.claim]: { address: recordCriterionAddress(judged(TEST_CASE_KIND.claim)), name: "a claim" },
	[TEST_CASE_KIND.quorum]: { address: recordCriterionAddress(judged(TEST_CASE_KIND.quorum)), name: "a quorum" },
	[TEST_CASE_KIND.check]: { address: recordCriterionAddress(judged(TEST_CASE_KIND.check)), name: "a check" },
	goal: { address: "report", name: "report", starts: stepMethodName("Issue", "issueReport") },
};

/** The unification of the actuality `actuality` whose entry of each kind is proved or, where `proved` is false, unknown. */
export function everyKind(actuality: string, proved: boolean): TOffered {
	const verdict = proved ? VERDICT.proved : VERDICT.unknown;
	const at = "2026-01-01T00:00:00.000Z";
	const judgedCase = (kind: typeof TEST_CASE_KIND.claim | typeof TEST_CASE_KIND.quorum | typeof TEST_CASE_KIND.check) => ({
		...judged(kind),
		name: ENTRY_OF[kind].name,
		kind,
		verdict,
		stale: false,
	});
	return offeredSteps(
		actuality,
		{
			waypoints: [
				{
					outcome: "Door hung",
					description: "The door hangs in its frame.",
					...(proved ? { verdict: VERDICT.proved } : { verdict: VERDICT.unknown, cause: "nothing states it" }),
					method: ENSURE,
					args: { outcome: "Door hung" },
					paramSlots: [],
					proofStatements: ['variable door is "hung"'],
					wayfareStatements: [],
					source: { path: "acts.feature.ts" },
					isBackground: false,
					usedBy: ["/features/uses.feature.ts"],
					establishedBy: [],
					standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "door-query" },
					evaluatedBy: null,
					readRefusal: null,
				},
			],
			watched: [
				{
					standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "q1" },
					name: "the door",
					statement: "variable door is set",
					evaluatedBy: null,
					verdict: proved ? VERDICT.proved : null,
					cause: null,
				},
			],
			suite: {
				configs: [CONFIG],
				features: [{ config: CONFIG, path: FEATURE, name: "Hang", outcome: proved ? EARL_OUTCOME.passed : EARL_OUTCOME.failed, at, generatedBy: `${actuality}.1.1`, cause: null }],
				waypoints: [],
			},
			goals: [
				{
					domain: "report",
					description: "Audit report",
					resolution: {
						goal: "report",
						verdict,
						factIds: proved ? [`${actuality}.1.2`] : [],
						plans: [{ steps: [{ stepperName: "Issue", stepName: "issueReport", gwta: "issue a report", produces: "report" }], bindings: [] }],
					},
				},
			],
		},
		{
			requirements: [{ ...REQUIREMENT, name: "Hang the door", tests: [FEATURE_CASE], targets: [], parts: [], wholes: [], verdict, stale: false }],
			tests: [judgedCase(TEST_CASE_KIND.claim), judgedCase(TEST_CASE_KIND.quorum), judgedCase(TEST_CASE_KIND.check)],
		},
	);
}
