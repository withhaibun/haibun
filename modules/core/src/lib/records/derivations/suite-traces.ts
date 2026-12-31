/**
 * What the features of a suite's configs read and wrote as each last ran with a trace, by the config and the file of each.
 */
import { traceOfFile, type TStoredTrace } from "../../actuality/derivations/trace-records.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { recordCriterionAddress } from "../../domains/goal-resolution.js";
import { featureTestId, type TFeatureTest } from "../domains/suite.js";

/** What a feature read and wrote as it last ran with a trace, with the feature. */
export type TSuiteTrace = TFeatureTest & TStoredTrace;

/** The address of a feature's criterion, which the unification states its verdict under. */
export const featureCriterion = (feature: TFeatureTest): string => recordCriterionAddress({ persistedAs: EARL_LABEL.testCase, id: featureTestId(feature) });

/** Returns the trace of each file of `traces`, the traces of one config, with those of a file that holds several features taken together. */
export const tracesOfFiles = (traces: readonly TStoredTrace[]): TStoredTrace[] => [
	...traces
		.reduce((files, trace) => {
			const earlier = files.get(trace.path);
			return files.set(trace.path, earlier === undefined ? trace : traceOfFile(earlier, trace));
		}, new Map<string, TStoredTrace>())
		.values(),
];
