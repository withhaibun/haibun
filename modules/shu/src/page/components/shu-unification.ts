/**
 * ShuUnification: the Unification view, which lists its criteria in one section for each facet, a requirement's class or a test case's
 * kind, each section headed by the ontology its criteria hold under: the persisted types whose classes are subclasses of
 * earl:TestRequirement, or each kind as a member of earl:TestCase. The requirements nest beneath the requirement they are part of, each
 * with the targets it conforms to, its task states and its verdict, and the features nest beneath the config that runs them. The view
 * shows its criteria in the graph's proof scene, and links each other built-in scene that draws their types where more than one does.
 *
 * Clicking a step hands the method to the actions-bar step input via STEP_CHOOSE:
 * the same flow as picking a step from the combo. The panel never invokes RPCs
 * itself; the step-caller in the actions-bar runs the step.
 */
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult, type PropertyValues } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { disclosure, listWith, SHU_ACCENT_CONTROL_CSS, SHU_ROW_LINE_CSS, SHU_SLOTTED_VIEW_CSS, shuBaseStyles } from "./styles.js";
import { STATED_ENTRY_CSS, statedEntryTpl, stateTally } from "./stated-entry.js";
import type { TBadgeShown } from "./state-badge.js";
import { invalidationDerivation } from "../derivations/state-badge.js";
import { noPathSaid, planAddress, producedDirectlySaid, producersOf, testsRunsOf } from "../derivations/unification-plan.js";
import { BADGE_STATE, type TBadgeState } from "@haibun/core/lib/domains/state-badge.js";
import type { TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import { CAUSE, causeSaid as featureCauseSaid, type TCause } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import "./shu-step-caller.js";
import "./shu-refusal.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { hasConduit } from "../controllers/conduit-controller.js";
import { UNIFICATION_REREAD_MS, unificationRead } from "../controllers/read-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { loadRenders } from "./load-renders.js";
import {
	ShownUnificationSchema,
	type TUnification,
	type TBinding,
	type TFieldBinding,
	type TPlan,
	type TWatchedStatement,
	type TWaypointEntry,
	CRITERION_CLASS,
	CRITERION_FACETS,
	FACET_HOLDS,
	facetOf,
	GOAL_HOLDS,
	recordCriterionAddress,
	type TCriterion,
	type TCriterionFacet,
} from "@haibun/core/lib/domains/goal-resolution.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, TEST_VERDICT_OF_OUTCOME, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { VERDICT, isStepEnd } from "@haibun/core/lib/domains/protocol.js";
import type { TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHU_EVENT, UNIFICATION_PARAM, SHU_TAG, UNIFICATION_FACET, UNIFICATION_GOALS_SAID } from "../../domains/elements.js";
import { DL_SYMBOL } from "@haibun/core/lib/records/domains/axioms.js";
import { PROGRAM_SYMBOL } from "@haibun/core/lib/domains/logic-symbols.js";
import { UnificationViewSchema } from "../../domains/schemas.js";
import { defineElement } from "../controllers/element-controller.js";
import { subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import * as PageHash from "../controllers/hash-controller.js";
import { pathNodeIds, projectGoalPaths } from "../derivations/project-goal-paths.js";
import { producingStepOf, unificationHref } from "../derivations/project-domain-chain.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import { domainRef, factIdRef, recordRef, sourceRef, stepRef, termRef, typeRef } from "./shu-ref.js";
import { findDomain, findStep, heldStepsOf } from "../controllers/registry-controller.js";
import { pageLacksFor } from "../controllers/authority-controller.js";
import { describedTpl } from "./shu-markdown.js";
import { whyTpl } from "./why.js";
import { taskStatesTpl } from "./task-states-mark.js";
import { EARL_TEST_CASE, EARL_TEST_REQUIREMENT, SCHEMA_HAS_PART } from "@haibun/core/lib/domains/vocabularies.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { requirementDerivation, stepDerivation, type TBadgeDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { eventsAffectLabel } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { linkTpl, openRef } from "./ref-navigation.js";
import { nodeIn, type TGraph } from "../domains/graph.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { revealInDocument } from "./reveal.js";
import { ClockController } from "../controllers/clock-controller.js";
import { individualRemedy, REF_DENOTES, typeCollectionRemedy, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { lacksActionCallRefused, REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { typeShownIn } from "../controllers/catalog-controller.js";
import "./shu-spinner.js";
import { SHOW_UNIFICATION_METHOD } from "../domains/leads-on.js";
import { emptyState } from "./empty-state.js";
import { SHOW_STEPS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { safeHTML } from "../derivations/safe-html.js";
import { controlState, labelledAs } from "./accessible-attributes.js";
import { featureOfTestId, featureTestId, latestFeatures } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { layoutLinksTpl } from "./layout-links.js";
import type { TGraphShown } from "./graph-shown.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";

/** The name of the delay before the panel reads the unification again. */
const REFRESH = "refresh";

type TGoalAffordance = TUnification["goals"][number];

const GOAL_PARAM = UNIFICATION_PARAM.GOAL;
const WAYPOINT_PARAM = UNIFICATION_PARAM.WAYPOINT;
const CRITERION_PARAM = UNIFICATION_PARAM.CRITERION;
const PLAN_PARAM = UNIFICATION_PARAM.PLAN;

/**
 * Mutually exclusive selections: when both URL params are set, the one that
 * differs from prior state wins; waypoint wins ties (more granular).
 */
function normalizeSelection(goalInUrl: string | undefined, waypointInUrl: string | undefined, priorGoal: string | undefined, priorWaypoint: string | undefined): TSelection {
	if (!goalInUrl || !waypointInUrl) return { goal: goalInUrl, waypoint: waypointInUrl };
	const goalChanged = goalInUrl !== priorGoal;
	const waypointChanged = waypointInUrl !== priorWaypoint;
	if (waypointChanged && !goalChanged) return { goal: undefined, waypoint: waypointInUrl };
	if (goalChanged && !waypointChanged) return { goal: goalInUrl, waypoint: undefined };
	return { goal: undefined, waypoint: waypointInUrl };
}

/** The goal or the waypoint the panel opens, each undefined where the panel doesn't open one. */
type TSelection = { goal: string | undefined; waypoint: string | undefined };

/** The scope every goal's graph keeps its settings under. */
const GOAL_GRAPH_SCOPE = "goal-graph";

/** The most criteria a section opens with before a reader opens or closes it: a longer section stays closed until a reader opens it or
 *  addresses one of its criteria. */
export const FACET_OPEN_AT = 12;

/** The words before the tests a requirement's verdict is judged by, C20: a requirement is proved where each test and each requirement
 *  linked to it is, as the opening line of the requirements' section states. */
export const TESTED_BY_SAID = "tested by";

/** The term of each relation a requirement's entry states, by its compact IRI: the targets it conforms to, the requirements that are part
 *  of it, and those it is part of. */
const REQUIREMENT_RELATION = { targets: LinkRelations.CONFORMS_TO.uri, parts: SCHEMA_HAS_PART, wholes: LinkRelations.PART_OF.uri } as const;

/** What a criterion states where an invalidation flags its latest assertion or a part's. */
export const STALE_SAID = "an invalidation flags its latest assertion";

/** What a test case's badge opens: the invalidation that flags its latest assertion, else the derivation of the step that assertion was
 *  generated by, which states how its outcome was reached, else its record, where no assertion states its verdict. */
const testCaseDerivation = ({ invalidation, generatedBy }: TCriterion, record: TIndividualAddress): TBadgeDerivation =>
	invalidation !== undefined ? invalidationDerivation(invalidation) : generatedBy !== undefined ? stepDerivation(generatedBy) : individualRemedy(record);

/** The state a criterion's entry shows: stale where an invalidation flags it, else its verdict. */
const criterionState = ({ verdict, stale }: TCriterion): TBadgeState => (stale ? BADGE_STATE.stale : verdict);

/** The place of each state in a section, C9: what failed leads, then what is stale or assumed, then what is proved, then what is unknown. */
const STATE_RANK: Record<TBadgeState, number> = {
	[BADGE_STATE.refuted]: 0,
	[BADGE_STATE.contradiction]: 0,
	[BADGE_STATE.revoked]: 0,
	[BADGE_STATE.stale]: 1,
	[BADGE_STATE.assumed]: 1,
	[BADGE_STATE.proved]: 2,
	[BADGE_STATE.unknown]: 3,
};

/** The criteria of each facet in the order C9 states, each facet in the order `CRITERION_FACETS` states, a facet without a criterion left out. */
const facetsOf = (criteria: readonly TCriterion[]): [TCriterionFacet, TCriterion[]][] =>
	CRITERION_FACETS.map((facet) => [facet, criteria.filter((criterion) => facetOf(criterion) === facet)] as [TCriterionFacet, TCriterion[]])
		.filter(([, held]) => held.length > 0)
		.map(([facet, held]) => [facet, [...held].sort((a, b) => STATE_RANK[criterionState(a)] - STATE_RANK[criterionState(b)])]);

/** The entries of the unification that a criterion of a kind is drawn by, each by its criterion's address. */
type TCards = {
	readonly waypoints: ReadonlyMap<string, TWaypointEntry>;
	readonly watched: ReadonlyMap<string, TWatchedStatement>;
	readonly features: ReadonlyMap<string, TSuiteFeature>;
	readonly criteria: ReadonlyMap<string, TCriterion>;
};

/** The entries of `u` by the address of the criterion each draws. */
const cardsOf = (u: TUnification): TCards => ({
	waypoints: new Map(u.waypoints.map((w) => [recordCriterionAddress(waypointTestCase(w.outcome)), w])),
	watched: new Map(u.watched.map((w) => [recordCriterionAddress(watchedTestCase(w.standingQuery.id)), w])),
	features: new Map(latestFeatures(u.suite.features).map((f) => [recordCriterionAddress({ persistedAs: EARL_LABEL.testCase, id: featureTestId(f.config, f.path) }), f])),
	criteria: new Map(u.criteria.map((criterion) => [criterion.address, criterion])),
});

/** The name a requirement links the criterion `address` by: a suite's feature by its config's folder and file with its path, so two configs'
 *  features at one path differ, and any other criterion by its name. */
function criterionName(address: string, cards: TCards): string {
	const feature = cards.features.get(address);
	if (feature !== undefined) return `${configShown(feature.config)} ${feature.path}`;
	return criterionAt(address, cards).name;
}

/** The criterion `address` names, which the unification lists. */
function criterionAt(address: string, cards: TCards): TCriterion {
	const criterion = cards.criteria.get(address);
	if (criterion === undefined) throw new Error(`shu-unification: a requirement names ${address}, which the unification doesn't list among its criteria`);
	return criterion;
}

/** The requirement each requirement of `requirements` is placed beneath, by its address: the first requirement it is part of that a walk
 *  from the requirements no listed requirement holds as a part reaches, each in their order, or null for a requirement at the top. A
 *  requirement only a cycle of parts reaches is placed at the top, so each is placed once. */
function placementsOf(requirements: readonly TCriterion[], cards: TCards): ReadonlyMap<string, string | null> {
	const listed = new Set(requirements.map(({ address }) => address));
	const placed = new Map<string, string | null>();
	const place = (address: string, under: string | null): void => {
		if (placed.has(address)) return;
		placed.set(address, under);
		for (const part of criterionAt(address, cards).parts) if (listed.has(part)) place(part, address);
	};
	for (const { address, wholes } of requirements) if (!wholes.some((whole) => listed.has(whole))) place(address, null);
	for (const { address } of requirements) place(address, null);
	return placed;
}

/** The requirements placed beneath each requirement, and those at the top, by `placementsOf`. */
type TPlacements = { readonly under: ReadonlyMap<string | null, readonly TCriterion[]>; readonly placed: ReadonlyMap<string, string | null> };

/** The relation `relation` of a requirement as its entry names it, linked to its vocabulary's term, then an arrow to what it relates. */
const relationTpl = (relation: keyof typeof REQUIREMENT_RELATION): TemplateResult =>
	html`${termRef(REQUIREMENT_RELATION[relation], pageConcern("unification-relation", relation))} ${PROGRAM_SYMBOL.relates}`;

/** The ontology a facet's criteria hold under, as its section's label states it: the types whose classes are subclasses of
 *  earl:TestRequirement, each linked to its view, or the facet's kind as a member of earl:TestCase. */
function facetTermsTpl(facet: TCriterionFacet, classes: readonly string[]): TemplateResult {
	if (facet !== CRITERION_CLASS.requirement) return html`${DL_SYMBOL.member} ${termRef(EARL_TEST_CASE, pageConcern("unification-term", facet))}`;
	const types = classes.map((label, i) => html`${i > 0 ? ", " : ""}${typeRef(label, pageConcern("unification-class", label))}`);
	return html`${types} ${DL_SYMBOL.subsumedBy} ${termRef(EARL_TEST_REQUIREMENT, pageConcern("unification-term", facet))}`;
}

/** What a feature states of its cause where its run recorded none. */
export const NO_CAUSE_RECORDED = "its run recorded no cause";

/** A config as a feature's entry names it: its directory and its file. */
const configShown = (config: string): string => config.split("/").slice(-2).join("/");

/** The record a criterion that the unification lists no entry of its kind for names. */
function recordOf({ address, record }: TCriterion): TIndividualAddress {
	if (record === undefined) throw new Error(`shu-unification: the criterion ${address} names no record, and the unification lists no entry of its kind for it`);
	return record;
}

/** The files a test case names, where a package holds them: the file that declares it and the file of what it is asserted of. */
const filesOf = ({ source, subject }: Pick<TCriterion, "source" | "subject">, key: string): (TemplateResult | typeof nothing)[] => [
	source === undefined ? nothing : html`declared in ${sourceRef(source, pageConcern("unification-source", key))}`,
	subject === undefined ? nothing : html`of ${sourceRef(subject, pageConcern("unification-subject", key))}`,
];

/** The line that states each of `parts` an entry states, each on its own line, or undefined where it states none. */
const saidOf = (parts: readonly (TemplateResult | string | typeof nothing)[]): TemplateResult | undefined => {
	const stated = parts.filter((part) => part !== nothing);
	return stated.length === 0 ? undefined : html`${stated.map((part) => html`<span class="relation">${part}</span>`)}`;
};

/** The causes a feature's entry states of a passing run: those of a change since the actuality it was compared against. A passing run that
 *  ran as requested, or held as it was, states no cause. */
const CHANGE_CAUSES: ReadonlySet<TCause["kind"]> = new Set([CAUSE.source, CAUSE.input, CAUSE.read, CAUSE.informed, CAUSE.provides]);

/** The config whose run a feature's criterion records, by the criterion's test case. */
const configOf = (criterion: TCriterion): string => featureOfTestId(recordOf(criterion).id).config;

/** The slot that shows a goal's graph, named by the goal's domain, which is also the key of its `shu:goal-graph` target. */
const goalGraphSlot = (domain: string): string => `goal-graph-${domain}`;

/** A term as its JSON states it, by which two reads of a term are compared. */
const stated = (term: unknown): string => JSON.stringify(term);

/** Returns `next` with each term `held` states the same replaced by the term `held` holds, and `held` itself where every term is
 *  the same, so a term's identity states whether a read changed it. */
function keepingHeld<T>(held: readonly T[], next: readonly T[], keyOf: (term: T) => string): readonly T[] {
	const heldBy = new Map(held.map((term) => [keyOf(term), term]));
	const kept = next.map((term) => {
		const before = heldBy.get(keyOf(term));
		return before !== undefined && stated(before) === stated(term) ? before : term;
	});
	return kept.length === held.length && kept.every((term, i) => term === held[i]) ? held : kept;
}

/** Returns the unification `next` with the goals, waypoints, watched statements and criteria `held` states the same kept as `held` holds
 *  them, and `held` itself where the read changed nothing. */
function unificationKeeping(held: TUnification | null, next: TUnification): TUnification {
	if (held === null) return next;
	const goals = keepingHeld(held.goals, next.goals, (goal) => goal.domain) as TUnification["goals"];
	const waypoints = keepingHeld(held.waypoints, next.waypoints, (waypoint) => waypoint.outcome) as TUnification["waypoints"];
	const watched = keepingHeld(held.watched, next.watched, ({ standingQuery }) => standingQuery.id) as TUnification["watched"];
	const criteria = keepingHeld(held.criteria, next.criteria, ({ address }) => address) as TUnification["criteria"];
	const kept = { goals, waypoints, watched, criteria };
	const beside = (a: TUnification): string => stated({ ...a, goals: undefined, waypoints: undefined, watched: undefined, criteria: undefined });
	const unchanged = goals === held.goals && waypoints === held.waypoints && watched === held.watched && criteria === held.criteria && beside(held) === beside(next);
	return unchanged ? held : { ...next, ...kept };
}

/** An open goal's resolution as its graph draws it, and the paths projected from it. */
type TDrawnGoal = { readonly resolution: TGoalAffordance["resolution"]; readonly graph: TGraph };

/** Draw a goal's projected paths in its presenter. */
const feedGoalGraph = (presenter: TGraphPresenter, graph: TGraph): void => {
	const { quads, clusters } = graphToQuads(graph);
	presenter.setQuads(quads, clusters);
};

/** The type the goal's domain `domain` persists as, or the domain where it persists no type of another name. */
const persistedTypeOf = (domain: string): string => findDomain(domain)?.persistedAs ?? domain;

/** The count of the plans that reach a goal, in words. */
export const waysToReach = (count: number): string => (count === 1 ? "1 way to reach this" : `${count} ways to reach this`);

/** The line that opens a proved goal's plans: the plans' count, then what the reader does to produce the goal again. */
export const RUN_AGAIN_SAID = "Run again to produce another.";

/** The state a watched statement shows before its first evaluation. */
export const NOT_EVALUATED_YET = "not evaluated yet";

/** The label of the control that runs a requirement's feature tests that the config at `config` declares. */
export const runTestsLabel = (config: string): string => `Run its tests in ${config}`;

/** The label of the control that ensures a waypoint's outcome. */
export const ensureRunLabel = (outcome: string): string => `Ensure ${outcome}`;

/** The line that names the features a waypoint's facts are established by. */
export const establishedByLine = (features: string): string => `established by ${features}`;

/** Returns the step `method` names where actuality declares it and the page may not call it, and undefined otherwise. */
function lockedStep(method: string): TStepDefinition | undefined {
	const step = findStep(method);
	return step?.callable === false ? step : undefined;
}

/** Returns each step the page may not call that a rule among `waypoints` calls, once each, so the action it lacks is stated once and not in each rule. */
const lockedRuleSteps = (waypoints: readonly TWaypointEntry[]): TStepDefinition[] =>
	[...new Set(waypoints.filter((w) => w.paramSlots.length > 0).map((w) => w.method))].flatMap((method) => lockedStep(method) ?? []);

/** The derivation of a waypoint's verdict: its standing query's last evaluation, its standing query, or the step that ensures it. */
function waypointDerivation({ evaluatedBy, standingQuery, method }: TWaypointEntry): TBadgeDerivation {
	if (evaluatedBy !== null) return stepDerivation(evaluatedBy);
	if (standingQuery !== null) return individualRemedy(standingQuery);
	return { do: REMEDY.call, step: method };
}

export class ShuUnification extends ShuElement<typeof UnificationViewSchema> {
	static override persistFields = ["goalsOpen", "openFacets", "closedFacets", "closedBindings", "openProofs", "openGroups", "closedGroups"];

	/** The unification the panel shows: read from actuality, or given as a step's products. */
	readonly #unification = new LoadController<TUnification>(this, async (signal) => {
		const asOf = this.getAttribute("as-of");
		const read = await unificationRead(asOf === null ? undefined : asOf, signal);
		return read.ok ? { ok: true, value: this.noted(read.value) } : read;
	});

	/** The graph in the proof scene, which draws each criterion with what it conforms to and what it is part of, where the unification
	 *  lists a criterion. */
	override graphShown(): TGraphShown | undefined {
		return (this.unification?.criteria.length ?? 0) > 0 ? { scene: BUILT_IN_SCENE.proof } : undefined;
	}

	/** The unification the panel shows, or null before it is read. */
	private get unification(): TUnification | null {
		const page = this.#unification.page;
		return page === undefined ? null : page;
	}

	/** The discovery surface as linked data: every forward step (the deployment's callable verbs) and each goal's verdict: the core affordance shapes, uninvented. The served vocabulary terms don't type this composite, so it doesn't carry a type. */
	summarizeForContext(): TLinkedData | null {
		if (!this.unification) return null;
		return {
			"@id": "view:unification",
			name: "the steps this deployment offers from its current state, and the stated goals with their resolutions",
			forward: this.unification.forward.map((f) => ({
				method: f.method,
				gwta: f.gwta ?? "",
				inputDomains: f.inputDomains,
				outputDomains: f.outputDomains,
				readyToRun: f.readyToRun,
			})),
			goals: this.unification.goals.map((g) => ({ domain: g.domain, description: g.description, resolution: g.resolution })),
		};
	}

	private lastScrolledGoal: string | undefined = undefined;
	private lastScrolledWaypoint: string | undefined = undefined;
	private lastScrolledCriterion: string | undefined = undefined;
	constructor() {
		const { goal, waypoint } = normalizeSelection(PageHash.hashParam(GOAL_PARAM), PageHash.hashParam(WAYPOINT_PARAM), undefined, undefined);
		const addressed = PageHash.hashParam(CRITERION_PARAM);
		super(UnificationViewSchema, {
			openGoal: goal,
			openWaypoint: waypoint,
			goalsOpen: false,
			addressed,
			openFacets: [],
			closedFacets: [],
			closedBindings: [],
			openProofs: [],
			openGroups: [],
			closedGroups: [],
		});
		provideGraphScope(this, persistingUnder(GOAL_GRAPH_SCOPE));
	}

	protected override onConnected(): void {
		// Each open goal's graph announces a click on a node, which crosses the shadow root to the host: received here once.
		this.autoListen(this, SHU_EVENT.GRAPH_NODE_CLICK, (e) => this.onGraphNodeClick(e));
		// Hash restoration mounts the panel without products. Fetch the current snapshot
		// directly so real data shows instead of a forever-spinner. The setter path
		// still wins when products are threaded through (step invocation).
		if (this.unification === null) this.fetchInitial();
		// A step's end can change the facts the unification reads, so the panel reads the snapshot again after it. A read isn't
		// recorded as actuality's step, so the panel's own read doesn't end a step. Batched (rAF), so the connect-time history
		// replay collapses to one re-fetch per frame.
		this.autoTeardown(subscribeBatchedEvents({ onBatch: () => this.scheduleRefresh(), filter: isStepEnd }));
		// A standing query's evaluation writes its verdict outside any step, so a waypoint's verdict follows the store's announcement of a
		// write of the type of a standing query an entry links. A waypoint's registration is a step's, whose end reads its entry.
		this.autoTeardown(subscribeBatchedEvents({ onBatch: (events) => this.standingQueryTypes().some((label) => eventsAffectLabel(events, label)) && this.scheduleRefresh() }));
		// Back/forward navigation should re-sync the open goal / waypoint from the URL so the
		// panel reflects the address bar. Storing in history rather than state means
		// a copy-pasted URL also opens the right entry on first load.
		const fromHash = () => {
			const { goal, waypoint } = normalizeSelection(PageHash.hashParam(GOAL_PARAM), PageHash.hashParam(WAYPOINT_PARAM), this.state.openGoal, this.state.openWaypoint);
			// Write the normalized form back so the next reader sees a single selection.
			PageHash.mergeHashParams({ [GOAL_PARAM]: goal, [WAYPOINT_PARAM]: waypoint }, PageHash.HASH_WRITE.replacement);
			const addressed = PageHash.hashParam(CRITERION_PARAM);
			if (goal !== this.state.openGoal || waypoint !== this.state.openWaypoint || addressed !== this.state.addressed)
				this.setState({ openGoal: goal, openWaypoint: waypoint, addressed });
		};
		this.autoTeardown(PageHash.onHashChanged(fromHash));
	}

	readonly #clock = new ClockController(this);
	/** The types of the standing queries the waypoint entries link. */
	private standingQueryTypes(): string[] {
		return [...new Set((this.unification?.waypoints ?? []).flatMap(({ standingQuery }) => (standingQuery === null ? [] : [standingQuery.persistedAs])))];
	}

	/** Reads the unification again once per `UNIFICATION_REREAD_MS`, however many steps end: the first step end starts the
	 *  delay, and the rest arrive within it. */
	private scheduleRefresh(): void {
		this.#clock.coalesce(REFRESH, UNIFICATION_REREAD_MS, () => this.fetchInitial(true));
	}

	/** Selects the waypoint `outcome`, or ends its selection where it is selected: the address names it. */
	private toggleWaypoint(outcome: string): void {
		const next = this.state.openWaypoint === outcome ? undefined : outcome;
		PageHash.mergeHashParams({ [WAYPOINT_PARAM]: next, [GOAL_PARAM]: undefined }, PageHash.HASH_WRITE.replacement);
		this.setState({ openWaypoint: next, openGoal: undefined });
	}

	private toggleGoal(domain: string): void {
		const next = this.state.openGoal === domain ? undefined : domain;
		PageHash.mergeHashParams({ [GOAL_PARAM]: next }, PageHash.HASH_WRITE.replacement);
		this.setState({ openGoal: next });
	}

	/**
	 * View-open contract: `pane-opener` assigns this property with the products
	 * `show unification` produced. The forward/goals shape is required, fail fast
	 * if either is missing, without fallbacks.
	 */
	set products(p: Record<string, unknown>) {
		// <shu-page> coalesces the connect-time replay (one pane request per pane per frame), so a burst never reaches
		// here: apply the latest synchronously. The products carry the whole snapshot, waypoints included.
		const shown = this.noted(this.productsAs(ShownUnificationSchema, p));
		if (shown !== this.unification) this.#unification.hold(shown);
	}

	/** A step on a path opens in the actions bar to be run; a fact opens the step that produced it. */
	/** A node a reader opened in a goal's graph: a step opens in the actions bar, a fact opens the step that produced it. */
	private onGraphNodeClick(e: Event): void {
		const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
		const slot = (e.target as Element).slot;
		const node = nodeIn(this.goalGraphs.get(slot)?.graph, nodeId, `the goal graph in slot "${slot}"`);
		const invokes = node.invokes;
		if (invokes?.stepperName && invokes.stepName) {
			this.chooseStep(stepMethodName(invokes.stepperName, invokes.stepName));
			return;
		}
		const step = producingStepOf(node);
		if (step !== undefined) openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: typeShownIn(SHU_TAG.STEP_DETAIL), id: step } }, false);
	}

	/** Notes the actuality feature the unification is of, whose facts the panel shows, so a fact's step opens there, and
	 *  returns it with each term the panel holds unchanged kept as the panel holds it. */
	private noted(a: TUnification): TUnification {
		noteActualityFeature(a.actuality);
		return unificationKeeping(this.unification, a);
	}

	/** Reads the unification, or where the panel shows it, reads it again without leaving what it shows. A page
	 *  without a conduit, a standalone HTML before the page starts, doesn't have a site to read, and the panel stays on its
	 *  prompt until a snapshot arrives. */
	private fetchInitial(quiet = false): void {
		if (!hasConduit()) return;
		void (quiet ? this.#unification.reread() : this.#unification.run());
	}

	static observedHtmlAttributes = ["as-of"];

	protected override onAttributeChanged(name: string, oldValue: string | null, newValue: string | null): void {
		if (name === "as-of" && oldValue !== newValue && this.isConnected) this.fetchInitial();
	}

	private chooseStep(method: string, args?: Record<string, unknown>, auto?: boolean): void {
		this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_CHOOSE, { detail: { method, args, auto }, bubbles: true, composed: true }));
	}

	/**
	 * Hand the first step of a path to the actions-bar step input for any required
	 * arguments. After it runs and asserts its product, the resolver
	 * sees the new fact and the next step becomes reachable through normal affordances.
	 */
	private startPath(path: TPlan): void {
		const first = path.steps[0];
		if (!first) return;
		this.chooseStep(stepMethodName(first.stepperName, first.stepName));
	}

	/** Each open goal's projected paths, keyed by the slot its graph is shown in: a node a reader opens, and a path a
	 *  reader points at, are found in it. */
	private goalGraphs = new Map<string, TDrawnGoal>();

	/** Light the nodes a path runs through in its goal's graph and dim the rest; an undefined path ends the preview. */
	private previewPath(goalIdx: number, pathIdx: number | undefined): void {
		const slot = goalGraphSlot(this.goalDomainAt(goalIdx));
		const drawn = this.goalGraphs.get(slot);
		if (!drawn) return;
		presenterIn(this, slot)?.previewNodes(pathIdx === undefined ? null : pathNodeIds(drawn.graph, pathIdx));
	}

	private renderResolutionTpl(g: TGoalAffordance, goalIdx: number): TemplateResult {
		const r = g.resolution;
		if (r.unmet !== undefined) return html`<span>${r.unmetChain?.map((d, i) => html`${i > 0 ? " ← " : ""}${domainRef(d)}`)}: ${r.unmet}</span>`;
		const plansTpl = r.plans.length > 0 ? this.renderPlansSectionTpl(r.plans, goalIdx, r.verdict === VERDICT.proved) : "";
		// A proved goal can be produced again, so its plans render after the facts that prove it.
		if (r.verdict === VERDICT.proved)
			return html`<div data-concern=${SHU_CONCERNS["goal-facts"]} data-concern-key=${g.domain}>${r.factIds.map((id, i) => html`${i > 0 ? ", " : ""}${safeHTML(factIdRef(id))}`)} ${PROGRAM_SYMBOL.derives} ${g.domain}</div>${plansTpl}`;
		return html`${plansTpl}`;
	}

	/** Render the run-again / run-for-the-first-time section: heading, embedded goal-graph, path cards. */
	private renderPlansSectionTpl(plans: TPlan[], goalIdx: number, proved: boolean): TemplateResult {
		const action = proved ? RUN_AGAIN_SAID : "Pick one to start; the first step opens in the actions bar so you can supply any inputs.";
		return html`<div>${waysToReach(plans.length)}. ${action}</div>
			<div class="goal-graph" data-concern=${SHU_CONCERNS["goal-graph"]} data-concern-key=${this.goalDomainAt(goalIdx)}><slot name=${goalGraphSlot(this.goalDomainAt(goalIdx))}></slot></div>
			${plans.map((m, i) => this.renderPathCardTpl(m, goalIdx, i))}`;
	}

	/** The domain of the goal at an index: what the keys of page targets name a goal's parts by, since a goal's place in the list moves
	 *  as other goals come and go. */
	private goalDomainAt(goalIdx: number): string {
		const domain = this.unification?.goals[goalIdx]?.domain;
		if (domain === undefined) throw new Error(`shu-unification: goal ${goalIdx} doesn't exist`);
		return domain;
	}

	private renderPathCardTpl(path: TPlan, goalIdx: number, pathIdx: number): TemplateResult {
		if (!Array.isArray(path.steps)) throw new Error(`shu-unification: path[${pathIdx}] for goal ${goalIdx} doesn't have steps[]. Got: ${JSON.stringify(path).slice(0, 200)}`);
		if (!Array.isArray(path.bindings)) throw new Error(`shu-unification: path[${pathIdx}] for goal ${goalIdx} doesn't have bindings[]. Got: ${JSON.stringify(path).slice(0, 200)}`);
		for (const [i, s] of path.steps.entries()) {
			if (typeof s.stepperName !== "string" || typeof s.stepName !== "string") {
				throw new Error(`shu-unification: path step[${i}] is missing stepperName or stepName. Got: ${JSON.stringify(s)}`);
			}
		}
		const firstStepLabel = path.steps[0]?.gwta ?? `${path.steps[0]?.stepperName}.${path.steps[0]?.stepName}`;
		const goal = this.goalDomainAt(goalIdx);
		const start = html`<button class="start-path" data-concern=${SHU_CONCERNS["start-path"]} data-concern-key=${`${goal}-${pathIdx}`} data-goal-idx=${goalIdx} data-path-idx=${pathIdx} title=${`Open the first step (${firstStepLabel}) in the actions bar`} @click=${(): void => this.startPath(path)}>Start this path</button>`;
		const steps = path.steps.map((step) => stepMethodName(step.stepperName, step.stepName));
		return statedEntryTpl({
			concern: pageConcern("path-card", `${goalIdx}-${pathIdx}`),
			subject: html`Path ${pathIdx + 1}: ${goal} ${PROGRAM_SYMBOL.neck} ${start}`,
			detail: html`<ol class="plan-steps">${path.steps.map((s) => html`<li>${stepRef(stepMethodName(s.stepperName, s.stepName))}${s.gwta ? html`, ${s.gwta}` : ""}</li>`)}</ol>
				${path.bindings.length > 0 ? this.renderBindingsTpl(path.bindings, [goal, JSON.stringify(steps)]) : ""}`,
			onPoint: (pointed) => this.previewPath(goalIdx, pointed ? pathIdx : undefined),
		});
	}

	private renderBindingsTpl(bindings: TBinding[], path: readonly string[]): TemplateResult {
		return html`<div>inputs: ${bindings.map((b, i) => {
			if (typeof b.domain !== "string") throw new Error(`shu-unification: binding[${i}] doesn't have a domain. Got: ${JSON.stringify(b)}`);
			const sep = i > 0 ? html`, ` : "";
			if (b.kind === "fact") {
				if (typeof b.factId !== "string") throw new Error(`shu-unification: fact-binding[${i}] (domain ${b.domain}) doesn't have a factId. Got: ${JSON.stringify(b)}`);
				return html`${sep}<span class="binding-fact">${domainRef(b.domain)}#${safeHTML(factIdRef(b.factId))}</span>`;
			}
			if (b.kind === "composite") return html`${sep}${this.renderCompositeBindingTpl(b.domain, b.fields, [...path, String(i)])}`;
			return html`${sep}<span class="binding-arg">${domainRef(b.domain)} (you supply)</span>`;
		})}</div>`;
	}

	private renderAsOfBannerTpl(): TemplateResult | "" {
		const asOf = this.getAttribute("as-of");
		if (!asOf) return "";
		return html`<div class="banner warn">replay as of <code>${asOf}</code>, facts asserted after this seqPath are hidden. <button @click=${(): void => this.removeAttribute("as-of")}>back to live</button></div>`;
	}

	/** Render a composite binding as a nested tree of per-field bindings. Field bindings can recurse into further composites (via topology.ranges chains). Fact / argument leaves render with the same vocabulary as flat bindings, "✓ existing fact" vs "(you supply)" at every level. */
	private renderCompositeBindingTpl(domain: TDomainKey, fields: TFieldBinding[], path: readonly string[]): TemplateResult {
		const key = JSON.stringify([...path, domain]);
		return html`<div class="composite-binding">${disclosure(
			html`<span class="binding-composite">${domainRef(domain)}</span>`,
			html`<ul class="composite-fields">${fields.map((f) => {
				// U-DECISION: a field's domain is a resource of its own, so it links its view through domainRef; a primitive field's type
				// stays text.
				const typeLabel = f.fieldDomain === "" ? f.fieldType || "value" : domainRef(f.fieldDomain);
				const optionalMark = f.optional ? "?" : "";
				const domainSuffix = html`<span class="field-domain">: ${typeLabel}${optionalMark}</span>`;
				if (f.kind === "fact") return html`<li><span class="field-name">${f.fieldName}</span>${domainSuffix} ${safeHTML(factIdRef(f.factId))}</li>`;
				if (f.kind === "composite")
					return html`<li><span class="field-name">${f.fieldName}</span>${domainSuffix} ${this.renderCompositeBindingTpl(f.fieldDomain || domain, f.fields, [...path, domain, f.fieldName])}</li>`;
				return html`<li><span class="field-name">${f.fieldName}</span>${domainSuffix} <code class="binding-arg">(you supply)</code></li>`;
			})}</ul>`,
			!this.state.closedBindings.includes(key),
			{
				count: fields.length,
				concern: pageConcern("unification-binding"),
				onToggle: (open) => this.setState({ closedBindings: open ? this.state.closedBindings.filter((closed) => closed !== key) : [...this.state.closedBindings, key] }),
			},
		)}</div>`;
	}

	/** A feature of a suite's config as its latest run left it: its verdict, which opens the derivation of the feature's run, and its path, which links its file
	 *  where a package holds it, else its test case; then, where its run didn't pass or ran for a change, how it ended and why. */
	private featureTpl({ config, path, outcome, generatedBy, cause }: TSuiteFeature, criterion: TCriterion): TemplateResult {
		const test = featureTestId(config, path);
		const why = cause === null ? NO_CAUSE_RECORDED : featureCauseSaid(cause);
		const about = { persistedAs: EARL_LABEL.testCase, id: test };
		const badge = { state: TEST_VERDICT_OF_OUTCOME[outcome], derivation: stepDerivation(generatedBy) };
		const stated = outcome !== EARL_OUTCOME.passed || (cause !== null && CHANGE_CAUSES.has(cause.kind));
		return statedEntryTpl({
			concern: pageConcern("unification-feature", test),
			badge: { badge, concern: pageConcern("unification-feature-state", test), sentence: `${path} ${outcome}: ${why}`, about },
			subject:
				criterion.source === undefined
					? recordRef(about, path, pageConcern("unification-test-case", test))
					: sourceRef(criterion.source, pageConcern("unification-source", test), path),
			said: stated ? `${outcome}, ${why}` : undefined,
		});
	}

	/** The standing query a waypoint is registered as, linked to its record, which the page's graph marks as its current subject, with the
	 *  control that opens the derivation of its last evaluation; or the cause the read rule states of a proof that isn't a read. */
	private renderStandingQueryTpl(w: TWaypointEntry): TemplateResult | typeof nothing {
		if (w.readRefusal !== null) return html`<div data-concern=${SHU_CONCERNS["waypoint-unwatched"]} data-concern-key=${w.outcome}>not watched: ${causeSaid(w.readRefusal)}</div>`;
		if (w.standingQuery === null) return nothing;
		return html`<div>watched as ${recordRef(w.standingQuery, w.standingQuery.id, pageConcern("waypoint-standing-query", w.outcome))} ${w.evaluatedBy === null ? "" : whyTpl(w.evaluatedBy)}</div>`;
	}

	// X-DECISION: a waypoint whose standing query hasn't been evaluated, or that isn't watched, has no step record of its verdict, so its
	// badge opens its standing query's record, or the step that ensures it in the step caller.
	/** The badge of a waypoint's verdict, described by its cause where it isn't proved: it opens the derivation of the standing query's
	 *  last evaluation, the standing query, or the step that ensures the waypoint, the first that applies. */
	private waypointBadge(w: TWaypointEntry): TBadgeShown {
		const sentence = w.verdict === VERDICT.proved ? `${w.outcome} is ensured` : `${w.outcome} needs proof: ${w.cause}`;
		return { badge: { state: w.verdict, derivation: waypointDerivation(w) }, concern: pageConcern("waypoint-state", w.outcome), sentence, about: w.standingQuery };
	}

	/** A statement a subscriber watches: the badge of its last evaluation's verdict, which opens that evaluation's derivation, or before its
	 *  first evaluation the badge of an unknown verdict, which opens its standing query; the name it is watched as and its line, then its
	 *  cause and its standing query. */
	private renderWatchedTpl(w: TWatchedStatement): TemplateResult {
		const { id } = w.standingQuery;
		const derivation = w.evaluatedBy === null ? individualRemedy(w.standingQuery) : stepDerivation(w.evaluatedBy);
		const state = w.verdict === null ? NOT_EVALUATED_YET : w.cause;
		const verdict = w.verdict ?? VERDICT.unknown;
		const sentence = state === null ? `${w.name} is ${verdict}` : `${w.name} is ${verdict}: ${state}`;
		return statedEntryTpl({
			concern: pageConcern("watched", id),
			badge: { badge: { state: verdict, derivation }, concern: pageConcern("watched-state", id), sentence, about: w.standingQuery },
			subject: html`${w.name} <code>${w.statement}</code>`,
			said: html`${state === null ? nothing : `${state}; `}watched as ${recordRef(w.standingQuery, id)}`,
		});
	}

	/** A waypoint: its verdict's badge, the control that selects it, its description and the features that establish and use it, then its
	 *  proof, its standing query and the control that ensures it. A waypoint that takes arguments is
	 *  a rule: its slots are the inputs of the step caller that ensures the line they fill, and a verdict or a standing query is stated of a
	 *  line, not of the rule. */
	private renderWaypointEntryTpl(w: TWaypointEntry): TemplateResult {
		const rule = w.paramSlots.length > 0;
		const proof =
			w.proofStatements.length > 0
				? disclosure("Proof", html`${w.proofStatements.map((p, i) => html`${i > 0 ? " · " : ""}<code>${p}</code>`)}`, this.state.openProofs.includes(w.outcome), {
						count: w.proofStatements.length,
						concern: pageConcern("waypoint-proof", w.outcome),
						onToggle: (open) => this.setState({ openProofs: listWith(this.state.openProofs, w.outcome, open) }),
					})
				: nothing;
		const ensure = rule
			? lockedStep(w.method) === undefined
				? html`<shu-step-caller step=${w.method} params=${JSON.stringify(w.args)} call-index=${String(this.unification?.waypoints.indexOf(w))}></shu-step-caller>`
				: nothing
			: html`<button class="ensure" type="button" data-concern=${SHU_CONCERNS["waypoint-run"]} data-concern-key=${w.outcome} ${labelledAs(ensureRunLabel(w.outcome))} @click=${(): void => this.chooseStep(w.method, w.args)}>Ensure</button>`;
		const established = w.establishedBy.length > 0 ? `; ${establishedByLine(w.establishedBy.join(", "))}` : "";
		const used = w.usedBy.length > 0 ? `; used by ${w.usedBy.join(", ")}` : "";
		return statedEntryTpl({
			concern: pageConcern("waypoint", w.outcome),
			badge: rule ? undefined : this.waypointBadge(w),
			subject: html`<button class="entry-control" type="button" ${controlState("pressed", this.state.openWaypoint === w.outcome)} data-concern=${SHU_CONCERNS["waypoint-select"]} data-concern-key=${w.outcome} @click=${(): void => this.toggleWaypoint(w.outcome)}>${w.outcome}</button>`,
			said: `${w.description}${established}${used}`,
			selected: this.state.openWaypoint === w.outcome,
			detail: html`${rule || w.verdict === VERDICT.proved ? nothing : html`<div>${w.cause}</div>`}${proof}${rule ? nothing : this.renderStandingQueryTpl(w)}${ensure}`,
		});
	}

	/** Layout only: an entry's colours come from its state, through the shared entry's styles. */
	static styles = [
		shuBaseStyles,
		css`
		:host { display: block; padding: var(--shu-space-3) var(--shu-space-4); }
		${unsafeCSS(STATED_ENTRY_CSS)}
		${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
		.entry-control { background: transparent; border: 0; padding: 0; font: inherit; color: var(--shu-link); cursor: pointer; text-align: left; }
		.entry-control[aria-pressed="true"], .entry-control[aria-expanded="true"] { font-weight: 600; }
		button.ensure:not(:disabled), button.start-path:not(:disabled) { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
		.ensure:hover, .start-path:hover { filter: brightness(1.1); }
		.stated-detail .ensure, .stated-detail shu-step-caller { display: block; margin-top: var(--shu-space-2); }
		.goal-graph { display: block; height: 320px; margin: var(--shu-space-2) 0; }
		.plan-steps, .composite-fields { margin: var(--shu-space-1) 0 var(--shu-space-1) var(--shu-space-6); padding: 0; }
		.binding-fact { color: var(--shu-success); }
		.binding-arg { color: var(--shu-warn); }
		.binding-composite { color: var(--shu-pred); }
		.composite-binding { display: inline-block; margin: 0 var(--shu-space-2); }
		.composite-binding > .shu-disclosure { margin: 0; }
		.field-domain { color: var(--shu-pred); font-size: var(--shu-font-xs); }
		.facet-holds { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); margin: var(--shu-space-1) 0 var(--shu-space-2); }
		.criteria { display: flex; flex-direction: column; gap: var(--shu-space-1); }
		.criteria > .stated-entry + .stated-entry { margin-top: 0; }
		.criterion[data-addressed] > .stated-entry { background: var(--shu-bg-info-soft); }
		.facet-terms { color: var(--shu-fg-muted); }
		${unsafeCSS(SHU_ROW_LINE_CSS)}
		.group { margin-left: var(--shu-space-3); padding-left: var(--shu-space-3); border-left: var(--shu-border-w) solid var(--shu-border); }
		.group > .shu-disclosure { margin-block: var(--shu-space-1); }
		.relation { display: block; }
	`,
	];

	render(): TemplateResult {
		const shown = this.#unification.completed ? this.unification : null;
		return html`
			${this.unification ? safeHTML(this.emitHypermediaScript({ "@type": "goal-unification", ...this.unification })) : ""}
			${this.renderAsOfBannerTpl()}
			${this.#unification.render<TemplateResult | typeof nothing>({ ...loadRenders(html`Loading unification`), pending: () => nothing, completed: () => nothing })}
			${
				this.#unification.pending
					? emptyState({
							message: "The Unification view has nothing to show yet.",
							next: html`Read it with ${stepRef(SHOW_UNIFICATION_METHOD)}, or run any step: this panel updates each time a step ends.`,
							concern: pageConcern("unification-empty"),
						})
					: nothing
			}
			${this.#unplanned === undefined ? nothing : this.unplannedTpl(this.#unplanned)}
			${shown === null ? nothing : this.sectionsTpl(shown)}
		`;
	}

	/** What the view states of the record `plan` it plans no path to: the steps that each produce a record of its type, where the page may
	 *  call one, or that it may call none. */
	private unplannedTpl(plan: string): TemplateResult {
		const producers = producersOf(this.unification?.forward ?? [], plan, persistedTypeOf);
		const said = producers.length === 0 ? noPathSaid(plan) : html`${producedDirectlySaid(plan)} ${producers.map((method, at) => html`${at === 0 ? "" : ", "}${stepRef(method)}`)}`;
		return html`<p data-concern=${SHU_CONCERNS["unification-unplanned"]}>${said}</p>`;
	}

	/** Whether the section of `facet` shows its criteria: where a reader opened it, where it holds the criterion the address names, or where
	 *  a reader didn't close it and it holds at most `FACET_OPEN_AT` criteria. */
	private facetOpen(facet: TCriterionFacet, criteria: readonly TCriterion[]): boolean {
		const { openFacets, closedFacets, addressed } = this.state;
		if (openFacets.includes(facet) || criteria.some(({ address }) => address === addressed)) return true;
		return !closedFacets.includes(facet) && criteria.length <= FACET_OPEN_AT;
	}

	/** Opens or closes the section of `facet` as a reader did; a section closed while it holds the addressed criterion ends the address. */
	private toggleFacet(facet: TCriterionFacet, criteria: readonly TCriterion[], open: boolean): void {
		const { openFacets, closedFacets, addressed } = this.state;
		const ends = !open && criteria.some(({ address }) => address === addressed);
		if (ends) PageHash.mergeHashParams({ [CRITERION_PARAM]: undefined }, PageHash.HASH_WRITE.replacement);
		this.setState({ openFacets: listWith(openFacets, facet, open), closedFacets: listWith(closedFacets, facet, !open), ...(ends ? { addressed: undefined } : {}) });
	}

	/** The section of `facet`: its label, the ontology its criteria hold under, its criteria's count and the tally of their states; open, the
	 *  line that states what its criteria are, then each criterion in the order C9 states. The waypoints' section first states, once, each
	 *  step a rule calls that the page may not call. The requirements' section nests each requirement beneath the one it is part of, and
	 *  the features' section nests each feature beneath the config that runs it. */
	private facetTpl(facet: TCriterionFacet, criteria: readonly TCriterion[], u: TUnification, cards: TCards): TemplateResult {
		const open = this.facetOpen(facet, criteria);
		const locked = facet === TEST_CASE_KIND.waypoint ? lockedRuleSteps(u.waypoints) : [];
		const placements = facet === CRITERION_CLASS.requirement ? this.placements(criteria, cards) : undefined;
		const entries =
			facet === TEST_CASE_KIND.feature
				? this.configsTpl(criteria, cards, u)
				: this.criteriaTpl(placements === undefined ? criteria : (placements.under.get(null) ?? []), cards, u, placements);
		const body = html`<div class="facet-holds" data-concern=${SHU_CONCERNS["unification-facet-holds"]} data-concern-key=${facet}>${FACET_HOLDS[facet]}</div>
			<div class="criteria" data-copy=${JSON.stringify(criteria, null, 2)}>${locked.map((step) => html`<shu-refusal .refusal=${lacksActionCallRefused(step.method, pageLacksFor(step))}></shu-refusal>`)}${entries}</div>`;
		const label = html`${UNIFICATION_FACET[facet]} <span class="facet-terms">${facetTermsTpl(facet, u.requirementClasses)}</span>`;
		return disclosure(label, open ? body : html``, open, {
			count: criteria.length,
			tally: stateTally(criteria.map(criterionState)),
			concern: pageConcern("unification-facet", facet),
			onToggle: (opened) => this.toggleFacet(facet, criteria, opened),
		});
	}

	/** Each criterion of `criteria`, in their order. */
	private criteriaTpl(criteria: readonly TCriterion[], cards: TCards, u: TUnification, placements: TPlacements | undefined): TemplateResult {
		return html`${repeat(
			criteria,
			({ address }) => address,
			(criterion) => this.criterionTpl(criterion, cards, u, placements),
		)}`;
	}

	/** The features of `features` beneath the config that runs them, each config in the order its first feature takes, labelled by its
	 *  folder and file, which link the config's file where a package holds it. */
	private configsTpl(features: readonly TCriterion[], cards: TCards, u: TUnification): TemplateResult[] {
		const byConfig = new Map<string, TCriterion[]>();
		for (const feature of features) byConfig.set(configOf(feature), [...(byConfig.get(configOf(feature)) ?? []), feature]);
		return [...byConfig].map(([config, held]) => {
			const subject = held.find((feature) => feature.subject !== undefined)?.subject;
			const label = subject === undefined ? configShown(config) : sourceRef(subject, pageConcern("unification-config-source", config), configShown(config));
			const addressed = held.some(({ address }) => address === this.state.addressed);
			return this.groupTpl(config, label, held, addressed, () => this.criteriaTpl(held, cards, u, undefined), pageConcern("unification-config", config));
		});
	}

	/** The criteria `held` beneath `label`, indented beside a guide line, with their count and the tally of their states. The group shows
	 *  them where a reader opened it, where the address names one of them (`addressed`), or where a reader didn't close it and it holds at
	 *  most `FACET_OPEN_AT` criteria; a group closed while the address names one of them ends the address. */
	private groupTpl(
		key: string,
		label: TemplateResult | string,
		held: readonly TCriterion[],
		addressed: boolean,
		entries: () => TemplateResult,
		concern: TPageConcern,
	): TemplateResult {
		const { openGroups, closedGroups } = this.state;
		const open = openGroups.includes(key) || addressed || (!closedGroups.includes(key) && held.length <= FACET_OPEN_AT);
		const toggle = (opened: boolean): void => {
			const ends = !opened && addressed;
			if (ends) PageHash.mergeHashParams({ [CRITERION_PARAM]: undefined }, PageHash.HASH_WRITE.replacement);
			this.setState({ openGroups: listWith(openGroups, key, opened), closedGroups: listWith(closedGroups, key, !opened), ...(ends ? { addressed: undefined } : {}) });
		};
		return html`<div class="group">${disclosure(label, open ? entries() : html``, open, { count: held.length, tally: stateTally(held.map(criterionState)), concern, onToggle: toggle })}</div>`;
	}

	/** The placements of `requirements`, each requirement's parts in the order C9 states. */
	private placements(requirements: readonly TCriterion[], cards: TCards): TPlacements {
		const placed = placementsOf(requirements, cards);
		const under = new Map<string | null, TCriterion[]>();
		for (const requirement of requirements) {
			const whole = placed.get(requirement.address) ?? null;
			under.set(whole, [...(under.get(whole) ?? []), requirement]);
		}
		return { placed, under };
	}

	/** A criterion, drawn by the card of its kind's entry where the unification lists one, which keeps its own targets, and otherwise by
	 *  its own entry: a requirement's with its relations and the requirements placed beneath it. */
	private criterionTpl(criterion: TCriterion, cards: TCards, u: TUnification, placements: TPlacements | undefined): TemplateResult {
		const { address } = criterion;
		const waypoint = cards.waypoints.get(address);
		const watched = cards.watched.get(address);
		const feature = cards.features.get(address);
		const card =
			waypoint !== undefined
				? this.renderWaypointEntryTpl(waypoint)
				: watched !== undefined
					? this.renderWatchedTpl(watched)
					: feature !== undefined
						? this.featureTpl(feature, criterion)
						: undefined;
		if (card !== undefined)
			return html`<div class="criterion" ?data-addressed=${this.state.addressed === address} data-concern=${SHU_CONCERNS["unification-criterion"]} data-concern-key=${address}>${card}</div>`;
		if (criterion.class !== CRITERION_CLASS.requirement) return this.testCaseEntryTpl(criterion);
		if (placements === undefined) throw new Error(`shu-unification: the requirement ${address} is listed outside the requirements' section`);
		return this.requirementTpl(criterion, cards, u, placements);
	}

	/** The badge of a criterion's verdict, which opens `derivation`: a test case's (testCaseDerivation), or a requirement's the derivation of its verdict. */
	private criterionBadge(criterion: TCriterion, record: TIndividualAddress, derivation: TBadgeDerivation = testCaseDerivation(criterion, record)): TBadgeShown {
		const state = criterionState(criterion);
		return { badge: { state, derivation }, concern: pageConcern("unification-criterion-state", criterion.address), sentence: `${criterion.name} is ${state}`, about: record };
	}

	/** A test case the unification reads from the store and lists no entry of its kind for: its badge, its record, whether an invalidation
	 *  flags it, and the files it names. */
	private testCaseEntryTpl(criterion: TCriterion): TemplateResult {
		const record = recordOf(criterion);
		return statedEntryTpl({
			concern: pageConcern("unification-criterion", criterion.address),
			badge: this.criterionBadge(criterion, record),
			subject: recordRef(record, criterion.name),
			said: saidOf([criterion.stale ? STALE_SAID : nothing, ...filesOf(criterion, criterion.address)]),
			selected: this.state.addressed === criterion.address,
		});
	}

	/** A requirement: its badge, which opens the derivation of its verdict; its type where several types' records are requirements; its
	 *  record and its task states; whether an invalidation flags it; the tests its verdict is judged by; each target it conforms to, linked
	 *  to its record and its file; each requirement it is part of beyond the one it is placed beneath, and each part not placed beneath it;
	 *  then the requirements placed beneath it. A relation that relates nothing isn't stated. */
	private requirementTpl(criterion: TCriterion, cards: TCards, u: TUnification, placements: TPlacements): TemplateResult {
		const { address, name, tests, targets, parts: held, wholes, taskStates } = criterion;
		const record = recordOf(criterion);
		const linked = (list: readonly string[]) =>
			list.map(
				(one, i) => html`${i > 0 ? ", " : ""}${linkTpl(unificationHref(CRITERION_PARAM, one), criterionName(one, cards), { concern: pageConcern("unification-part", one) })}`,
			);
		const targetsTpl = targets.map(
			({ record: target, source }, i) =>
				html`${i > 0 ? ", " : ""}${recordRef(target, target.id, pageConcern("unification-target", target.id))}${source === undefined ? nothing : html` (${sourceRef(source)})`}`,
		);
		const beneath = placements.under.get(address) ?? [];
		const nested = new Set(beneath.map((part) => part.address));
		const otherWholes = wholes.filter((whole) => whole !== placements.placed.get(address));
		const otherParts = held.filter((part) => !nested.has(part));
		const said = saidOf([
			criterion.stale ? STALE_SAID : nothing,
			tests.length === 0 ? nothing : html`${TESTED_BY_SAID} ${linked(tests)}`,
			targets.length === 0 ? nothing : html`${relationTpl("targets")} ${targetsTpl}`,
			otherWholes.length === 0 ? nothing : html`${relationTpl("wholes")} ${linked(otherWholes)}`,
			otherParts.length === 0 ? nothing : html`${relationTpl("parts")} ${linked(otherParts)}`,
		]);
		const typed = u.requirementClasses.length > 1 ? html`${typeRef(record.persistedAs)} ` : nothing;
		const parts =
			beneath.length === 0
				? nothing
				: this.groupTpl(
						address,
						html`${name} ${relationTpl("parts")}`,
						beneath,
						this.addressedBeneath(address, placements),
						() => this.criteriaTpl(beneath, cards, u, placements),
						pageConcern("unification-parts", address),
					);
		const runs = testsRunsOf(
			u.criteria.filter((one) => tests.includes(one.address)),
			heldStepsOf(),
		).map(
			({ config, method, args }) =>
				html` <button type="button" data-concern=${SHU_CONCERNS["unification-run-tests"]} data-concern-key=${`${address} ${config}`} @click=${() => this.chooseStep(method, args)}>${runTestsLabel(configShown(config))}</button>`,
		);
		return html`<div class="criterion" ?data-addressed=${this.state.addressed === address}>${statedEntryTpl({
			concern: pageConcern("unification-criterion", address),
			badge: this.criterionBadge(criterion, record, requirementDerivation(record)),
			subject: html`${typed}${recordRef(record, name)}${taskStates === undefined ? nothing : html` ${taskStatesTpl(taskStates)}`}`,
			said,
			selected: this.state.addressed === address,
		})}${runs}${parts}</div>`;
	}

	/** Whether the criterion the address names is placed beneath the requirement `address`, at any depth. */
	private addressedBeneath(address: string, { placed }: TPlacements): boolean {
		const seen = new Set<string>();
		for (let at = this.state.addressed; at !== undefined && !seen.has(at); ) {
			seen.add(at);
			const under = placed.get(at);
			if (under === undefined || under === null) return false;
			if (under === address) return true;
			at = under;
		}
		return false;
	}

	/** The view's sections: the controls that open each built-in scene of the graph that draws the criteria's types, where more than one
	 *  does, then one section for each facet that holds a criterion, in the order `CRITERION_FACETS` states, then the goals; where no
	 *  section holds an entry, what the view reads and where its steps are listed. */
	private sectionsTpl(u: TUnification): TemplateResult {
		const cards = cardsOf(u);
		const sections = [...facetsOf(u.criteria).map(([facet, criteria]) => this.facetTpl(facet, criteria, u, cards)), ...(u.goals.length === 0 ? [] : [this.goalsTpl(u.goals)])];
		if (sections.length > 0)
			return html`${layoutLinksTpl(
				u.criteria.flatMap(({ record }) => (record === undefined ? [] : [record.persistedAs])),
				2,
			)}${sections}`;
		return emptyState({
			message: "None of the loaded steps produces a goal, and actuality holds no criterion.",
			next: html`The steps actuality declares: ${stepRef(SHOW_STEPS_METHOD)}.`,
		});
	}

	/** The section of the logic program's goals, which aren't criteria: its label, the notation of a goal's query and its derivation, its
	 *  goals' count and the tally of their verdicts; open, the line that states what a goal is, then each goal in the order C9 states. It
	 *  stays closed unless a reader opens it or the address names a goal; closed while it names one, it ends the address. */
	private goalsTpl(goals: readonly TGoalAffordance[]): TemplateResult {
		const { goalsOpen, openGoal } = this.state;
		const open = goalsOpen || openGoal !== undefined;
		const ordered = [...goals].sort((a, b) => STATE_RANK[a.resolution.verdict] - STATE_RANK[b.resolution.verdict]);
		const body = html`<div class="facet-holds" data-concern=${SHU_CONCERNS["unification-goals-holds"]}>${GOAL_HOLDS}</div>
			<div class="criteria">${repeat(
				ordered,
				({ domain }) => domain,
				(goal) => this.renderGoalTpl(goal, goals.indexOf(goal), openGoal),
			)}</div>`;
		const label = html`${UNIFICATION_GOALS_SAID} <span class="facet-terms">${PROGRAM_SYMBOL.query} domain, Body ${PROGRAM_SYMBOL.derives} Goal</span>`;
		const toggle = (opened: boolean): void => {
			if (!opened && openGoal !== undefined) PageHash.mergeHashParams({ [GOAL_PARAM]: undefined }, PageHash.HASH_WRITE.replacement);
			this.setState({ goalsOpen: opened, ...(opened ? {} : { openGoal: undefined }) });
		};
		return disclosure(label, open ? body : html``, open, {
			count: goals.length,
			tally: stateTally(goals.map(({ resolution }) => resolution.verdict)),
			concern: pageConcern("unification-goals"),
			onToggle: toggle,
		});
	}

	/** A goal: its verdict's badge, which opens its domain, the control that opens its paths, and its description; open, its resolution. */
	private renderGoalTpl(g: TGoalAffordance, idx: number, openGoal: string | undefined): TemplateResult {
		if (typeof g.description !== "string")
			throw new Error(
				`shu-unification: goal "${g.domain}" is missing a description. The goal-domain registry must declare one, see TRegisteredDomain.description. Got: ${JSON.stringify(g).slice(0, 200)}.`,
			);
		const isOpen = openGoal === g.domain;
		const { verdict, unmet } = g.resolution;
		const sentence = unmet === undefined ? `${g.domain} is ${verdict}` : `${g.domain} is ${verdict}: ${unmet}`;
		const derivation = typeCollectionRemedy(persistedTypeOf(g.domain));
		// A goal's description is its domain's declaration, not a record field, in the media the domain registry declares for it. The
		// registry reads hold no catalog, so the view renders before the page reads actuality's steps.
		return statedEntryTpl({
			concern: pageConcern("goal", g.domain),
			badge: { badge: { state: verdict, derivation }, concern: pageConcern("goal-state", g.domain), sentence, about: null },
			subject: html`<button class="entry-control" type="button" data-goal-domain=${g.domain} ${this.controlOf("openGoal", g.domain)} data-concern=${SHU_CONCERNS["goal-toggle"]} data-concern-key=${g.domain} @click=${(e: Event): void => this.onGoalHeaderClick(e, g.domain)}>${PROGRAM_SYMBOL.query} ${g.domain}</button>`,
			said: describedTpl({ description: g.description, descriptionMedia: findDomain(g.domain)?.descriptionMedia }),
			selected: isOpen,
			detail: isOpen ? this.renderResolutionTpl(g, idx) : undefined,
		});
	}

	/** The record a reader asked the view to plan a path to where it plans none, which the view states. */
	#unplanned: string | undefined;

	/** Moves the address that asks for a path to a record (PLAN_PARAM) to where the view plans it, once the unification is read: the
	 *  record's criterion, else the goal of its type. Where the view plans none, it states so. */
	private followPlan(): void {
		const plan = PageHash.hashParam(PLAN_PARAM);
		const u = this.unification;
		if (plan === undefined || u === null) return;
		const planned = planAddress({ criteria: u.criteria, goals: u.goals.map(({ domain }) => ({ domain, type: persistedTypeOf(domain) })) }, plan);
		this.#unplanned = planned === undefined ? plan : undefined;
		PageHash.mergeHashParams({ [PLAN_PARAM]: undefined, ...planned }, PageHash.HASH_WRITE.replacement);
		if (planned === undefined) this.requestUpdate();
	}

	/** Header click intercepts text selection: a drag-select of the description (to copy it) must not also toggle open/closed. Otherwise route to `toggleGoal`. */
	private onGoalHeaderClick(e: Event, domain: string): void {
		const button = e.currentTarget as HTMLElement;
		const selection = button.ownerDocument.getSelection();
		if (selection && selection.toString().length > 0) return;
		this.toggleGoal(domain);
	}

	protected updated(_changedProperties: PropertyValues): void {
		if (!this.shadowRoot) return;
		this.followPlan();
		// Each open goal's paths are projected and drawn by the site's graph presenter, mounted in light DOM in the goal's
		// slot, once for each resolution the goal holds: a read that leaves the goal as it was leaves its graph. A presenter
		// whose goal is no longer open goes with it.
		const open = new Map<string, TDrawnGoal>();
		for (const wrapper of Array.from(this.shadowRoot.querySelectorAll<HTMLElement>(".goal-graph"))) {
			const goal = this.unification?.goals.find(({ domain }) => domain === wrapper.dataset.concernKey);
			if (!goal) continue;
			if (goal.resolution.unmet !== undefined) continue;
			const slot = goalGraphSlot(goal.domain);
			const drawn = this.goalGraphs.get(slot);
			if (drawn?.resolution === goal.resolution) {
				open.set(slot, drawn);
				continue;
			}
			const graph: TGraph = projectGoalPaths(goal.resolution);
			open.set(slot, { resolution: goal.resolution, graph });
			const presenter = presenterIn(this, slot);
			if (presenter) feedGoalGraph(presenter, graph);
			else void mountGraphPresenter(this, slot).then((mounted) => mounted && feedGoalGraph(mounted, graph));
		}
		this.goalGraphs = open;
		for (const presenter of Array.from(this.querySelectorAll<HTMLElement>(":scope > [data-external]"))) if (!this.goalGraphs.has(presenter.slot)) presenter.remove();

		// Scroll only once per open-goal / open-waypoint change; leaves manual scroll alone during live re-renders. Walk the relevant data attribute to find the card, avoiding `CSS.escape` (jsdom doesn't ship it) and domain-name characters that need CSS-attribute-selector escaping.
		const openGoal = this.state.openGoal;
		const openWaypoint = this.state.openWaypoint;
		const findByAttr = (attr: string, value: string): HTMLElement | null => {
			for (const el of Array.from(this.shadowRoot?.querySelectorAll<HTMLElement>(`[${attr}]`) ?? [])) {
				if (el.getAttribute(attr) === value) return el;
			}
			return null;
		};
		if (openGoal === undefined) this.lastScrolledGoal = undefined;
		else if (openGoal !== this.lastScrolledGoal) {
			const card = findByAttr("data-goal-domain", openGoal);
			if (card) {
				requestAnimationFrame(() => revealInDocument(card, { block: "start", inline: "nearest", behavior: "auto" }));
				this.lastScrolledGoal = openGoal;
			}
		}
		const { addressed } = this.state;
		if (addressed === undefined) this.lastScrolledCriterion = undefined;
		else if (addressed !== this.lastScrolledCriterion) {
			const card = this.shadowRoot.querySelector<HTMLElement>(concernSelector(pageConcern("unification-criterion", addressed)));
			if (card) {
				requestAnimationFrame(() => revealInDocument(card, { block: "start", inline: "nearest", behavior: "auto" }));
				this.lastScrolledCriterion = addressed;
			}
		}
		if (openWaypoint === undefined) this.lastScrolledWaypoint = undefined;
		else if (openWaypoint !== this.lastScrolledWaypoint) {
			const card = this.shadowRoot.querySelector<HTMLElement>(concernSelector(pageConcern("waypoint", openWaypoint))) ?? null;
			if (card) {
				requestAnimationFrame(() => revealInDocument(card, { block: "start", inline: "nearest", behavior: "auto" }));
				this.lastScrolledWaypoint = openWaypoint;
			}
		}
	}
}

defineElement(SHU_TAG.UNIFICATION, ShuUnification);
