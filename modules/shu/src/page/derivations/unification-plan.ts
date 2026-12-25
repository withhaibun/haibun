/**
 * What works toward what an address names: the steps that produce a record of its type, where the unification lists no entry for it, and the runs of the
 * feature tests a criterion's verdict is judged by, through the step that starts a run of a config's features.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { DOMAIN_FILE_PATH } from "@haibun/core/lib/domains/domains.js";
import { TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import type { TCriterion, TForwardAffordance } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { RUN_DOMAIN, featureOfTestId, runOfFeatures } from "@haibun/core/lib/records/domains/suite.js";
import type { TStepDefinition } from "@haibun/core/lib/steps/domains/step-discovery.js";

/** The type a planned record's typed CURIE names: the part before its first colon, since a type's name holds none, or the whole of a domain's name. */
export const typeOfPlan = (plan: string): string => itemAt(plan.split(":"), 0);

/** The methods of the steps among `forward`, the steps the page may call, that return a domain which persists as the type `plan` names. The
 *  unification leaves out a goal that one of them reaches alone, since the step itself is on offer. */
export const producersOf = (forward: readonly Pick<TForwardAffordance, "method" | "outputDomains">[], plan: string, typeOfDomain: (domain: string) => string): TStepMethod[] =>
	forward.filter(({ outputDomains }) => outputDomains.some((domain) => typeOfDomain(domain) === typeOfPlan(plan))).map(({ method }) => method);

/** What a path states where it plans no path to the record `plan` and the page may call no step that produces its type. */
export const noPathSaid = (plan: string): string =>
	`no criterion names ${plan}, and this page may call no step that produces a ${typeOfPlan(plan)}, so the unification plans no path to it`;

/** What a path states before the steps that each produce a record of the type `plan` names. */
export const producedDirectlySaid = (plan: string): string => `no criterion names ${plan}, and each of these steps produces a ${typeOfPlan(plan)} on its own:`;

/** What an entry's column states where no declared step works toward the entry. */
export const NO_PATH_SAID = "Nothing is known to reach it.";

/** How many paths reach an entry, in words. */
export const waysToReach = (count: number): string => (count === 1 ? "1 way to reach it" : `${count} ways to reach it`);
/** What a reader does with the paths of a proved entry, and of one that isn't. */
export const RUN_AGAIN_SAID = "It is proved. A path runs again what proves it.";
export const PICK_ONE_SAID = "Start one: its first step opens in the actions bar, which asks for any input.";
/** The path at `index` as its card names it where the page can't start it. */
export const pathSaid = (index: number): string => `Path ${index + 1}`;
/** What precedes the action the page lacks to start the paths at `indexes`, of `count` paths. */
export const needsSaid = (indexes: readonly number[], count: number): string =>
	indexes.length === count
		? count === 1
			? "It needs an action this page lacks:"
			: "Each needs an action this page lacks:"
		: `${indexes.map(pathSaid).join(", ")} ${indexes.length === 1 ? "needs" : "need"} an action this page lacks:`;

/** A run of a requirement's feature tests in one config: the config's file, the step that runs them, its arguments, and the address of each criterion it runs. */
export type TTestsRun = { readonly config: string; readonly method: string; readonly args: Record<string, string>; readonly judges: readonly string[] };

/** The runs of the feature tests among `tests`, the criteria a requirement's verdict is judged by, one for each config that declares them, through the step among `steps` that starts a
 *  run of a config's features matching a filter, found by its products and the domains of its two parameters. None where no step
 *  starts one. */
export function testsRunsOf(tests: readonly Pick<TCriterion, "address" | "kind" | "record">[], steps: readonly TStepDefinition[]): TTestsRun[] {
	const runner = steps.find(({ contract, paramDomains }) => {
		const domains: readonly string[] = Object.values(paramDomains);
		return contract?.products === RUN_DOMAIN.started && domains.length === 2 && domains.includes(DOMAIN_FILE_PATH) && domains.includes(RUN_DOMAIN.featureFilter);
	});
	if (runner === undefined) return [];
	const paramOf = (domain: string): string => {
		const [param] = Object.entries(runner.paramDomains).find(([, held]) => held === domain) ?? [];
		if (param === undefined) throw new Error(`the step ${runner.method} states no parameter of ${domain}`);
		return param;
	};
	const features = tests.flatMap(({ address, kind, record }) => (kind === TEST_CASE_KIND.feature && record !== undefined ? [{ address, ...featureOfTestId(record.id) }] : []));
	const configs = [...new Set(features.map(({ config }) => config))];
	return configs.map((config) => {
		const run = features.filter((feature) => feature.config === config);
		const { where, filter } = runOfFeatures(
			config,
			run.map(({ path }) => path),
		);
		return { config, method: runner.method, judges: run.map(({ address }) => address), args: { [paramOf(DOMAIN_FILE_PATH)]: where, [paramOf(RUN_DOMAIN.featureFilter)]: filter } };
	});
}

/** The label of the control that starts the path at `index`. */
export const startPathSaid = (index: number): string => `Start path ${index + 1}`;
