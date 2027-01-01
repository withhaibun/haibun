/**
 * The unification a test gives a view, as the step that shows it returns it: every field the schema declares, empty
 * except those the test states.
 */
import type { z } from "zod";
import { UnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { criteriaOf, NO_LINKS, type TCriteriaLinks, type TCriteriaSources } from "@haibun/core/lib/records/derivations/criteria.js";
import type { TCriteriaVerdicts } from "@haibun/core/lib/records/domains/task-state.js";
import { NO_FEATURES } from "@haibun/core/lib/domains/whole-feature.js";
import { HYPERMEDIA, TRACE_SEQ_PATH } from "@haibun/core/lib/domains/protocol.js";

/** The unification as the step that shows it returns it, before a reader parses it. */
export type TOffered = z.input<typeof UnificationSchema>;
/** A plan toward a goal, as the unification states it. */
export type TOfferedPlan = TOffered["goals"][number]["resolution"]["plans"][number];
/** A step the unification offers. */
type TOfferedStep = TOffered["forward"][number];

/** The criteria read that states no requirement and no test case. */
export const NO_CRITERIA: TCriteriaVerdicts = { requirements: [], tests: [] };

/** Returns the unification of the actuality `actuality`, empty except what `offered` states, with the criteria `criteriaOf` derives from
 *  its waypoints, watched statements, suite's features and goals and from `read`, each file linked through `links` and each step's call from `calls`, where `offered`
 *  doesn't state its criteria. */
export const offeredSteps = (
	actuality: string,
	offered: Partial<TOffered> = {},
	read: TCriteriaVerdicts = NO_CRITERIA,
	links: TCriteriaLinks = NO_LINKS,
	calls: TCriteriaSources["calls"] = new Map(),
): TOffered => {
	const stated = {
		actuality,
		findings: [],
		satisfiedDomains: [],
		satisfiedFacts: {},
		composites: {},
		waypoints: [],
		watched: [],
		features: [],
		criteria: [],
		requirementClasses: [],
		unjudged: [],
		wholeFeature: NO_FEATURES,
		suite: { configs: [], features: [], waypoints: [] },
		forward: [],
		goals: [],
		...offered,
	};
	if (offered.criteria !== undefined) return stated;
	const { waypoints, watched, suite } = UnificationSchema.parse(stated);
	return { ...stated, criteria: criteriaOf({ waypoints, watched, features: suite.features, calls }, read, links) };
};

/** Returns the step `stepperName`'s `stepName` as the unification offers it: ready to run, with an empty list of inputs, returning `outputs`. */
export const offeredStep = (stepperName: string, stepName: string, outputs: string[]): TOfferedStep => ({
	method: `${stepperName}-${stepName}`,
	stepperName,
	stepName,
	inputDomains: [],
	outputDomains: outputs,
	readyToRun: true,
	capability: `${stepperName}:${stepName}`,
});

/** Returns a goal of the domain `domain` whose verdict is unknown, with an empty list of facts and of plans. */
export const unknownGoal = (domain: string): TOffered["goals"][number] => ({
	domain,
	description: domain,
	resolution: { goal: domain, verdict: "unknown", factIds: [], plans: [] },
});

/** Returns what dispatch adds to the products of a step whose domain `domain` the component `component` shows, as
 *  `augmentViewHypermedia` adds it: the trace and the markers, which name the component and the pane that show them. */
export const dispatchMarkers = (domain: string, component: string): Record<string, unknown> => ({
	[TRACE_SEQ_PATH]: [0, 1],
	[HYPERMEDIA.TYPE]: component,
	[HYPERMEDIA.SUMMARY]: domain,
	[HYPERMEDIA.DESCRIPTION]: domain,
	[HYPERMEDIA.COMPONENT]: component,
	[HYPERMEDIA.VIEW]: domain,
	[HYPERMEDIA.LINKS]: {},
});
