/**
 * The whole feature of the configs whose runs a caller reads: the path a review follows, and what each feature wrote and read of the concerns the steppers declare and of the records that features share.
 * The traces the suite's store holds state what each feature read and wrote, the declarations state the concerns, and the reasoner connects them and finds the concerns that no feature writes.
 */
import { DomainKeySchema, getPersistedDomains } from "@haibun/core/lib/domains/domains.js";
import type { TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { NO_FEATURES, type TShared, type TWholeFeature } from "@haibun/core/lib/domains/whole-feature.js";
import { latestFeatures } from "@haibun/core/lib/records/derivations/suite-runs.js";
import type { TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import type { TTaskReadRefusal } from "@haibun/core/lib/records/domains/task-state.js";
import { featureCriterion, type TSuiteTrace } from "@haibun/core/lib/records/derivations/suite-traces.js";
import { recordOfCurie } from "@haibun/core/lib/records/domains/unit.js";
import { addressKey, addressOf, readNamed, type TDeclaredReadPorts } from "@haibun/core/lib/records/pipelines/declared-edge-reads.js";
import { readSuiteTraces } from "@haibun/core/lib/records/pipelines/suite-traces.js";
import { featureReachesOf, reviewPathOf, wholeFeatureFacts, type TReachedBy } from "../derivations/whole-feature.js";
import { lintFindingsOf } from "../derivations/lint-rules.js";
import { RULE_SET } from "../domains/reasoning.js";
import type { TReasoner } from "../ports.js";
import { derivedOf, type THeldDerivations } from "./held-derivations.js";

/** The whole feature, and the lint's findings of the concerns that no feature tests. */
export type TWholeFeatureRead = { readonly whole: TWholeFeature; readonly findings: readonly TLintFinding[] };

/** The whole feature of an as-of read, whose features and traces are those of now. */
export const NO_WHOLE_FEATURE: TWholeFeatureRead = { whole: NO_FEATURES, findings: [] };

export class WholeFeatureReads {
	constructor(
		private readonly reasoner: TReasoner,
		private readonly ports: Pick<TDeclaredReadPorts, "store">,
		private readonly domains: Record<string, TRegisteredDomain>,
		private readonly held?: THeldDerivations,
	) {}

	/** Reads the whole feature of `features`, as a suite's runs state them, or the refusal of a read of their traces. */
	async of(features: readonly TSuiteFeature[]): Promise<TWholeFeatureRead | TTaskReadRefusal> {
		const traces = await readSuiteTraces(this.ports, features);
		if ("refused" in traces) return traces;
		const records = await this.sharedRecords(traces);
		if ("refused" in records) return records;
		// C-DECISION: a concern is a type this instance declares, so a type that another config's steppers alone declare isn't drawn. A type that records the actuality is written by every feature, so it
		// connects them all and tests nothing.
		const concerns = new Map(
			getPersistedDomains(this.domains).flatMap(({ selectors, topology }) =>
				topology.instrumentation === true ? [] : [[topology.persistedAs, { concern: DomainKeySchema.parse(selectors[0]) }] as const],
			),
		);
		const reachedOf = (types: readonly string[], keys: readonly string[]): TShared[] => [
			...types.flatMap((type) => concerns.get(type) ?? []),
			...keys.flatMap((key) => records.get(key) ?? []),
		];
		const reached = traces.map(
			(trace): TReachedBy => ({
				criterion: featureCriterion(trace),
				generated: reachedOf(trace.types.generated, Object.keys(trace.generated)),
				used: reachedOf(trace.types.used, Object.keys(trace.used)),
			}),
		);
		const shared: TShared[] = [...concerns.values(), ...records.values()];
		const quads = await derivedOf(this.reasoner, [RULE_SET.wholeFeature], RULE_SET.wholeFeatureQuery, wholeFeatureFacts(shared, reached), "the whole feature", this.held);
		return { whole: { path: reviewPathOf(latestFeatures(features), traces), reaches: featureReachesOf(quads, shared, reached) }, findings: lintFindingsOf(quads) };
	}

	/** Reads which records one feature of `traces` wrote and another read, by the key of each, of those the caller reads. A record that it doesn't read isn't named. */
	private async sharedRecords(traces: readonly TSuiteTrace[]): Promise<ReadonlyMap<string, { readonly record: TIndividualAddress }> | TTaskReadRefusal> {
		const written = new Set(traces.flatMap(({ generated }) => Object.keys(generated)));
		const keys = [...new Set(traces.flatMap(({ used }) => Object.keys(used)))].filter((key) => written.has(key));
		const read = await readNamed(this.ports, keys.flatMap((key) => recordOfCurie(key) ?? []).map(addressOf));
		return "refused" in read ? read : new Map(read.map(({ address }) => [addressKey(address), { record: address }]));
	}
}
