/**
 * The facts of the whole feature, which `src/rules/whole-feature.n3` reads, what its query's quads state of them, and the path a review of the features follows, which is the
 * order the features run in.
 */
import { DataFactory } from "n3";
import type { NamedNode, Quad } from "@rdfjs/types";
import { featureOrder, orderByReads } from "@haibun/core/lib/actuality/derivations/feature-currency.js";
import { isFileKey } from "@haibun/core/lib/actuality/derivations/store-keys.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import type { TFeatureReach, TReviewStop, TShared } from "@haibun/core/lib/domains/whole-feature.js";
import { REACHED } from "@haibun/core/lib/domains/whole-feature.js";
import type { TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import { featureCriterion, tracesOfFiles, type TSuiteTrace } from "@haibun/core/lib/records/derivations/suite-traces.js";
import { REASONER_NAMESPACE } from "../domains/reasoning.js";
import { DIFFERENT_BUILDS } from "../domains/logic.js";
import { listItems, literalOf, pattern, patternText, termIn } from "./n3.js";
import { domainIri } from "./goal-rules.js";

const h = termIn(REASONER_NAMESPACE);
/** The terms of the whole feature, as `src/rules/whole-feature.n3` names them. */
const T = { traced: h("traced"), concern: h("concern"), linking: h("linking"), generated: h(REACHED.generated), used: h(REACHED.used), reaches: h("reaches") };
const yes = literalOf(true);

/** What a feature reached of what the graph draws, under each relation. */
export type TReachedBy = { readonly criterion: string } & Readonly<Record<keyof typeof REACHED, readonly TShared[]>>;

const nodeOf = (kind: string, key: string): NamedNode => DataFactory.namedNode(`${REASONER_NAMESPACE}${kind}/${encodeURIComponent(key)}`);
const featureIri = (criterion: string): NamedNode => nodeOf("feature", criterion);
const sharedIri = (shared: TShared): NamedNode => ("concern" in shared ? domainIri(shared.concern) : nodeOf("record", JSON.stringify(shared.record)));

/** Returns the facts of the features `reached` states among the `shared` concerns and records, each of which links the features that reach it. */
export function wholeFeatureFacts(shared: readonly TShared[], reached: readonly TReachedBy[]): string {
	return [
		...shared.flatMap((one) => [pattern(sharedIri(one), T.linking, yes), ...("concern" in one ? [pattern(sharedIri(one), T.concern, yes)] : [])]),
		...reached.flatMap((feature) => [
			pattern(featureIri(feature.criterion), T.traced, yes),
			...Object.values(REACHED).flatMap((did) => feature[did].map((one) => pattern(featureIri(feature.criterion), T[did], sharedIri(one)))),
		]),
	]
		.map(patternText)
		.join("\n");
}

/** Returns what each feature reaches, as the query's quads state it of the features and of what they share that the facts named. */
export function featureReachesOf(quads: readonly Quad[], shared: readonly TShared[], reached: readonly TReachedBy[]): TFeatureReach[] {
	const features = new Map(reached.map(({ criterion }) => [featureIri(criterion).value, criterion]));
	const sharing = new Map(shared.map((one) => [sharedIri(one).value, one]));
	return quads.flatMap(({ subject, predicate, object }) => {
		if (!predicate.equals(T.reaches)) return [];
		const [relation, of] = listItems(quads, object);
		const did = Object.values(REACHED).find((one) => relation?.equals(T[one]));
		if (did === undefined || of === undefined) throw new Error(`a feature of the reasoner's whole feature doesn't state what it did with what it reaches. ${DIFFERENT_BUILDS}`);
		return [{ criterion: valueAt(features, subject.value, "the features of the facts"), did, of: valueAt(sharing, of.value, "what the features of the facts share") }];
	});
}

// C-DECISION: two configs run in processes and stores of their own, so what the files of the host state orders them, as a suite orders its lanes, and the traces of one config order its features. Where neither
// gives an order, configs and features stand by their names, which each reader's path shares.
/** Returns the path a review of `features` follows: each config in turn, with its features in the order that `traces`, what each read and wrote as it last ran, gives. */
export function reviewPathOf(features: readonly TSuiteFeature[], traces: readonly TSuiteTrace[]): TReviewStop[] {
	const byConfig = Map.groupBy(features, ({ config }) => config);
	const filesOf = Map.groupBy(traces, ({ config }) => config);
	const filed = (config: string, did: keyof typeof REACHED): Set<string> => new Set((filesOf.get(config) ?? []).flatMap((trace) => Object.keys(trace[did]).filter(isFileKey)));
	const configs = orderByReads([...byConfig.keys()].sort(), (writer, reader) => {
		const written = filed(writer, REACHED.generated);
		return [...filed(reader, REACHED.used)].filter((key) => written.has(key));
	});
	return configs.flatMap(({ path: config }) => {
		const atPath = Map.groupBy(byConfig.get(config) ?? [], ({ path }) => path);
		const criteriaAt = (paths: readonly string[]): string[] => paths.flatMap((path) => (atPath.get(path) ?? []).map(featureCriterion));
		return featureOrder([...atPath.keys()].sort(), tracesOfFiles(filesOf.get(config) ?? [])).flatMap(({ path, after, among }) => {
			const stop = { after: criteriaAt(Object.keys(after).filter((writer) => !among.includes(writer))), among: criteriaAt(among) };
			return criteriaAt([path]).map((criterion) => ({ criterion, ...stop }));
		});
	});
}
