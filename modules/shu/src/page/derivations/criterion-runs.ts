/**
 * The steps a page may start that work toward a criterion of the unification, through each test case that decides it: the step that ensures the waypoint
 * the test case is or watches, the step that starts the feature test it is, or else the step that stated its latest verdict. Each is a path to the criterion, of one step.
 */
import { CRITERION_CLASS, recordCriterionAddress, type TCriterion, type TUnification, type TWaypointEntry } from "@haibun/core/lib/domains/goal-resolution.js";
import { waypointTestCase, watchedTestCase } from "@haibun/core/lib/domains/earl.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TStepDefinition } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { testsRunsOf } from "./unification-plan.js";

/** A step that works toward a criterion: what it does, in words or by its line, the step with its arguments, and the addresses of the criteria whose verdict it gives. */
export type TCriterionRun = {
	readonly said: { readonly text: string } | { readonly line: string };
	readonly method: string;
	readonly args?: Record<string, unknown>;
	readonly judges: readonly string[];
};

/** A config by its directory and its file. */
export const configShown = (config: string): string => config.split("/").slice(-2).join("/");

/** What the step that runs a criterion's feature tests in the config `config` does. */
export const runTestsLabel = (config: string): string => `Run its tests in ${config}`;

/** What the step that ensures a waypoint's outcome does. */
export const ensureRunLabel = (outcome: string): string => `Ensure ${outcome}`;

/** The entries of a unification that the steps toward its criteria are read from, each by its criterion's address. */
export type TRunSources = { readonly criteria: ReadonlyMap<string, TCriterion>; readonly waypoints: ReadonlyMap<string, TWaypointEntry> };

/** Returns the entries of `u` that the steps toward its criteria are read from. A watched statement that states a waypoint's outcome is reached as the waypoint is. */
export function runSourcesOf(u: Pick<TUnification, "criteria" | "waypoints" | "watched">): TRunSources {
	const waypoints = new Map(u.waypoints.map((waypoint) => [waypoint.outcome, waypoint]));
	const watched = u.watched.flatMap(({ standingQuery, statement }) => {
		const waypoint = waypoints.get(statement);
		return waypoint === undefined ? [] : [[recordCriterionAddress(watchedTestCase(standingQuery.id)), waypoint] as const];
	});
	return {
		criteria: new Map(u.criteria.map((criterion) => [criterion.address, criterion])),
		waypoints: new Map([...[...waypoints].map(([outcome, waypoint]) => [recordCriterionAddress(waypointTestCase(outcome)), waypoint] as const), ...watched]),
	};
}

/** The way from each test case that decides a criterion to the criterion: the test's address, that of each part it decides, from the innermost, and the
 *  criterion's. A test case decides itself, and a requirement is decided by its tests and by those of its parts. A test case two parts name has the way of the first. */
export function decidingWays({ address }: Pick<TCriterion, "address">, criteria: ReadonlyMap<string, TCriterion>): ReadonlyMap<string, readonly string[]> {
	const ways = new Map<string, readonly string[]>();
	const seen = new Set<string>();
	const walk = (at: string, toward: readonly string[]): void => {
		if (seen.has(at)) return;
		seen.add(at);
		const criterion = criteria.get(at);
		if (criterion === undefined) throw new Error(`the criterion ${address} is decided through ${at}, which the unification doesn't list`);
		const way = [at, ...toward];
		if (criterion.class === CRITERION_CLASS.testCase) ways.set(at, way);
		for (const decides of [...criterion.tests, ...criterion.parts]) walk(decides, way);
	};
	walk(address, []);
	return ways;
}

/** Returns the steps that work toward a criterion, through the test cases that decide it: the one that ensures each waypoint among them, whose form asks for
 *  the values its line takes, one for each config that declares a feature among them, and for each other test case the step that stated its latest verdict,
 *  once for each step, whose form asks for its inputs. */
export function runsToward(criterion: Pick<TCriterion, "address">, { criteria, waypoints }: TRunSources, steps: readonly TStepDefinition[]): TCriterionRun[] {
	const deciding = [...decidingWays(criterion, criteria).keys()];
	const ensures = deciding.flatMap((judge) =>
		[waypoints.get(judge) ?? []].flat().map(({ outcome, method, args }) => ({ said: { text: ensureRunLabel(outcome) }, method, args, judges: [judge] })),
	);
	const testRuns = testsRunsOf(
		deciding.flatMap((judge) => criteria.get(judge) ?? []),
		steps,
	).map(({ config, method, args, judges }) => ({ said: { text: runTestsLabel(configShown(config)) }, method, args, judges }));
	const reached = new Set([...ensures, ...testRuns].flatMap(({ judges }) => judges));
	const stated = deciding.flatMap((judge) => {
		const statedBy = reached.has(judge) ? undefined : criteria.get(judge)?.statedBy;
		return statedBy === undefined || !steps.some(({ method }) => method === statedBy.method) ? [] : [{ ...statedBy, judge }];
	});
	const again = [...new Set(stated.map(({ method }) => method))].map((method) => {
		const calls = stated.filter((call) => call.method === method);
		return { said: { line: itemAt(calls, 0).line }, method, judges: calls.map(({ judge }) => judge) };
	});
	return [...ensures, ...testRuns, ...again];
}
