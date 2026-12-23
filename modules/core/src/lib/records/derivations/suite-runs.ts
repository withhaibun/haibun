/**
 * The runs a suite's store holds, derived from its EARL records: each config is a test subject of that kind, each feature a
 * test case named by its config's id and the feature's path, and each waypoint a test case named by its outcome. An assertion's result
 * states how the feature or waypoint ended, and a feature's result states why it ran or was skipped as the JSON of its cause.
 */
import { CauseSchema, type TCause } from "../../actuality/domains/feature-trace.js";
import { EARL_ASSERTION_EDGE, EarlOutcomeSchema } from "../../domains/earl.js";
import { WAYPOINT_NAMESPACE } from "../../domains/vocabularies.js";
import { referencedIds } from "../domains/unit.js";
import type { TSuiteFeature, TSuiteRuns } from "../domains/suite.js";

/** The separator between a config's id and a feature's path in the id of the feature's test case. A config's id holds none, since its segments are encoded. */
export const FEATURE_TEST_SEPARATOR = "#";

/** The id of the test case of the feature at `path` in a run of the config whose test subject's id is `config`: one path names a feature in each config. */
export const featureTestId = (config: string, path: string): string => `${config}${FEATURE_TEST_SEPARATOR}${path}`;

/** Why `id` doesn't name a feature's test case. */
export const notFeatureTestIdSaid = (id: string): string =>
	`${id} isn't the id of a feature's test case: it holds no ${FEATURE_TEST_SEPARATOR} between a config's id and a feature's path`;

/** The config's id and the feature's path `id` names, as `featureTestId` states them. */
export function featureOfTestId(id: string): { readonly config: string; readonly path: string } {
	const at = id.indexOf(FEATURE_TEST_SEPARATOR);
	if (at < 0) throw new Error(notFeatureTestIdSaid(id));
	return { config: id.slice(0, at), path: id.slice(at + FEATURE_TEST_SEPARATOR.length) };
}

/** The refusal of an assertion that links to a result the read didn't return. */
export const assertionResultMissingRefusal = (assertionId: string): string => `the assertion ${assertionId} links to a result that isn't among the results that were read`;
/** Returns the text a feature's result states of its cause. */
export const causeInfo = (cause: TCause): string => JSON.stringify(cause);

/** Returns the cause a feature's result states in `info`, or null where the result states none. Throws where the text isn't a cause. */
const causeOf = (info: unknown): TCause | null => (typeof info === "string" ? CauseSchema.parse(JSON.parse(info)) : null);

/** The record an assertion's edge names, by its id. Throws where the assertion doesn't name one. */
function namedBy(assertion: Record<string, unknown>, edge: string): string {
	const [id] = referencedIds(assertion[edge]);
	if (id === undefined) throw new Error(`the assertion ${String(assertion.id)} has no link to its ${edge}`);
	return id;
}

/** Returns the runs of `configs`, the ids of the test subjects that are configs, as `assertions` state them, with `results`, each result
 *  by its id, and `tests`, the name and the source of each test case by its id. An assertion of another subject isn't a run. */
export function suiteRunsOf(
	configs: readonly string[],
	assertions: readonly Record<string, unknown>[],
	results: ReadonlyMap<string, Record<string, unknown>>,
	tests: ReadonlyMap<string, { readonly name: string; readonly sourcePath?: string }>,
): TSuiteRuns {
	const features: TSuiteRuns["features"] = [];
	const waypoints: TSuiteRuns["waypoints"] = [];
	for (const assertion of assertions) {
		const config = namedBy(assertion, EARL_ASSERTION_EDGE.subject);
		const test = namedBy(assertion, EARL_ASSERTION_EDGE.test);
		if (!configs.includes(config)) continue;
		const result = results.get(namedBy(assertion, EARL_ASSERTION_EDGE.result));
		if (result === undefined) throw new Error(assertionResultMissingRefusal(String(assertion.id)));
		const { outcome, info } = result;
		// The read leaves out an edge to a step the caller doesn't read, so an assertion may state no step here.
		const [generatedBy] = referencedIds(assertion[EARL_ASSERTION_EDGE.wasGeneratedBy]);
		const at = String(assertion.generatedAtTime);
		const held = tests.get(test);
		if (held === undefined) throw new Error(`the assertion ${String(assertion.id)} links to the test case ${test}, which isn't among the test cases that were read`);
		if (test.startsWith(WAYPOINT_NAMESPACE)) waypoints.push({ config, waypoint: held.name, outcome: EarlOutcomeSchema.parse(outcome), at });
		else if (test.startsWith(`${config}${FEATURE_TEST_SEPARATOR}`)) {
			features.push({
				config,
				path: test.slice(config.length + FEATURE_TEST_SEPARATOR.length),
				...held,
				outcome: EarlOutcomeSchema.parse(outcome),
				at,
				...(generatedBy === undefined ? {} : { generatedBy }),
				cause: causeOf(info),
			});
		}
	}
	return { configs: [...configs], features, waypoints };
}

/** Each feature of `features` once, as its test case's latest assertion states it: a test case's verdict is its last run's. */
export const latestFeatures = (features: readonly TSuiteFeature[]): TSuiteFeature[] => [
	...features
		.reduce((latest, feature) => {
			const id = featureTestId(feature.config, feature.path);
			const held = latest.get(id);
			return held !== undefined && held.at >= feature.at ? latest : latest.set(id, feature);
		}, new Map<string, TSuiteFeature>())
		.values(),
];
