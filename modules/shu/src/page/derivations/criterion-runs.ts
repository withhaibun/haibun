/**
 * The steps a page may start that work toward a criterion of the unification: the step that ensures a waypoint, and the step that starts the
 * feature tests a requirement's verdict is judged by. A criterion's row offers its own, and its path those of the tests it is judged by too.
 */
import { recordCriterionAddress, type TCriterion, type TUnification, type TWaypointEntry } from "@haibun/core/lib/domains/goal-resolution.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import type { TStepDefinition } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { pageConcern, type TPageConcern } from "../../domains/concern-targets.js";
import { testsRunsOf } from "./unification-plan.js";

/** A step a reader starts from a criterion's row: the control's target, what the control shows, its accessible name where that differs, the step
 *  with its arguments, and the addresses of the criteria whose verdict the step gives. */
export type TCriterionRun = {
	readonly concern: TPageConcern;
	readonly shows: string;
	readonly named?: string;
	readonly method: string;
	readonly args: Record<string, unknown>;
	readonly judges: readonly string[];
};

/** A config as a criterion's entry names it: its directory and its file. */
export const configShown = (config: string): string => config.split("/").slice(-2).join("/");

/** The label of the control that runs the feature tests of a criterion that the config at `config` declares. */
export const runTestsLabel = (config: string): string => `Run its tests in ${config}`;

/** What the control that ensures a waypoint's outcome shows. */
export const ENSURE_SAID = "Ensure";

/** The accessible name of the control that ensures a waypoint's outcome. */
export const ensureRunLabel = (outcome: string): string => `${ENSURE_SAID} ${outcome}`;

/** The entries of a unification that its criteria's controls are read from, each by its criterion's address. */
export type TRunSources = { readonly criteria: ReadonlyMap<string, TCriterion>; readonly waypoints: ReadonlyMap<string, TWaypointEntry> };

/** Returns the entries of `u` that its criteria's controls are read from. */
export const runSourcesOf = (u: Pick<TUnification, "criteria" | "waypoints">): TRunSources => ({
	criteria: new Map(u.criteria.map((criterion) => [criterion.address, criterion])),
	waypoints: new Map(u.waypoints.map((waypoint) => [recordCriterionAddress(waypointTestCase(waypoint.outcome)), waypoint])),
});

/** The step that ensures the waypoint at `address`; none where no waypoint is there, or where it takes arguments, which its row's own form asks for. */
function ensureRuns(address: string, { waypoints }: TRunSources): TCriterionRun[] {
	const waypoint = waypoints.get(address);
	if (waypoint === undefined || waypoint.paramSlots.length > 0) return [];
	const { outcome, method, args } = waypoint;
	return [{ concern: pageConcern("waypoint-run", outcome), shows: ENSURE_SAID, named: ensureRunLabel(outcome), method, args, judges: [address] }];
}

/** Returns the steps a criterion's row offers to start, through the steps the page may call: the one that ensures it where it is a waypoint, and one for
 *  each config that declares feature tests it is judged by. A feature is judged by its own run. */
export function runsOf({ address, tests }: Pick<TCriterion, "address" | "tests">, sources: TRunSources, steps: readonly TStepDefinition[]): TCriterionRun[] {
	const judging = [address, ...tests].flatMap((one) => sources.criteria.get(one) ?? []);
	const testRuns = testsRunsOf(judging, steps).map(({ config, method, args, judges }) => ({
		concern: pageConcern("unification-run-tests", `${address} ${config}`),
		shows: runTestsLabel(configShown(config)),
		method,
		args,
		judges,
	}));
	return [...ensureRuns(address, sources), ...testRuns];
}

/** Returns the steps to start that work toward a criterion: those of its row, and the one that ensures each waypoint it is judged by. */
export const runsToward = (criterion: Pick<TCriterion, "address" | "tests">, sources: TRunSources, steps: readonly TStepDefinition[]): TCriterionRun[] => [
	...runsOf(criterion, sources, steps),
	...criterion.tests.flatMap((test) => ensureRuns(test, sources)),
];
