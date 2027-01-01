/**
 * The entries of the unification: the whole feature, and each requirement, test case and goal it lists, in the one shape every view of the unification reads. An entry states its
 * verdict and why, what it states, what it relates to, the group it stands in, and the ways to reach it. This module alone reads the unification's lists by
 * kind: a view draws an entry by its shape, so a kind that joins the unification is read here, and each view shows it as it shows the others.
 */
import { causeSaid as featureCauseSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { EARL_LABEL, TEST_CASE_KIND, watchedTestCase } from "@haibun/core/lib/domains/earl.js";
import {
	CRITERION_CLASS,
	CRITERION_FACETS,
	FACET_HOLDS,
	facetOf,
	GOAL_HOLDS,
	LINT_FINDING,
	recordCriterionAddress,
	type TBinding,
	type TCriterion,
	type TCriterionFacet,
	type TPlan,
	type TUnification,
	type TWatchedStatement,
	type TWaypointEntry,
} from "@haibun/core/lib/domains/goal-resolution.js";
import { DomainKeySchema, normalizeDomainKey } from "@haibun/core/lib/domains/domains.js";
import { PROGRAM_SYMBOL } from "@haibun/core/lib/domains/logic-symbols.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { individualRemedy, typeCollectionRemedy, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { BADGE_STATE, requirementDerivation, stepDerivation, type TBadgeDerivation, type TBadgeState } from "@haibun/core/lib/domains/state-badge.js";
import { EARL_SUBJECT, EARL_TEST_CASE, EARL_TEST_REQUIREMENT, SCHEMA_HAS_PART, WAYPOINT_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { DL_SYMBOL } from "@haibun/core/lib/records/domains/axioms.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { verdictOfEach } from "@haibun/core/lib/records/derivations/task-state.js";
import { latestFeatures } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { featureTestId, type TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import { REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { productDomains } from "@haibun/core/lib/steps/domains/contract.js";
import { StepMethodSchema, stepMethodName, type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TDomainDiscoveryInfo, TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { UNIFICATION_SECTION } from "../../domains/elements.js";
import type { TGraph } from "../domains/graph.js";
import { accessNeeded } from "./access-needed.js";
import { configShown, runSourcesOf, runsToward, type TRunSources } from "./criterion-runs.js";
import { featureAddress } from "./feature-address.js";
import { projectCriterionPath } from "./project-criterion-path.js";
import type { TNodeLinks } from "./node-links.js";
import { projectWholeFeature } from "./project-whole-feature.js";
import { projectGoalPaths } from "./project-goal-paths.js";
import { factSaid, recordSaid } from "./record-said.js";
import { invalidationDerivation } from "./state-badge.js";
import { actionStatusWord, taskStateMark, type TActionStatusWord } from "./status-mark.js";
import { inReadSaid } from "./task-states.js";
import type { TInRead, TUnjudged } from "@haibun/core/lib/records/domains/task-state.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

/** The section of the whole feature, before the criteria's, whose one entry has this as its address. */
export const WHOLE = "whole-feature";
/** The section the goals are listed in, after the criteria's. */
export const GOALS = "goal";
/** The sections of the forward direction (`forward-sections.ts`): what steps reach from what the page holds, and what they would reach with one action it lacks. */
export const FORWARD = { reachable: "reachable", lacking: "lacking" } as const;
export type TForwardSection = (typeof FORWARD)[keyof typeof FORWARD];
export type TEntrySection = typeof WHOLE | TCriterionFacet | typeof GOALS;
/** What a section is named by: the kind of its entries, or the direction it lists them for. */
export type TSectionKey = TEntrySection | TForwardSection;

/** What an entry relates to: another entry by its address, a record, a type by its label, named by the domain that persists as it, a file, or the step that asserted a fact. */
export type TRelated =
	| { readonly entry: string; readonly name: string }
	| { readonly record: TIndividualAddress; readonly name: string }
	| { readonly type: string; readonly name: string }
	| { readonly source: TSourceLink; readonly name?: string }
	| { readonly fact: string };

/** A relation of an entry: its name, the term of its vocabulary where one states it, and what it relates the entry to. */
export type TEntryRelation = { readonly relation: string; readonly term?: string; readonly to: readonly TRelated[] };

/** What an entry states of itself: a text in its medium, a line of the step language, or a relation. */
export type TEntryStatement = { readonly text: string; readonly media?: string } | { readonly line: string } | TEntryRelation;

/** One path to an entry: the step it starts with and that step's arguments, each step with its line, or what it does where the page words it, and the inputs of the last. */
export type TEntryPath = {
	readonly start: { readonly method: TStepMethod; readonly args?: Record<string, unknown> };
	readonly steps: readonly { readonly method: TStepMethod; readonly said?: { readonly line: string } | { readonly text: string } }[];
	readonly bindings: readonly TBinding[];
};

/** The ways to reach an entry, the graph that draws them together, and what the entry states where there is none. */
export type TEntryReach = { readonly paths: readonly TEntryPath[]; readonly graph: TGraph; readonly none?: string };

/** The group an entry stands in: its key, which is the address of the entry it stands beneath where it stands beneath one, and its name. */
export type TEntryGroup = { readonly key: string; readonly name: string };

export type TEntry = {
	/** What a view's address names the entry by: a criterion's address, or a goal's domain. */
	readonly address: string;
	readonly section: TSectionKey;
	/** The entry's name, which no other entry has. */
	readonly name: string;
	readonly state: TBadgeState;
	/** Why the entry holds its state, in one line. */
	readonly why: string;
	/** How far the work of the entry is, where its record states its schema.org ActionStatusType. */
	readonly work?: TActionStatusWord;
	/** What the entry's badge opens. */
	readonly derivation: TBadgeDerivation;
	/** The record a discussion of the entry's state is about, or null where it is about a statement alone. */
	readonly about: TIndividualAddress | null;
	readonly states: readonly TEntryStatement[];
	readonly relations: readonly TEntryRelation[];
	readonly group?: TEntryGroup;
	/** The ways to reach the entry, whose graph's nodes lead where `links` states. */
	readonly reach: (links: TNodeLinks) => TEntryReach;
};

/** An entry before its name is told apart from the others': the text that does so where another entry has the same name. */
type TNamed = TEntry & { readonly apart: string };

/** A section of the unification: its label, the notation of what its entries are, the types it holds and the term their class is under, what an entry of it
 *  is in one line, and its entries, in the order their states rank. */
export type TSection = {
	readonly key: TSectionKey;
	readonly label: string;
	readonly types: readonly string[];
	readonly notation?: string;
	readonly term?: string;
	readonly holds: string;
	readonly entries: readonly TEntry[];
	/** The records of its types that it doesn't list, since they conform to no test. */
	readonly unjudged?: readonly TUnjudgedType[];
};

/** The records of a type that name no test: how many, and how many of them each status of work holds. */
export type TUnjudgedType = { readonly type: string; readonly total: number; readonly work: readonly string[] };

/** What the entries read of the page beside the unification: the type a domain persists as, what its declaration states, and the steps actuality declares, those the page may not call
 *  included, so a path that starts with one names the action the page lacks. */
export type TEntrySources = {
	readonly typeOf: (domain: string) => string;
	readonly declaredOf: (domain: string) => Pick<TDomainDiscoveryInfo, "persistedAs" | "description" | "descriptionMedia"> | undefined;
	readonly steps: readonly TStepDefinition[];
};

/** What an entry states where an invalidation flags its latest assertion or a part's. */
export const STALE_SAID = "an invalidation flags its latest assertion";
/** What an entry states where the evidence of a requirement is older than the requirement states it to be valid for. */
export const outdatedSaid = (outdated: string): string => `its latest evidence was valid until ${outdated}`;
/** What a feature states of its cause where its run recorded none. */
export const NO_CAUSE_RECORDED = "its run recorded no cause";
/** Why a watched statement is unknown before its first evaluation, and why it is proved after one. */
export const NOT_EVALUATED_YET = "not evaluated yet";
export const LAST_EVALUATION_HOLDS = "its last evaluation holds";
/** Why a waypoint is proved. */
export const PROOF_HOLDS = "its proof holds now";
/** Why a goal is proved that no step of this actuality returned and of which the page reads a record. */
export const RECORD_HELD = "a record of it is held";
/** Why a test case that no assertion states a verdict of is unknown. */
export const NOT_ASSERTED = "no assertion states its verdict";
/** Why a requirement that nothing judges is unknown. */
export const NOTHING_JUDGES = "it names no test and no part that is read here, so nothing judges it";

/** The name of each relation an entry states. */
export const ENTRY_RELATION = {
	record: "recorded as",
	type: "of the type",
	file: "declared in",
	subject: "about",
	targets: "conforms to",
	tests: "tested by",
	wholes: "part of",
	parts: "has part",
	watchedAs: "watched as",
	establishedBy: "established by",
	usedBy: "used by",
	provedBy: "proved by",
	lacks: "lacks",
	reviewed: "reviewed in the order",
	untested: "untested",
} as const;

/** The place of each state in a section, C9: what failed leads, then what is stale or assumed, then what is proved, then what is unknown
 *  or states no verdict. */
const STATE_RANK: Record<TBadgeState, number> = {
	[BADGE_STATE.refuted]: 0,
	[BADGE_STATE.contradiction]: 0,
	[BADGE_STATE.revoked]: 0,
	[BADGE_STATE.stale]: 1,
	[BADGE_STATE.assumed]: 1,
	[BADGE_STATE.proved]: 2,
	[BADGE_STATE.unknown]: 3,
	[BADGE_STATE.modelDerived]: 3,
};

/** The tally of `states`, each state once with its count, in the order the states first occur. */
export const stateTally = (states: readonly string[]): string => [...new Set(states)].map((state) => `${states.filter((held) => held === state).length} ${state}`).join(", ");

export const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;

/** The relations among `stated` that relate something. */
const relating = (...stated: readonly TEntryRelation[]): TEntryRelation[] => stated.filter(({ to }) => to.length > 0);

/** The state of a criterion: stale where an invalidation flags it, else its verdict. */
const criterionState = ({ verdict, stale }: TCriterion): TBadgeState => (stale ? BADGE_STATE.stale : verdict);

/** The record at `address` as an entry relates to it: its type and the name of what it records. */
const recordNamed = (address: TIndividualAddress, name: string): TRelated => ({ record: address, name: `${address.persistedAs} ${name}` });

const bySource = (source: TSourceLink | undefined): TRelated[] => (source === undefined ? [] : [{ source }]);

/** What the unification lists of a criterion beside the criterion: the entry of its kind. */
type TOwnEntries = {
	readonly waypoints: ReadonlyMap<string, TWaypointEntry>;
	readonly watched: ReadonlyMap<string, TWatchedStatement>;
	readonly features: ReadonlyMap<string, TSuiteFeature>;
};

const ownEntriesOf = (u: TUnification, { waypoints }: TRunSources): TOwnEntries => ({
	waypoints,
	watched: new Map(u.watched.map((w) => [recordCriterionAddress(watchedTestCase(w.standingQuery.id)), w])),
	features: new Map(latestFeatures(u.suite.features).map((f) => [recordCriterionAddress({ persistedAs: EARL_LABEL.testCase, id: featureTestId(f) }), f])),
});

/** What each kind of entry states beyond what every criterion does. */
type TOwn = Pick<TEntry, "why" | "states"> &
	Partial<Pick<TEntry, "derivation" | "about" | "group" | "work">> & { readonly relations: readonly TEntryRelation[]; readonly apart?: string };

function waypointOwn(w: TWaypointEntry): TOwn {
	const { evaluatedBy, standingQuery, method, readRefusal } = w;
	const derivation: TBadgeDerivation =
		evaluatedBy !== null ? stepDerivation(evaluatedBy) : standingQuery !== null ? individualRemedy(standingQuery) : { do: REMEDY.call, step: method };
	const features = (paths: readonly string[]): TRelated[] => paths.map((path) => ({ record: featureAddress(path), name: path }));
	return {
		why: w.verdict === VERDICT.proved ? PROOF_HOLDS : w.cause,
		derivation,
		about: standingQuery,
		states: [
			{ text: w.description },
			...w.proofStatements.map((line) => ({ line })),
			...(readRefusal === null || w.paramSlots.length > 0 ? [] : [{ text: `not watched: ${causeSaid(readRefusal)}` }]),
		],
		relations: [
			{ relation: ENTRY_RELATION.watchedAs, to: standingQuery === null ? [] : [recordNamed(standingQuery, w.outcome)] },
			{ relation: ENTRY_RELATION.establishedBy, term: WAYPOINT_TERMS.establishes, to: features(w.establishedBy) },
			{ relation: ENTRY_RELATION.usedBy, term: WAYPOINT_TERMS.uses, to: features(w.usedBy) },
		],
	};
}

const watchedOwn = ({ standingQuery, name, statement, evaluatedBy, verdict, cause }: TWatchedStatement): TOwn => ({
	why: verdict === null ? NOT_EVALUATED_YET : (cause ?? LAST_EVALUATION_HOLDS),
	derivation: evaluatedBy === null ? individualRemedy(standingQuery) : stepDerivation(evaluatedBy),
	about: standingQuery,
	states: [{ line: statement }],
	relations: [{ relation: ENTRY_RELATION.watchedAs, to: [recordNamed(standingQuery, name)] }],
	apart: statement,
});

const featureOwn = ({ config, outcome, cause }: TSuiteFeature): TOwn => ({
	why: `${outcome}, ${cause === null ? NO_CAUSE_RECORDED : featureCauseSaid(cause)}`,
	states: [],
	relations: [],
	group: { key: config, name: config },
	apart: configShown(config),
});

const withinRead = (inRead: TInRead | undefined): string[] => (inRead === undefined ? [] : [inReadSaid(inRead)]);

const testCaseOwn = ({ generatedBy, inRead }: TCriterion): TOwn => ({
	why: [...withinRead(inRead), generatedBy === undefined ? NOT_ASSERTED : `asserted by ${factSaid(generatedBy)}`].join("; "),
	states: [],
	relations: [],
});

/** The entry of the requirement `criterion`, in the group of the requirement `whole` it is placed beneath, else in that of its type where the unification lists requirements of several types. */
function requirementOwn(criterion: TCriterion, record: TIndividualAddress, { criteria, waypoints }: TRunSources, whole: TCriterion | undefined, severalTypes: boolean): TOwn {
	const { tests, targets, parts, wholes, taskStates, actionStatus, inRead } = criterion;
	const at = (address: string): TCriterion => {
		const related = criteria.get(address);
		if (related === undefined) throw new Error(`the requirement ${criterion.address} relates ${address}, which the unification doesn't list among its criteria`);
		return related;
	};
	const linked = (addresses: readonly string[]): TRelated[] => addresses.map((address) => ({ entry: address, name: at(address).name }));
	const judges = [...(tests.length === 0 ? [] : [counted(tests.length, "test")]), ...(parts.length === 0 ? [] : [counted(parts.length, "part")])];
	const judged = judges.length === 0 ? NOTHING_JUDGES : `judged by ${judges.join(" and ")}: ${stateTally([...tests, ...parts].map((address) => criterionState(at(address))))}`;
	// What an unproved waypoint states of its cause names what resolves it, so the requirement states it too.
	const causes = tests.flatMap((address) => {
		const waypoint = waypoints.get(address);
		return waypoint === undefined || waypoint.verdict === VERDICT.proved ? [] : [waypoint.cause];
	});
	const task = taskStateMark(taskStates ?? []);
	const work = actionStatusWord(actionStatus);
	// A task that is open states so, and one whose work has started or ended states that first.
	const stands = [...(work === undefined || actionStatus === ACTION_STATUS.potential ? [] : [work]), ...(task === undefined ? [] : [task.words])].join(", ");
	return {
		why: [...(stands === "" ? [] : [stands]), ...withinRead(inRead), judged, ...causes].join("; "),
		derivation: requirementDerivation(record),
		...(work === undefined ? {} : { work }),
		states: relating({
			relation: ENTRY_RELATION.targets,
			term: LinkRelations.CONFORMS_TO.uri,
			to: targets.flatMap(({ record: target, source }) => [{ record: target, name: target.id }, ...bySource(source)]),
		}),
		relations: [
			{ relation: ENTRY_RELATION.type, to: [{ type: record.persistedAs, name: record.persistedAs }] },
			{ relation: ENTRY_RELATION.tests, to: linked(tests) },
			{ relation: ENTRY_RELATION.wholes, term: LinkRelations.PART_OF.uri, to: linked(wholes) },
			{ relation: ENTRY_RELATION.parts, term: SCHEMA_HAS_PART, to: linked(parts) },
		],
		...(whole !== undefined ? { group: { key: whole.address, name: whole.name } } : severalTypes ? { group: { key: record.persistedAs, name: record.persistedAs } } : {}),
	};
}

/** The requirement each requirement of `requirements` is placed beneath, by its address: the first requirement it is part of that a walk
 *  from the requirements no listed requirement holds as a part reaches, each in their order, or undefined for a requirement at the top. A
 *  requirement only a cycle of parts reaches is placed at the top, so each is placed once. */
function placementsOf(requirements: readonly TCriterion[]): ReadonlyMap<string, TCriterion | undefined> {
	const listed = new Map(requirements.map((requirement) => [requirement.address, requirement]));
	const placed = new Map<string, TCriterion | undefined>();
	const place = (requirement: TCriterion, under: TCriterion | undefined): void => {
		if (placed.has(requirement.address)) return;
		placed.set(requirement.address, under);
		for (const part of requirement.parts.flatMap((address) => listed.get(address) ?? [])) place(part, requirement);
	};
	for (const requirement of requirements) if (!requirement.wholes.some((whole) => listed.has(whole))) place(requirement, undefined);
	for (const requirement of requirements) place(requirement, undefined);
	return placed;
}

/** The entry of each criterion of `u`. */
function criterionEntries(u: TUnification, { steps }: TEntrySources): TNamed[] {
	const sources = runSourcesOf(u);
	const own = ownEntriesOf(u, sources);
	const requirements = u.criteria.filter((criterion) => criterion.class === CRITERION_CLASS.requirement);
	const placed = placementsOf(requirements);
	const severalTypes = new Set(requirements.map(({ record }) => record?.persistedAs)).size > 1;
	const ownOf = (criterion: TCriterion, record: TIndividualAddress): TOwn => {
		const { address } = criterion;
		if (criterion.class === CRITERION_CLASS.requirement) return requirementOwn(criterion, record, sources, placed.get(address), severalTypes);
		const [waypoint, watched, feature] = [own.waypoints.get(address), own.watched.get(address), own.features.get(address)];
		if (waypoint !== undefined) return waypointOwn(waypoint);
		if (watched !== undefined) return watchedOwn(watched);
		return feature === undefined ? testCaseOwn(criterion) : featureOwn(feature);
	};
	return u.criteria.map((criterion) => {
		const { address, name, record, stale, outdated, invalidation, generatedBy, source, subject } = criterion;
		if (record === undefined) throw new Error(`the criterion ${address} names no record`);
		const {
			why,
			states,
			relations,
			derivation,
			about = record,
			group,
			work,
			apart = facetOf(criterion) === TEST_CASE_KIND.waypoint ? TEST_CASE_KIND.waypoint : recordSaid(record) === name ? record.persistedAs : recordSaid(record),
		} = ownOf(criterion, record);
		return {
			address,
			section: facetOf(criterion),
			name,
			apart,
			state: criterionState(criterion),
			why: stale ? `${outdated === undefined ? STALE_SAID : outdatedSaid(outdated)}; ${why}` : why,
			derivation:
				invalidation !== undefined ? invalidationDerivation(invalidation) : (derivation ?? (generatedBy === undefined ? individualRemedy(record) : stepDerivation(generatedBy))),
			about,
			states: [...states, ...relating({ relation: ENTRY_RELATION.subject, term: EARL_SUBJECT, to: bySource(subject) })],
			relations: relating(
				{ relation: ENTRY_RELATION.record, to: [recordNamed(record, name)] },
				{ relation: ENTRY_RELATION.file, term: LinkRelations.IS_DEFINED_BY.uri, to: bySource(source) },
				...relations,
			),
			...(group === undefined ? {} : { group }),
			...(work === undefined ? {} : { work }),
			reach: (links): TEntryReach => {
				const runs = runsToward(criterion, sources, steps);
				const paths = runs.map(({ method: stated, args, said }): TEntryPath => {
					const method = StepMethodSchema.parse(stated);
					return { start: { method, ...(args === undefined ? {} : { args }) }, steps: [{ method, said }], bindings: [] };
				});
				return { paths, graph: projectCriterionPath(criterion, sources.criteria, runs, links) };
			},
		};
	});
}

/** What the whole feature states of how to reach it: it is proved as its features are. */
export const WHOLE_REACHED = "Each feature of its path states how to run it.";
/** What the entry of the whole feature is, in one line. */
const WHOLE_HOLDS = "The features of the suite in the order a review follows, which is the order they run in, with the concerns that connect them.";

/** The entry of the whole feature: the path a review of the suite's features follows, whose verdict is that of each of them taken together, and the graph of the concerns that connect them. */
function wholeEntry({ wholeFeature, criteria, findings }: TUnification, { typeOf }: TEntrySources): TNamed[] {
	if (wholeFeature.path.length === 0) return [];
	const byAddress = new Map(criteria.map((criterion) => [criterion.address, criterion]));
	const stops = wholeFeature.path.map(({ criterion }) => valueAt(byAddress, criterion, "the criteria of the unification"));
	const { verdict, stale } = verdictOfEach(stops);
	const untested = findings.flatMap((finding) => (finding.kind === LINT_FINDING.UNTESTED_CONCERN ? [finding.domain] : []));
	return [
		{
			address: WHOLE,
			section: WHOLE,
			name: UNIFICATION_SECTION[WHOLE],
			apart: WHOLE,
			state: stale ? BADGE_STATE.stale : verdict,
			why: `${counted(stops.length, "feature")}: ${stateTally(stops.map(criterionState))}`,
			derivation: typeCollectionRemedy(EARL_LABEL.testCase),
			about: null,
			states: [{ text: WHOLE_HOLDS }],
			relations: relating(
				{ relation: ENTRY_RELATION.reviewed, to: stops.map(({ address, name }) => ({ entry: address, name })) },
				{ relation: ENTRY_RELATION.untested, to: untested.map((domain) => ({ type: typeOf(domain), name: typeOf(domain) })) },
			),
			reach: (links): TEntryReach => ({ paths: [], graph: projectWholeFeature(wholeFeature, byAddress, typeOf, links), none: WHOLE_REACHED }),
		},
	];
}

/** Why a goal is unknown that no step the page may call returns, or whose proof needs a domain that none returns. */
const notReturnedSaid = (lacking: string, goal: string, steps: TGoal["resolution"]["lacking"] = []): string =>
	[
		`no step this page may call returns ${lacking === goal ? "it" : `${lacking}, which it needs`}`,
		...steps.map(({ stepName, lacks }) => `${stepName} does, and ${accessNeeded(lacks)}`),
	].join("; ");
/** What a goal's column states where no declared step returns what it lacks. */
export const noStepReturnsSaid = (lacking: string): string => `No step this instance declares returns ${lacking}. Declare one that does.`;

type TGoal = TUnification["goals"][number];

/** The entry of a goal of the logic program, which isn't asserted, so its verdict is the resolution the reasoner gives. */
function goalEntry({ domain, description, resolution }: TGoal, { typeOf, declaredOf, steps }: TEntrySources): TNamed {
	// A domain is named by the type it persists as, else by its description, which is a name where it's plain text.
	const nameOf = (domain: string, described = declaredOf(domain)?.description): string => {
		const { persistedAs, descriptionMedia } = declaredOf(domain) ?? {};
		return persistedAs ?? (descriptionMedia === undefined ? described : undefined) ?? domain;
	};
	const ofDomain = (domain: string): TRelated => ({ type: typeOf(domain), name: nameOf(domain) });
	const { verdict, unmet, unmetChain = [], factIds, record } = resolution;
	const lacking = unmetChain.at(-1) ?? domain;
	// A goal without a plan lacks a domain that no step the page may call returns, or one whose proof needs itself.
	const cyclic = unmetChain.indexOf(lacking) < unmetChain.length - 1;
	const plans = resolution.plans.length > 0 || unmet === undefined || cyclic ? resolution.plans : plansOfDeclared(steps, lacking);
	const name = nameOf(domain, description);
	return {
		address: domain,
		section: GOALS,
		name,
		apart: domain,
		state: verdict,
		why:
			verdict === VERDICT.proved
				? record === undefined
					? `${counted(factIds.length, "fact")} ${factIds.length === 1 ? "holds" : "hold"} of it`
					: RECORD_HELD
				: unmet === undefined
					? `no fact holds of it, and ${counted(plans.length, "plan")} would prove it`
					: cyclic
						? unmet
						: notReturnedSaid(lacking, domain, resolution.lacking),
		derivation: typeCollectionRemedy(typeOf(domain)),
		about: null,
		states: name === description ? [] : [{ text: description, media: declaredOf(domain)?.descriptionMedia }],
		relations: relating(
			{ relation: ENTRY_RELATION.type, to: [ofDomain(domain)] },
			{ relation: ENTRY_RELATION.provedBy, to: [...factIds.map((fact) => ({ fact })), ...(record === undefined ? [] : [{ record, name: recordSaid(record) }])] },
			{ relation: ENTRY_RELATION.lacks, to: unmetChain.filter((unmet) => unmet !== domain).map(ofDomain) },
		),
		// A plan's first step asks in its form for what the plan can't state.
		reach: (links): TEntryReach => ({
			paths: plans.map(({ steps, bindings }): TEntryPath => {
				const named = steps.map(({ stepperName, stepName, gwta }) => ({ method: stepMethodName(stepperName, stepName), ...(gwta === undefined ? {} : { said: { line: gwta } }) }));
				const [first] = named;
				if (first === undefined) throw new Error(`a plan states the steps that reach its goal, and a plan of ${domain} states none`);
				return { start: { method: first.method }, steps: named, bindings };
			}),
			// A step that returns a domain the goal needs isn't drawn as returning the goal.
			graph: projectGoalPaths({ ...resolution, name, plans: lacking === domain ? plans : resolution.plans }, links),
			none: noStepReturnsSaid(lacking),
		}),
	};
}

/** Why the entry of a goal states no verdict where the page's read of the unification is older than the step that returns it. */
export const NOT_READ_YET = "the unification was last read before a step that returns it was declared";

/** A name with the text that tells it apart from another entry's. */
const apartSaid = (name: string, apart: string): string => `${name} (${apart})`;

/** Returns the entry of the goal `domain`, which `entries` lacks, as the steps and the domains the page holds declare it: another read of the page states a goal as it is then, so one can name a
 *  goal that the page's last read of the unification doesn't. */
export function goalDeclared(domain: string, entries: readonly TEntry[], sources: TEntrySources): TEntry {
	const description = sources.declaredOf(domain)?.description ?? domain;
	const resolution = { goal: domain, verdict: VERDICT.unknown, factIds: [], plans: plansOfDeclared(sources.steps, domain) };
	const { apart, ...entry } = goalEntry({ domain: DomainKeySchema.parse(domain), description, resolution }, sources);
	return { ...entry, why: NOT_READ_YET, name: entries.some(({ name }) => name === entry.name) ? apartSaid(entry.name, apart) : entry.name };
}

/** Returns the entries of `u`, each under a name no other has: an entry whose name another has too adds the text that tells it apart. A group that is
 *  an entry's is named by it. */
export function entriesOf(u: TUnification, sources: TEntrySources): TEntry[] {
	const entries = [...wholeEntry(u, sources), ...criterionEntries(u, sources), ...u.goals.map((goal) => goalEntry(goal, sources))];
	const count = new Map<string, number>();
	for (const { name } of entries) count.set(name, (count.get(name) ?? 0) + 1);
	const names = new Map(entries.map(({ address, name, apart }) => [address, count.get(name) === 1 ? name : apartSaid(name, apart)]));
	const named = <T extends TEntryStatement>(stated: T): T =>
		"to" in stated ? { ...stated, to: stated.to.map((to) => ("entry" in to ? { ...to, name: names.get(to.entry) ?? to.name } : to)) } : stated;
	return entries.map(({ apart: _, group, ...entry }) => ({
		...entry,
		...(group === undefined ? {} : { group: { key: group.key, name: names.has(group.key) ? `Parts of ${names.get(group.key)}` : group.name } }),
		name: names.get(entry.address) ?? entry.name,
		states: entry.states.map(named),
		relations: entry.relations.map(named),
	}));
}

/** The plans of one step each that a page without its action reads: a declared step that returns `domain`, whose action the page requests. */
const plansOfDeclared = (steps: readonly TStepDefinition[], domain: string): TPlan[] =>
	steps
		.filter((step) => productDomains(step).some((produced) => normalizeDomainKey(produced) === domain))
		.map(({ stepperName, stepName, pattern }) => ({ steps: [{ stepperName, stepName, gwta: pattern, produces: domain }], bindings: [] }));

/** What each section's entries are, in the notation of their logic, with the term of their class where a vocabulary has one. */
const NOTATION = {
	requirement: { notation: DL_SYMBOL.subsumedBy, term: EARL_TEST_REQUIREMENT },
	testCase: { notation: DL_SYMBOL.member, term: EARL_TEST_CASE },
	goal: { notation: `${PROGRAM_SYMBOL.query} domain, Body ${PROGRAM_SYMBOL.derives} Goal` },
	whole: { notation: `feature ${DL_SYMBOL.intersection} feature` },
} as const;
const notationOf = (key: TEntrySection): { readonly notation: string; readonly term?: string } => {
	if (key === WHOLE) return NOTATION.whole;
	if (key === GOALS) return NOTATION.goal;
	return key === CRITERION_CLASS.requirement ? NOTATION.requirement : NOTATION.testCase;
};

/** Returns how many records of each type name no test, with the status of their work in words. */
const unjudgedTypes = (unjudged: readonly TUnjudged[]): TUnjudgedType[] =>
	[...Map.groupBy(unjudged, ({ persistedAs }) => persistedAs)].map(([type, held]) => ({
		type,
		total: held.reduce((sum, { count }) => sum + count, 0),
		work: held.flatMap(({ actionStatus, count }) => [actionStatusWord(actionStatus)].flatMap((word) => (word === undefined ? [] : [`${count} ${word}`]))),
	}));

/** Returns the sections of `u` that hold an entry of `entries`: the whole feature, the criteria's facets in the order `CRITERION_FACETS` states, then the goals. */
export const sectionsOf = ({ requirementClasses, unjudged }: Pick<TUnification, "requirementClasses" | "unjudged">, entries: readonly TEntry[]): TSection[] =>
	([WHOLE, ...CRITERION_FACETS, GOALS] as const)
		.map((key) => ({
			key,
			label: UNIFICATION_SECTION[key],
			types: key === CRITERION_CLASS.requirement ? requirementClasses : [],
			...(key === CRITERION_CLASS.requirement ? { unjudged: unjudgedTypes(unjudged) } : {}),
			...notationOf(key),
			holds: key === GOALS ? GOAL_HOLDS : key === WHOLE ? WHOLE_HOLDS : FACET_HOLDS[key],
			entries: entries.filter(({ section }) => section === key).sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]),
		}))
		.filter(({ entries: held }) => held.length > 0);

/** The entry an address names: the entry of that address, or else, where it is a record's typed CURIE, the goal of the record's type. */
export const entryAt = (entries: readonly TEntry[], address: string, typeOf: (domain: string) => string, typeOfAddress: (address: string) => string): TEntry | undefined =>
	entries.find((entry) => entry.address === address) ?? entries.find((entry) => entry.section === GOALS && typeOf(entry.address) === typeOfAddress(address));
