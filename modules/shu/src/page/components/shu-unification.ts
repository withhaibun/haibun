/**
 * ShuUnification: the Unification view, which lists the runnable steps, each goal's verdict and the waypoints.
 *
 * Clicking a step hands the method to the actions-bar step input via STEP_CHOOSE:
 * the same flow as picking a step from the combo. The panel never invokes RPCs
 * itself; the step-caller in the actions-bar runs the step.
 */
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult, type PropertyValues } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { disclosure, listWith, SHU_ACCENT_CONTROL_CSS, SHU_CARD_CSS, SHU_METADATA_CSS, SHU_PANEL_HEADING_CSS, SHU_SLOTTED_VIEW_CSS, shuBaseStyles } from "./styles.js";
import "./shu-step-caller.js";
import "./shu-refusal.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { hasConduit } from "../controllers/conduit-controller.js";
import { unificationRead } from "../controllers/read-controller.js";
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
} from "@haibun/core/lib/domains/goal-resolution.js";
import { watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { statedCount } from "../derivations/card-model.js";
import { VERDICT, isStepEnd } from "@haibun/core/lib/domains/protocol.js";
import type { TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHU_EVENT, UNIFICATION_PARAM, SHU_TAG, VIEW_READING_LABEL } from "../../domains/elements.js";
import { UnificationViewSchema } from "../../domains/schemas.js";
import { defineElement } from "../controllers/element-controller.js";
import { subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import * as PageHash from "../controllers/hash-controller.js";
import { pathNodeIds, projectGoalPaths } from "../derivations/project-goal-paths.js";
import { producingStepOf } from "../derivations/project-domain-chain.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import { domainRef, factIdRef, recordRef, stepRef } from "./shu-ref.js";
import { findDomain, findStep } from "../controllers/registry-controller.js";
import { pageLacksFor } from "../controllers/authority-controller.js";
import { describedTpl } from "./shu-markdown.js";
import { whyTpl } from "./why.js";
import { stateBadgeTpl } from "./state-badge.js";
import { stepDerivation, type TBadgeDerivation } from "@haibun/core/lib/domains/state-badge.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { eventsAffectLabel } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { openRef } from "./ref-navigation.js";
import { nodeIn, type TGraph } from "../domains/graph.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { revealInDocument } from "./reveal.js";
import { ClockController } from "../controllers/clock-controller.js";
import { individualRemedy, REF_DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { lacksActionCallRefused, REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { typeShownIn } from "../controllers/catalog-controller.js";
import "./shu-spinner.js";
import { ShuDomainChainView } from "./shu-domain-chain-view.js";
import { SHOW_UNIFICATION_METHOD } from "../domains/leads-on.js";
import { emptyState } from "./empty-state.js";
import { SHOW_STEPS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { safeHTML } from "../derivations/safe-html.js";
import { controlState, labelledAs } from "./accessible-attributes.js";
import { conformedByTpl, taskRecordTpl } from "./task-states-mark.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { TASK_STATE, type TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";

/** The name of the delay before the panel reads the unification again. */
const REFRESH = "refresh";

type TGoalAffordance = TUnification["goals"][number];

/** The words before the links to the facts that satisfy a goal. */
export const ALREADY_ASSERTED = "already asserted: ";
const GOAL_PARAM = UNIFICATION_PARAM.GOAL;
const WAYPOINT_PARAM = UNIFICATION_PARAM.WAYPOINT;
/** Coalesce the step ends into at most one snapshot refetch per window: refetching per step end is an RPC flood of
 * hundreds of reads. */
const REFRESH_COALESCE_MS = 400;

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

/** The slot that shows the domain chain, which the panel holds while its section is open. */
const CHAIN_SLOT = "domain-chain";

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

/** The typed CURIE of a record, by which a term names a record that conforms to its test. */
const recordKey = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });

/** Returns the unification `next` with the goals, waypoints, watched statements and tasks `held` states the same kept as `held` holds
 *  them, and `held` itself where the read changed nothing. */
function unificationKeeping(held: TUnification | null, next: TUnification): TUnification {
	if (held === null) return next;
	const goals = keepingHeld(held.goals, next.goals, (goal) => goal.domain) as TUnification["goals"];
	const waypoints = keepingHeld(held.waypoints, next.waypoints, (waypoint) => waypoint.outcome) as TUnification["waypoints"];
	const watched = keepingHeld(held.watched, next.watched, ({ standingQuery }) => standingQuery.id) as TUnification["watched"];
	const tasks = keepingHeld(held.tasks, next.tasks, recordKey) as TUnification["tasks"];
	const kept = { goals, waypoints, watched, tasks };
	const beside = (a: TUnification): string => stated({ ...a, goals: undefined, waypoints: undefined, watched: undefined, tasks: undefined });
	const unchanged = goals === held.goals && waypoints === held.waypoints && watched === held.watched && tasks === held.tasks && beside(held) === beside(next);
	return unchanged ? held : { ...next, ...kept };
}

/** An open goal's resolution as its graph draws it, and the paths projected from it. */
type TDrawnGoal = { readonly resolution: TGoalAffordance["resolution"]; readonly graph: TGraph };

/** Draw a goal's projected paths in its presenter. */
const feedGoalGraph = (presenter: TGraphPresenter, graph: TGraph): void => {
	const { quads, clusters } = graphToQuads(graph);
	presenter.setQuads(quads, clusters);
};

/** The names of the panel's sections, which its summary counts. */
const SECTION = { tasks: "Tasks", waypoints: "Waypoints", watched: "Watched statements", goals: "Goals" } as const;

/** The count of the plans that reach a goal, in words. */
export const waysToReach = (count: number): string => (count === 1 ? "1 way to reach this" : `${count} ways to reach this`);

/** The line that opens a proved goal's plans: the plans' count, then what the reader does to produce the goal again. */
export const RUN_AGAIN_SAID = "Run again to produce another.";

/** The state a watched statement shows before its first evaluation. */
export const NOT_EVALUATED_YET = "not evaluated yet";

/** The summary of the tasks at the current context: how many there are and how many verified. */
export const tasksSummaryOf = (total: number, verified: number): string => `${statedCount(SECTION.tasks, total)}: ${verified} ${TASK_STATE.verified}.`;

/** The summary of the waypoints at the current context: how many there are and how many of them hold and need proof. */
export const waypointsSummaryOf = (total: number, ensured: number): string => `${statedCount(SECTION.waypoints, total)}: ${ensured} ensured, ${total - ensured} need proof.`;

/** The label of the control that ensures a waypoint's outcome. */
export const ensureRunLabel = (outcome: string): string => `Ensure ${outcome}`;

/** The line that names the features a waypoint's facts are established by. */
export const establishedByLine = (features: string): string => `established by ${features}`;

/** The line that names the tests a task conforms to. */
export const conformsToTests = (tests: string): string => `conforms to ${tests}`;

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
	static override persistFields = ["explanationOpen", "chainOpen", "closedBindings", "waypointsOpen", "openProofs"];

	/** The unification the panel shows: read from actuality, or given as a step's products. */
	readonly #unification = new LoadController<TUnification>(this, async (signal) => {
		const asOf = this.getAttribute("as-of");
		const read = await unificationRead(asOf === null ? undefined : asOf, signal);
		return read.ok ? { ok: true, value: this.noted(read.value) } : read;
	});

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
	constructor() {
		const { goal, waypoint } = normalizeSelection(PageHash.hashParam(GOAL_PARAM), PageHash.hashParam(WAYPOINT_PARAM), undefined, undefined);
		super(UnificationViewSchema, { openGoal: goal, openWaypoint: waypoint, explanationOpen: false, chainOpen: false, closedBindings: [], waypointsOpen: false, openProofs: [] });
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
			if (goal !== this.state.openGoal || waypoint !== this.state.openWaypoint) this.setState({ openGoal: goal, openWaypoint: waypoint });
		};
		this.autoTeardown(PageHash.onHashChanged(fromHash));
	}

	readonly #clock = new ClockController(this);
	/** The types of the standing queries the waypoint entries link. */
	private standingQueryTypes(): string[] {
		return [...new Set((this.unification?.waypoints ?? []).flatMap(({ standingQuery }) => (standingQuery === null ? [] : [standingQuery.persistedAs])))];
	}

	/** Reads the unification again once per `REFRESH_COALESCE_MS`, however many steps end: the first step end starts the
	 *  delay, and the rest arrive within it. */
	private scheduleRefresh(): void {
		this.#clock.coalesce(REFRESH, REFRESH_COALESCE_MS, () => this.fetchInitial(true));
	}

	/** Selects the waypoint `outcome`, or ends its selection where it is selected: the address names it, and the domain chain lights it
	 *  with the features that establish it and use it. */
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
		if (r.unmet !== undefined) return html`<span class="resolution-detail">${r.unmetChain?.map((d, i) => html`${i > 0 ? " ← " : ""}${domainRef(d)}`)}: ${r.unmet}</span>`;
		const plansTpl = r.plans.length > 0 ? this.renderPlansSectionTpl(r.plans, goalIdx, r.verdict === VERDICT.proved) : "";
		// A proved goal can be produced again, so its plans render after the facts that prove it.
		if (r.verdict === VERDICT.proved)
			return html`<div class="resolution-detail">${ALREADY_ASSERTED}${r.factIds.map((id, i) => html`${i > 0 ? ", " : ""}${safeHTML(factIdRef(id))}`)}</div>${plansTpl}`;
		return html`${plansTpl}`;
	}

	/** Render the run-again / run-for-the-first-time section: heading, embedded goal-graph, path cards. */
	private renderPlansSectionTpl(plans: TPlan[], goalIdx: number, proved: boolean): TemplateResult {
		const action = proved ? RUN_AGAIN_SAID : "Pick one to start; the first step opens in the actions bar so you can supply any inputs.";
		return html`<div class="resolution-detail">
			<div class="path-heading">${waysToReach(plans.length)}. ${action}</div>
			<div class="goal-graph" data-concern=${SHU_CONCERNS["goal-graph"]} data-concern-key=${this.goalDomainAt(goalIdx)}><slot name=${goalGraphSlot(this.goalDomainAt(goalIdx))}></slot></div>
			<div class="path-list">${plans.map((m, i) => this.renderPathCardTpl(m, goalIdx, i))}</div>
		</div>`;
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
		return html`<div class="path-card" data-concern=${SHU_CONCERNS["path-card"]} data-concern-key=${`${goalIdx}-${pathIdx}`} @mouseenter=${(): void => this.previewPath(goalIdx, pathIdx)} @mouseleave=${(): void => this.previewPath(goalIdx, undefined)}>
			<div class="path-card-header">
				<span class="path-label">Path ${pathIdx + 1}</span>
				<button class="start-path" data-concern=${SHU_CONCERNS["start-path"]} data-concern-key=${`${this.goalDomainAt(goalIdx)}-${pathIdx}`} data-goal-idx=${goalIdx} data-path-idx=${pathIdx} title=${`Open the first step (${firstStepLabel}) in the actions bar`} @click=${(): void => this.startPath(path)}>Start this path</button>
			</div>
			<ol class="plan-steps">${path.steps.map((s) => html`<li>${stepRef(stepMethodName(s.stepperName, s.stepName))}${s.gwta ? html`, ${s.gwta}` : ""}</li>`)}</ol>
			${path.bindings.length > 0 ? this.renderBindingsTpl(path.bindings, [this.goalDomainAt(goalIdx), JSON.stringify(path.steps.map((step) => stepMethodName(step.stepperName, step.stepName)))]) : ""}
		</div>`;
	}

	private renderBindingsTpl(bindings: TBinding[], path: readonly string[]): TemplateResult {
		return html`<div class="bindings">inputs: ${bindings.map((b, i) => {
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
		return html`<div class="as-of-banner">replay as of <code>${asOf}</code>, facts asserted after this seqPath are hidden. <button class="as-of-clear" @click=${(): void => this.removeAttribute("as-of")}>back to live</button></div>`;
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

	/** The unification at the current context in one line: how many waypoints hold and how many need proof, and the goals by
	 *  their verdicts, each count in words. */
	private renderSummaryTpl(goals: readonly TGoalAffordance[], waypoints: readonly TWaypointEntry[], tasks: readonly TTaskStates[]): TemplateResult {
		const ensured = waypoints.filter((w) => w.verdict === VERDICT.proved).length;
		const verdicts = [...new Set(goals.map((g) => g.resolution.verdict))].map((verdict) => `${goals.filter((g) => g.resolution.verdict === verdict).length} ${verdict}`);
		const ofGoals = goals.length === 0 ? "" : ` ${statedCount(SECTION.goals, goals.length)}: ${verdicts.join(", ")}.`;
		const ofTasks = tasks.length === 0 ? "" : `${tasksSummaryOf(tasks.length, tasks.filter(({ states }) => states.includes(TASK_STATE.verified)).length)} `;
		return html`<p class="unification-summary">${ofTasks}${waypointsSummaryOf(waypoints.length, ensured)}${ofGoals}</p>`;
	}

	/** The name of each test the unification states, by its test case's id: a waypoint by its outcome, a watched statement by the name it
	 *  is watched as, and a feature of a suite's config by its path. */
	private testNames({ waypoints, watched, suite }: TUnification): Map<string, string> {
		return new Map([
			...waypoints.map(({ outcome }) => [waypointTestCase(outcome).id, outcome] as const),
			...watched.map(({ standingQuery, name }) => [watchedTestCase(standingQuery.id).id, name] as const),
			...suite.features.map(({ config, path }) => [featureTestId(config, path), path] as const),
		]);
	}

	// U-DECISION: the tasks lead the view, before the waypoints and the goals, since a reader of a plan reads each row with the tests
	// that verify it first, and a test's own entry lists the same rows beneath it.
	/** The records that conform to the unification's tests: each once as a link to its view with its task states, then the tests it
	 *  conforms to by their names, or nothing where no record conforms to one. */
	private renderTasksTpl(unification: TUnification): TemplateResult | typeof nothing {
		const { tasks, conformedBy } = unification;
		if (tasks.length === 0) return nothing;
		const names = this.testNames(unification);
		const testsOf = (task: TTaskStates): string[] =>
			Object.entries(conformedBy).flatMap(([test, records]) =>
				records.some((record) => recordKey(record) === recordKey(task)) ? [valueAt(names, test, "a test the unification states")] : [],
			);
		return html`<div class="section-header"><h3>${SECTION.tasks} (${tasks.length})</h3></div>
			<ul class="tasks" data-concern=${SHU_CONCERNS["unification-tasks"]}>
				${repeat(
					tasks,
					recordKey,
					(task) =>
						html`<li data-concern=${SHU_CONCERNS["unification-task"]} data-concern-key=${recordKey(task)}>${taskRecordTpl(task)} <span class="task-tests">${conformsToTests(testsOf(task).join(", "))}</span></li>`,
				)}
			</ul>`;
	}

	/** The standing query a waypoint is registered as, linked to its record, which the page's graph marks as its current subject, with the
	 *  control that opens the derivation of its last evaluation; or the cause the read rule states of a proof that isn't a read. */
	private renderStandingQueryTpl(w: TWaypointEntry): TemplateResult | string {
		if (w.readRefusal !== null)
			return html`<div class="wp-unwatched" data-concern=${SHU_CONCERNS["waypoint-unwatched"]} data-concern-key=${w.outcome}>not watched: ${causeSaid(w.readRefusal)}</div>`;
		if (w.standingQuery === null) return "";
		return html`<div class="wp-watched">watched as ${recordRef(w.standingQuery, w.standingQuery.id, pageConcern("waypoint-standing-query", w.outcome))} ${w.evaluatedBy === null ? "" : whyTpl(w.evaluatedBy)}</div>`;
	}

	// X-DECISION: a waypoint whose standing query hasn't been evaluated, or that isn't watched, has no step record of its verdict, so its
	// badge opens its standing query's record, or the step that ensures it in the step caller.
	/** The badge of a waypoint's verdict, described by its cause where it isn't proved: it opens the derivation of the standing query's
	 *  last evaluation, the standing query, or the step that ensures the waypoint, the first that applies. */
	private waypointBadgeTpl(w: TWaypointEntry): TemplateResult {
		const derivation = waypointDerivation(w);
		const sentence = w.verdict === VERDICT.proved ? `${w.outcome} is ensured` : `${w.outcome} needs proof: ${w.cause}`;
		return stateBadgeTpl({ badge: { state: w.verdict, derivation }, concern: pageConcern("waypoint-state", w.outcome), sentence, about: w.standingQuery });
	}

	/** A statement a subscriber watches: the name it is watched as, its line, the badge of its last evaluation's verdict, which opens that
	 *  evaluation's derivation, its standing query, and the records that conform to its test. */
	private renderWatchedTpl(w: TWatchedStatement): TemplateResult {
		const { id } = w.standingQuery;
		const derivation = w.evaluatedBy === null ? individualRemedy(w.standingQuery) : stepDerivation(w.evaluatedBy);
		const sentence = w.cause === null ? `${w.name} is ${w.verdict}` : `${w.name} is ${w.verdict}: ${w.cause}`;
		return html`<div class="watched" data-concern=${SHU_CONCERNS.watched} data-concern-key=${id}>
			<div class="wp-header">
				<span class="watched-name">${w.name}</span>
				${w.verdict === null ? html`<span class="watched-pending">${NOT_EVALUATED_YET}</span>` : html`<span class="wp-state">${stateBadgeTpl({ badge: { state: w.verdict, derivation }, concern: pageConcern("watched-state", id), sentence, about: w.standingQuery })}</span>`}
			</div>
			<div class="wp-proof"><code>${w.statement}</code></div>
			<div class="wp-watched">watched as ${recordRef(w.standingQuery, id)}</div>
			${w.cause === null ? nothing : html`<div class="wp-error watched-cause">${w.cause}</div>`}
			${conformedByTpl(this.unification, watchedTestCase(id).id, w.name)}
		</div>`;
	}

	/** A waypoint that takes arguments is a rule: its slots are the inputs of the step caller that ensures the line they fill, and a verdict
	 *  or a standing query is stated of a line, not of the rule. */
	private renderWaypointEntryTpl(w: TWaypointEntry): TemplateResult {
		const rule = w.paramSlots.length > 0;
		const stateClass = rule ? "wp-rule" : w.verdict === VERDICT.proved ? "wp-ensured" : "wp-pending";
		const selected = this.state.openWaypoint === w.outcome;
		return html`<div class=${`waypoint ${stateClass}${selected ? " wp-open" : ""}`} data-concern=${SHU_CONCERNS.waypoint} data-concern-key=${w.outcome}>
			<div class="wp-header">
				<button class="wp-outcome" type="button" ${controlState("pressed", selected)} data-concern=${SHU_CONCERNS["waypoint-select"]} data-concern-key=${w.outcome} @click=${(): void => this.toggleWaypoint(w.outcome)}>${w.outcome}</button>
				${rule ? nothing : html`<span class="wp-state">${this.waypointBadgeTpl(w)}</span>`}
			</div>
			<div class="wp-description">${w.description}</div>
			${
				w.proofStatements.length > 0
					? disclosure(
							"Proof",
							html`<div class="wp-proof">${w.proofStatements.map((p, i) => html`${i > 0 ? " · " : ""}<code>${p}</code>`)}</div>`,
							this.state.openProofs.includes(w.outcome),
							{
								count: w.proofStatements.length,
								concern: pageConcern("waypoint-proof", w.outcome),
								onToggle: (open) => this.setState({ openProofs: listWith(this.state.openProofs, w.outcome, open) }),
							},
						)
					: ""
			}
			${w.establishedBy.length > 0 ? html`<div class="wp-established">${establishedByLine(w.establishedBy.join(", "))}</div>` : ""}
			${w.usedBy.length > 0 ? html`<div class="wp-used">used by ${w.usedBy.join(", ")}</div>` : ""}
			${rule ? nothing : this.renderStandingQueryTpl(w)}
			${conformedByTpl(this.unification, waypointTestCase(w.outcome).id, w.outcome)}
			${
				rule && lockedStep(w.method) !== undefined
					? nothing
					: rule
						? html`<shu-step-caller class="wp-rule-form" step=${w.method} params=${JSON.stringify(w.args)} call-index=${String(this.unification?.waypoints.indexOf(w))}></shu-step-caller>`
						: html`${w.verdict === VERDICT.proved ? "" : html`<div class="wp-error">${w.cause}</div>`}
						<button class="wp-run" type="button" data-concern=${SHU_CONCERNS["waypoint-run"]} data-concern-key=${w.outcome} ${labelledAs(ensureRunLabel(w.outcome))} @click=${(): void => this.chooseStep(w.method, w.args)}>Ensure</button>`
			}
		</div>`;
	}

	/** Layout-only: colours, badges, state borders all come from SHU_BASE token primitives. */
	static styles = [
		shuBaseStyles,
		css`
		:host { display: block; padding: var(--shu-space-5); }
		h3 { ${unsafeCSS(SHU_PANEL_HEADING_CSS)} }
		.section-header { display: flex; justify-content: space-between; align-items: baseline; margin: var(--shu-space-5) 0 var(--shu-space-3); }
		::slotted([slot="domain-chain"]) { display: block; height: 60vh; }
		.explanation-body { padding: var(--shu-space-3) 0; }
		.explanation-body p { margin: var(--shu-space-2) 0; }
		.explanation-body ul { margin: var(--shu-space-2) 0; padding-left: var(--shu-space-6); }
		.goal, .waypoint, .watched { ${unsafeCSS(SHU_CARD_CSS)} }
		.goal-proved { border-left: calc(var(--shu-border-w) * 4) solid var(--shu-success); }
		.goal-unknown { border-left: calc(var(--shu-border-w) * 4) solid var(--shu-info); }
		.goal-unplanned { border-left: calc(var(--shu-border-w) * 4) solid var(--shu-error); }
		.goal-header { display: flex; justify-content: space-between; align-items: center; gap: var(--shu-space-4); width: 100%; padding: var(--shu-space-3) var(--shu-space-4); margin: calc(var(--shu-space-4) * -1) calc(var(--shu-space-5) * -1) 0; background: transparent; border: 0; cursor: pointer; font: inherit; color: inherit; text-align: left; -webkit-user-select: text; user-select: text; }
		.goal-header * { -webkit-user-select: text; user-select: text; }
		.goal-header:hover { background: var(--shu-bg-hover); }
		.goal-open .goal-header { background: var(--shu-bg-info-soft); }
		.goal-heading { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
		.goal-description { line-height: 1.3; }
		.goal-name { font-size: var(--shu-font-xs); color: var(--shu-fg-faded); }
		.goal-proved .finding, .wp-ensured .wp-state { background: var(--shu-bg-success-soft); color: var(--shu-success); }
		.goal-unknown .finding { background: var(--shu-bg-info-soft); color: var(--shu-info); }
		.goal-unplanned .finding { background: var(--shu-bg-error-soft); color: var(--shu-error); }
		.finding { display: inline-block; padding: 0 var(--shu-space-3); border-radius: var(--shu-radius); ${unsafeCSS(SHU_METADATA_CSS)} background: var(--shu-bg-elevated); }
		.resolution-detail { display: block; margin-top: var(--shu-space-3); color: var(--shu-fg); }
		.plan-steps, .composite-fields { margin: var(--shu-space-2) 0 var(--shu-space-2) var(--shu-space-6); padding: 0; }
		.plan-steps { font-size: var(--shu-font-sm); }
		.plan-steps li, .composite-fields li { margin: var(--shu-space-1) 0; }
		.path-heading { color: var(--shu-fg-muted); margin-bottom: var(--shu-space-3); }
		.goal-graph { display: block; height: 320px; margin: var(--shu-space-3) 0; }
		${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
		.path-list { display: flex; flex-direction: column; gap: var(--shu-space-3); }
		.path-card { padding: var(--shu-space-3) var(--shu-space-4); border: var(--shu-border-w) solid var(--shu-border-info); border-radius: var(--shu-radius); background: var(--shu-bg-info-card); }
		.path-card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--shu-space-2); }
		.path-label { font-weight: 600; color: var(--shu-info); }
		.start-path { background: var(--shu-info); color: var(--shu-info-fg); border: 0; }
		.wp-run { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
		.start-path:hover, .wp-run:hover { filter: brightness(1.1); }
		.bindings, .wp-description, .wp-slots, .wp-proof, .wp-used, .wp-established, .wp-watched, .wp-unwatched, .conformed, .watched-pending, .task-tests { margin-top: var(--shu-space-2); color: var(--shu-fg-muted); }
		.binding-fact { background: var(--shu-bg-success-soft); color: var(--shu-success); padding: 0 var(--shu-space-2); border-radius: var(--shu-radius); }
		.binding-arg, .wp-pending .wp-state { background: var(--shu-bg-warn-soft); color: var(--shu-warn); }
		.binding-composite { background: var(--shu-pred-soft); color: var(--shu-pred); }
		.composite-binding { display: inline-block; margin: 0 var(--shu-space-2); }
		.composite-binding > .shu-disclosure { margin: 0; }
		.composite-fields { list-style: disc; color: var(--shu-fg-muted); }
		.field-name { font-weight: 500; }
		.field-domain { color: var(--shu-pred); font-size: var(--shu-font-xs); }
		.as-of-banner { padding: var(--shu-space-3) var(--shu-space-4); background: var(--shu-bg-warn-soft); border: var(--shu-border-w) solid var(--shu-border-warn); border-radius: var(--shu-radius); margin: var(--shu-space-2) 0; display: flex; align-items: center; gap: var(--shu-space-4); }
		.as-of-banner code { background: var(--shu-bg); }
		.as-of-clear { background: var(--shu-bg); border: var(--shu-border-w) solid var(--shu-border-warn); }
		.waypoint { border-left-width: calc(var(--shu-border-w) * 4); }
		.wp-ensured { border-left-color: var(--shu-success); }
		.wp-pending { border-left-color: var(--shu-warn); }
		.wp-header { display: flex; gap: var(--shu-space-4); align-items: baseline; }
		.wp-outcome { flex: 1; background: transparent; border: 0; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
		.wp-open { background: var(--shu-bg-info-soft); }
		.wp-state { ${unsafeCSS(SHU_METADATA_CSS)} padding: 0 var(--shu-space-3); border-radius: var(--shu-radius); background: var(--shu-bg-elevated); }
		.wp-error { color: var(--shu-fg-muted); margin-top: var(--shu-space-2); }
		.wp-run { margin-top: var(--shu-space-3); }
	`,
	];

	render(): TemplateResult {
		const empty = this.#unification.pending;
		const shown = this.#unification.completed;
		const goals = this.unification?.goals ?? [];
		const waypoints = this.unification?.waypoints ?? [];
		const watched = this.unification?.watched ?? [];
		const openGoal = this.state.openGoal;
		const goalsCopySource = JSON.stringify(goals, null, 2);
		const waypointsCopySource = JSON.stringify(waypoints, null, 2);
		return html`
			${this.unification ? safeHTML(this.emitHypermediaScript({ "@type": "goal-unification", ...this.unification })) : ""}
			${disclosure(
				VIEW_READING_LABEL,
				html`<div class="explanation-body">
					<p>This view is a projection over the loaded steppers, registered domains, and the facts actuality holds.</p>
					<ul>
						<li><strong>Goals</strong> are the domains some step can produce. For each, the resolver reports one of: <em>satisfied</em> (a fact already exists), <em>reachable</em> (one or more paths exist from the current state, pick one to start), <em>unreachable</em> (a producer chain doesn't reach it), or <em>refused</em> (the resolver can't determine one without more information).</li>
						<li>Clicking a step or <em>Start this path</em> opens the first step in the actions bar so you can supply any inputs and run it. Subsequent steps in a path become reachable through normal affordances after each step asserts its fact.</li>
					</ul>
				</div>`,
				this.state.explanationOpen,
				{ onToggle: (explanationOpen) => this.setState({ explanationOpen }), concern: pageConcern("unification-reading") },
			)}
			${this.renderAsOfBannerTpl()}
			${
				shown
					? disclosure("Domain chain", html`<slot name=${CHAIN_SLOT}></slot>`, this.state.chainOpen, {
							count: this.unification?.findings.length,
							onToggle: (chainOpen) => this.setState({ chainOpen }),
							concern: pageConcern("unification-chain"),
						})
					: ""
			}
			${this.#unification.render<TemplateResult | typeof nothing>({ ...loadRenders(html`Loading unification`), pending: () => nothing, completed: () => nothing })}
			${
				empty
					? emptyState({
							message: "The Unification view has nothing to show yet.",
							next: html`Read it with ${stepRef(SHOW_UNIFICATION_METHOD)}, or run any step: this panel updates each time a step ends.`,
							concern: pageConcern("unification-empty"),
						})
					: ""
			}
			${shown ? this.renderSummaryTpl(goals, waypoints, this.unification?.tasks ?? []) : ""}
			${shown && this.unification ? this.renderTasksTpl(this.unification) : ""}
			${
				// U-DECISION: the panel leads with a summary of the waypoints and goals at the current context, and the full list of waypoints,
				// each with its proof behind a disclosure of its own and its Ensure named by its waypoint, is one activation away.
				shown && waypoints.length > 0
					? html`<div data-copy=${waypointsCopySource}>${disclosure(
							SECTION.waypoints,
							html`${lockedRuleSteps(waypoints).map((step) => html`<shu-refusal .refusal=${lacksActionCallRefused(step.method, pageLacksFor(step))}></shu-refusal>`)}${repeat(
								waypoints,
								(w) => w.outcome,
								(w) => this.renderWaypointEntryTpl(w),
							)}`,
							this.state.waypointsOpen,
							{ count: waypoints.length, onToggle: (waypointsOpen) => this.setState({ waypointsOpen }), concern: pageConcern("unification-waypoints") },
						)}</div>`
					: ""
			}
			${
				shown && watched.length > 0
					? html`<div class="section-header"><h3>${SECTION.watched} (${watched.length})</h3></div>
							${repeat(
								watched,
								(w) => w.standingQuery.id,
								(w) => this.renderWatchedTpl(w),
							)}`
					: ""
			}
			${
				shown
					? html`
				<div class="section-header" data-copy=${goalsCopySource}><h3>${SECTION.goals} (${goals.length})</h3></div>
				<div data-concern=${SHU_CONCERNS["unification-goals"]}>${
					goals.length === 0
						? emptyState({ message: "None of the loaded steps produces a goal.", next: html`The steps actuality declares: ${stepRef(SHOW_STEPS_METHOD)}.` })
						: repeat(
								goals,
								(g) => g.domain,
								(g, idx) => this.renderGoalTpl(g, idx, openGoal),
							)
				}</div>
			`
					: ""
			}
		`;
	}

	/** The domain chain shows while its section is open: the panel holds the chain's view in its light DOM, where the chain's
	 *  graph presenter reaches the page's camera, gives it the unification the panel reads, and removes it as the section closes. */
	private syncChain(): void {
		const held = this.chainView();
		if (!this.state.chainOpen || !this.#unification.completed) return held?.remove();
		if (held !== null) return;
		const chain = new ShuDomainChainView();
		chain.slot = CHAIN_SLOT;
		this.append(chain);
		this.feedChain();
	}

	/** The domain chain's view, while its section is open. */
	private chainView(): ShuDomainChainView | null {
		return this.querySelector<ShuDomainChainView>(`:scope > ${SHU_TAG.DOMAIN_CHAIN_VIEW}[slot="${CHAIN_SLOT}"]`);
	}

	/** Gives the domain chain the unification the panel holds, once for each read of it. */
	private feedChain(): void {
		const [chain, offered] = [this.chainView(), this.unification];
		if (chain !== null && offered !== null && chain.products !== offered) chain.products = offered;
	}

	private renderGoalTpl(g: TGoalAffordance, idx: number, openGoal: string | undefined): TemplateResult {
		if (typeof g.description !== "string")
			throw new Error(
				`shu-unification: goal "${g.domain}" is missing a description. The goal-domain registry must declare one, see TRegisteredDomain.description. Got: ${JSON.stringify(g).slice(0, 200)}.`,
			);
		const isOpen = openGoal === g.domain;
		const { verdict, factIds } = g.resolution;
		const cls = `goal goal-${verdict}${g.resolution.unmet === undefined ? "" : " goal-unplanned"}${isOpen ? " goal-open" : ""}`;
		// A goal's description is its domain's declaration, not a record field, in the media the domain registry declares for it. The
		// registry reads hold no catalog, so the view renders before the page reads actuality's steps.
		const description = describedTpl({ description: g.description, descriptionMedia: findDomain(g.domain)?.descriptionMedia });
		return html`<div class=${cls} data-concern=${SHU_CONCERNS.goal} data-concern-key=${g.domain} data-goal-domain=${g.domain}>
			<button class="goal-header" type="button" data-goal-domain=${g.domain} ${this.controlOf("openGoal", g.domain)} data-concern=${SHU_CONCERNS["goal-toggle"]} data-concern-key=${g.domain} @click=${(e: Event): void => this.onGoalHeaderClick(e, g.domain)}>
				<div class="goal-heading">
					<span class="goal-description" data-concern=${SHU_CONCERNS["goal-description"]} data-concern-key=${g.domain}>${description}</span>
					<code class="goal-name" data-concern=${SHU_CONCERNS["goal-name"]} data-concern-key=${g.domain}>${g.domain}</code>
				</div>
				<span class="finding" data-concern=${SHU_CONCERNS["goal-finding"]} data-concern-key=${g.domain}>${verdict}</span>
			</button>
			${factIds.length > 0 ? html`<div class="goal-fact-summary" data-concern=${SHU_CONCERNS["goal-facts"]} data-concern-key=${g.domain}>${factIds.map((id, i) => html`${i > 0 ? ", " : ""}${safeHTML(factIdRef(id))}`)}</div>` : ""}
			${isOpen ? this.renderResolutionTpl(g, idx) : ""}
		</div>`;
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
		this.syncChain();
		this.feedChain();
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
