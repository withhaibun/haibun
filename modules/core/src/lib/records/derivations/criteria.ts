/**
 * The criteria of a unification (C7): each requirement with its relations, task states and verdict (TCriteriaVerdicts), each waypoint, watched statement and
 * feature of a suite's config as a test case, each test case a requirement names, and each goal, each criterion once by its address.
 */
import { EARL_LABEL, TEST_CASE_KIND, TEST_VERDICT_OF_OUTCOME, watchedTestCase, waypointTestCase } from "../../domains/earl.js";
import { CRITERION_CLASS, GOAL_KIND, goalCriterionAddress, recordCriterionAddress, type TCriterion, type TCriterionKind } from "../../domains/goal-resolution.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import type { TIndividualAddress } from "../../domains/references.js";
import type { TSourceLink } from "../../domains/source-link.js";
import type { TSuiteFeature } from "../domains/suite.js";
import type { TCriteriaVerdicts } from "../domains/task-state.js";
import { featureOfTestId, featureTestId, latestFeatures } from "./suite-runs.js";

/** What a unification lists that its criteria are drawn from: its waypoints and watched statements with their verdicts, the runs of its
 *  suite's features, and its goals with their resolutions' verdicts. */
export type TCriteriaSources = {
	readonly waypoints: readonly { readonly outcome: string; readonly verdict: TVerdict }[];
	readonly watched: readonly { readonly standingQuery: TIndividualAddress; readonly name: string; readonly verdict: TVerdict | null }[];
	readonly features: readonly TSuiteFeature[];
	readonly goals: readonly { readonly domain: string; readonly resolution: { readonly verdict: TVerdict } }[];
};

/** How the criteria link files where the instance holds them: a target a requirement conforms to, by its record, and a feature of a
 *  config's run, by the config's URL and the feature's path, with the file that declares it and the config's file it is asserted of. */
export type TCriteriaLinks = {
	readonly target: (record: TIndividualAddress) => TSourceLink | undefined;
	readonly feature: (config: string, path: string) => Pick<TCriterion, "source" | "subject">;
};
/** The links of criteria where the instance holds no files. */
export const NO_LINKS: TCriteriaLinks = { target: () => undefined, feature: () => ({}) };

/** The criteria of `sources` and `read`, in the order they are listed: the requirements, the waypoints, the watched statements, each
 *  feature as its latest run left it, the test cases a requirement names, then the goals. A test case listed by its kind and named by a
 *  requirement is listed once, as its kind states it, stale where an invalidation flags its latest assertion. A watched statement not yet
 *  evaluated is unknown. Each file a criterion names is linked through `links`. */
export function criteriaOf({ waypoints, watched, features, goals }: TCriteriaSources, read: TCriteriaVerdicts, links: TCriteriaLinks = NO_LINKS): TCriterion[] {
	const staleOf = new Map(read.tests.map(({ id, stale }) => [id, stale]));
	const NO_RELATIONS = { tests: [], targets: [], parts: [], wholes: [] };
	const testCase = (id: string, kind: TCriterionKind, name: string, verdict: TVerdict, linked: Pick<TCriterion, "source" | "subject"> = {}): TCriterion => {
		const record = { persistedAs: EARL_LABEL.testCase, id };
		return { address: recordCriterionAddress(record), record, class: CRITERION_CLASS.testCase, kind, name, verdict, stale: staleOf.get(id) ?? false, ...NO_RELATIONS, ...linked };
	};
	const listed: TCriterion[] = [
		...read.requirements.map(({ persistedAs, id, name, tests, targets, parts, wholes, verdict, stale, taskStates }): TCriterion => {
			const record = { persistedAs, id };
			const linked = targets.map((target) => {
				const source = links.target(target);
				return { record: { persistedAs: target.persistedAs, id: target.id }, ...(source === undefined ? {} : { source }) };
			});
			return {
				address: recordCriterionAddress(record),
				record,
				class: CRITERION_CLASS.requirement,
				name,
				verdict,
				stale,
				tests: tests.map(recordCriterionAddress),
				targets: linked,
				parts: parts.map(recordCriterionAddress),
				wholes: wholes.map(recordCriterionAddress),
				...(taskStates === undefined ? {} : { taskStates: [...taskStates] }),
			};
		}),
		...waypoints.map(({ outcome, verdict }) => testCase(waypointTestCase(outcome).id, TEST_CASE_KIND.waypoint, outcome, verdict)),
		...watched.map(({ standingQuery, name, verdict }) => testCase(watchedTestCase(standingQuery.id).id, TEST_CASE_KIND.watchedStatement, name, verdict ?? VERDICT.unknown)),
		...latestFeatures(features).map(({ config, path, outcome }) =>
			testCase(featureTestId(config, path), TEST_CASE_KIND.feature, path, TEST_VERDICT_OF_OUTCOME[outcome], links.feature(config, path)),
		),
		...read.tests.map(({ id, kind, name, verdict }) => {
			const feature = kind === TEST_CASE_KIND.feature ? featureOfTestId(id) : undefined;
			return testCase(id, kind, name, verdict, feature === undefined ? {} : links.feature(feature.config, feature.path));
		}),
		...goals.map(({ domain, resolution }): TCriterion => {
			return { address: goalCriterionAddress(domain), class: CRITERION_CLASS.testCase, kind: GOAL_KIND, name: domain, verdict: resolution.verdict, stale: false, ...NO_RELATIONS };
		}),
	];
	const first = new Map<string, TCriterion>();
	for (const criterion of listed) if (!first.has(criterion.address)) first.set(criterion.address, criterion);
	return [...first.values()];
}
