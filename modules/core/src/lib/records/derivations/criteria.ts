/**
 * The criteria of a unification (C7): each requirement with its relations, task states and verdict (TCriteriaVerdicts), each waypoint, watched statement and
 * feature of a suite's config as a test case, and each test case a requirement names, each criterion once by its address. A goal isn't a
 * criterion: it is a goal of the logic program, which the reasoner proves backward over the steps' producer rules, and isn't asserted.
 */
import { EARL_LABEL, TEST_CASE_KIND, type TTestCaseKind, TEST_VERDICT_OF_OUTCOME, watchedTestCase, waypointTestCase } from "../../domains/earl.js";
import { CRITERION_CLASS, recordCriterionAddress, type TCriterion, type TStatingCall } from "../../domains/goal-resolution.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import type { TIndividualAddress } from "../../domains/references.js";
import type { TSourceLink } from "../../domains/source-link.js";
import { featureOfTestId, featureTestId, type TSuiteFeature } from "../domains/suite.js";
import type { TCriteriaVerdicts } from "../domains/task-state.js";
import { latestFeatures } from "./suite-runs.js";

/** What a unification lists that its criteria are drawn from: its waypoints and watched statements with their verdicts, and the runs of its
 *  suite's features, with the call each step's record states, by the record's id, of the steps that stated their verdicts. */
export type TCriteriaSources = {
	readonly waypoints: readonly { readonly outcome: string; readonly verdict: TVerdict }[];
	readonly watched: readonly { readonly standingQuery: TIndividualAddress; readonly name: string; readonly evaluatedBy: string | null; readonly verdict: TVerdict | null }[];
	readonly features: readonly TSuiteFeature[];
	readonly calls: ReadonlyMap<string, TStatingCall>;
};

/** How the criteria link files where the instance holds them: a target a requirement conforms to, by its record, and a file
 *  a record names as its source. */
export type TCriteriaLinks = { readonly target: (record: TIndividualAddress) => TSourceLink | undefined; readonly source: (sourcePath: string) => TSourceLink | undefined };
/** The links of criteria where the instance holds no files. */
export const NO_LINKS: TCriteriaLinks = { target: () => undefined, source: () => undefined };

/** The criteria of `sources` and `read`, in the order they are listed: the requirements, the waypoints, the watched statements, each
 *  feature as its latest run left it, then the test cases a requirement names. A test case listed by its kind and named by a
 *  requirement is listed once, as its kind states it, stale where an invalidation flags its latest assertion. A watched statement not yet
 *  evaluated is unknown. Each file a criterion names is linked through `links`. */
export function criteriaOf({ waypoints, watched, features, calls }: TCriteriaSources, read: TCriteriaVerdicts, links: TCriteriaLinks = NO_LINKS): TCriterion[] {
	const testOf = new Map(read.tests.map((test) => [test.id, test]));
	/** The links of a feature of a config's run: the file that declares it, and the config's file, whose id is its source path. */
	const featureLinks = (config: string, sourcePath: string | undefined): Pick<TCriterion, "source" | "subject"> => {
		const [source, subject] = [sourcePath === undefined ? undefined : links.source(sourcePath), links.source(config)];
		return { ...(source === undefined ? {} : { source }), ...(subject === undefined ? {} : { subject }) };
	};
	const NO_RELATIONS = { tests: [], targets: [], parts: [], wholes: [] };
	const testCase = (
		id: string,
		kind: TTestCaseKind,
		name: string,
		verdict: TVerdict,
		linked: Pick<TCriterion, "source" | "subject" | "generatedBy" | "inRead"> = {},
	): TCriterion => {
		const record = { persistedAs: EARL_LABEL.testCase, id };
		const part = testOf.get(id);
		const { generatedBy: stated, ...links } = linked;
		const generatedBy = part?.latest?.generatedBy ?? stated;
		const statedBy = generatedBy === undefined ? undefined : calls.get(generatedBy);
		const invalidation = part?.latest?.invalidation ?? null;
		return {
			address: recordCriterionAddress(record),
			record,
			class: CRITERION_CLASS.testCase,
			kind,
			name,
			verdict,
			stale: part?.stale ?? false,
			...NO_RELATIONS,
			...links,
			...(generatedBy === undefined ? {} : { generatedBy }),
			...(statedBy === undefined ? {} : { statedBy }),
			...(invalidation === null ? {} : { invalidation }),
		};
	};
	const listed: TCriterion[] = [
		...read.requirements.map(({ persistedAs, id, name, tests, targets, parts, wholes, verdict, stale, inRead, taskStates, actionStatus, outdated }): TCriterion => {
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
				...(actionStatus === undefined ? {} : { actionStatus }),
				...(inRead === undefined ? {} : { inRead }),
				...(outdated === undefined ? {} : { outdated }),
			};
		}),
		...waypoints.map(({ outcome, verdict }) => testCase(waypointTestCase(outcome).id, TEST_CASE_KIND.waypoint, outcome, verdict)),
		...watched.map(({ standingQuery, name, evaluatedBy, verdict }) =>
			testCase(watchedTestCase(standingQuery.id).id, TEST_CASE_KIND.watchedStatement, name, verdict ?? VERDICT.unknown, evaluatedBy === null ? {} : { generatedBy: evaluatedBy }),
		),
		...latestFeatures(features).map(({ config, path, name, sourcePath, outcome, generatedBy }, _, latest) =>
			testCase(
				featureTestId({ config, path, name }),
				TEST_CASE_KIND.feature,
				latest.some((one) => one.config === config && one.path === path && one.name !== name) ? `${path}: ${name}` : path,
				TEST_VERDICT_OF_OUTCOME[outcome],
				{ ...featureLinks(config, sourcePath), generatedBy },
			),
		),
		...read.tests.map(({ id, kind, name, sourcePath, verdict, inRead }) =>
			testCase(id, kind, name, verdict, {
				...(kind === TEST_CASE_KIND.feature ? featureLinks(featureOfTestId(id).config, sourcePath) : {}),
				...(inRead === undefined ? {} : { inRead }),
			}),
		),
	];
	const first = new Map<string, TCriterion>();
	for (const criterion of listed) if (!first.has(criterion.address)) first.set(criterion.address, criterion);
	return [...first.values()];
}
