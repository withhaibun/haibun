/** A unification that lists one entry of each kind, for a test of what every kind of entry has in common. A section that joins the unification has no entry
 *  here until one is stated, which `ENTRY_OF` requires. */
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { CRITERION_CLASS, recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { NO_LINKS } from "@haibun/core/lib/records/derivations/criteria.js";
import { RUN_DOMAIN, featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TEntrySection, WHOLE } from "../page/derivations/unification-entries.js";
import { stepNames } from "./setup.js";
import { offeredSteps, type TOffered } from "./unification-fixture.js";

const CONFIG = "suite/tests/config.json";
const FEATURE = "/features/hang.feature";
const FEATURE_NAME = "Hang";
const REQUIREMENT = { persistedAs: "Action", id: "hang" };
const FEATURE_CASE = { persistedAs: EARL_LABEL.testCase, id: featureTestId({ config: CONFIG, path: FEATURE, name: FEATURE_NAME }) };
const ENSURE = stepMethodName("Acts", "ensure");

/** The step that starts a run of a config's features, which is a path to each entry a feature judges. */
export const RUN_TESTS = {
	...stepNames("TestRunnerStepper", "runTests"),
	pattern: "run tests {where} matching {filter}",
	paramDomains: { where: RUN_DOMAIN.place, filter: RUN_DOMAIN.featureFilter },
	contract: { read: false as const, products: RUN_DOMAIN.started },
};

/** The step a watched statement calls, and the step that stated the latest verdict of each other test case. */
const READS = { ...stepNames("Doors", "isSet"), pattern: "variable door is set" };
const STATES = {
	[TEST_CASE_KIND.claim]: { ...stepNames("Doors", "correctClaim"), pattern: "correct the claim" },
	[TEST_CASE_KIND.quorum]: { ...stepNames("Doors", "attestDoor"), pattern: "attest the door" },
	[TEST_CASE_KIND.check]: { ...stepNames("Doors", "checkDoor"), pattern: "check the door" },
};

/** The steps the entries' paths start with, as actuality declares them. */
export const PATH_STEPS = [
	RUN_TESTS,
	{ ...stepNames("Acts", "ensure"), pattern: "ensure {outcome}" },
	{ ...stepNames("Issue", "issueReport"), pattern: "issue a report" },
	READS,
	...Object.values(STATES),
];

const judged = (kind: string) => ({ persistedAs: EARL_LABEL.testCase, id: `urn:${kind}` });

/** The entry of each section but the whole feature's, whose path is its features' own: its address, its name, the step its path ends with, and the address of the test case
 *  its path runs through where another entry decides it. */
export const ENTRY_OF: Record<Exclude<TEntrySection, typeof WHOLE>, { readonly address: string; readonly name: string; readonly starts: string; readonly through?: string }> = {
	[CRITERION_CLASS.requirement]: { address: recordCriterionAddress(REQUIREMENT), name: "Hang the door", starts: RUN_TESTS.method, through: recordCriterionAddress(FEATURE_CASE) },
	[TEST_CASE_KIND.waypoint]: { address: recordCriterionAddress(waypointTestCase("Door hung")), name: "Door hung", starts: ENSURE },
	[TEST_CASE_KIND.watchedStatement]: { address: recordCriterionAddress(watchedTestCase("q1")), name: "the door", starts: READS.method },
	[TEST_CASE_KIND.feature]: { address: recordCriterionAddress(FEATURE_CASE), name: FEATURE, starts: RUN_TESTS.method },
	[TEST_CASE_KIND.claim]: { address: recordCriterionAddress(judged(TEST_CASE_KIND.claim)), name: "a claim", starts: STATES[TEST_CASE_KIND.claim].method },
	[TEST_CASE_KIND.quorum]: { address: recordCriterionAddress(judged(TEST_CASE_KIND.quorum)), name: "a quorum", starts: STATES[TEST_CASE_KIND.quorum].method },
	[TEST_CASE_KIND.check]: { address: recordCriterionAddress(judged(TEST_CASE_KIND.check)), name: "a check", starts: STATES[TEST_CASE_KIND.check].method },
	goal: { address: "report", name: "Audit report", starts: stepMethodName("Issue", "issueReport") },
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
		latest: { generatedBy: `${actuality}.2.${Object.keys(STATES).indexOf(kind)}`, invalidation: null },
	});
	const evaluatedBy = `${actuality}.3.1`;
	const calls = new Map([
		[evaluatedBy, { method: READS.method, line: READS.pattern }],
		...Object.values(STATES).map(({ method, pattern }, at) => [`${actuality}.2.${at}`, { method, line: pattern }] as const),
	]);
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
					statement: READS.pattern,
					evaluatedBy,
					verdict: proved ? VERDICT.proved : null,
					cause: null,
				},
			],
			suite: {
				configs: [CONFIG],
				features: [
					{ config: CONFIG, path: FEATURE, name: FEATURE_NAME, outcome: proved ? EARL_OUTCOME.passed : EARL_OUTCOME.failed, at, generatedBy: `${actuality}.1.1`, cause: null },
				],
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
		NO_LINKS,
		calls,
	);
}
