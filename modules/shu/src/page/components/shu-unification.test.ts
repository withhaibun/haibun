// @vitest-environment jsdom
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
	ShuUnification,
	NOT_EVALUATED_YET,
	RUN_AGAIN_SAID,
	FACET_OPEN_AT,
	TESTED_BY_SAID,
	ensureRunLabel,
	ENSURE_SAID,
	FEATURES_SAID,
	runTestsLabel,
	waysToReach,
} from "./shu-unification.js";
import { PLAN_A_PATH_SAID } from "./plan-link.js";
import { noPathSaid, producedDirectlySaid } from "../derivations/unification-plan.js";
import { DOMAIN_FILE_PATH } from "@haibun/core/lib/domains/domains.js";
import { RUN_DOMAIN, featureTestId, runOfFeatures } from "@haibun/core/lib/records/domains/suite.js";
import { productsMismatchPrefix } from "./shu-element.js";
import { pagePreferences } from "../root.js";
import { clearStoredFields, stepsShown, setupShuTest, type TShuTestHandle, refusalsIn, stepNames, movedPageClock, nextTask } from "../../test/setup.js";
import { declareRegistry, declareSpec } from "../../test/catalog-fixture.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { VIEW } from "../graph/domains/views.js";
import { layoutLinkSaid } from "./layout-links.js";
import { graphRoute } from "../derivations/graph-shown.js";
import { type TEvent } from "../ports.js";
import { UNIFICATION_PARAM, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { DOMAIN_UNIFICATION, FACET_HOLDS, GOAL_HOLDS, recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { dispatchMarkers, offeredStep, offeredSteps, unknownGoal, type TOffered, type TOfferedPlan } from "../../test/unification-fixture.js";
import { TASK_STATE, type TCriteriaVerdicts } from "@haibun/core/lib/records/domains/task-state.js";
import type { TCriteriaLinks } from "@haibun/core/lib/records/derivations/criteria.js";
import type { TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { RPC_METHOD } from "../../domains/elements.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { declareFakeGraphPresenter, mountedPresenter } from "../../graph-presenter.test-fake.js";
import { presenterIn } from "../controllers/presenter-controller.js";
import { Access, LinkRelations, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { desiredPaneFor } from "./ref-navigation.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { PANE_ATTACH } from "../controllers/pane-controller.js";
import { ShuStepDefinition } from "./shu-step-definition.js";
import { refOf } from "../derivations/markdown.js";
import { providedGraphScope } from "../../test/setup.js";
import { SHU_TARGETS, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { targetSelector, concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { REFUSAL_CAUSE, causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import { requiredActionOf } from "../controllers/registry-controller.js";
import { UNREAD_ISSUE } from "@haibun/core/lib/steps/derivations/read-statement.js";
import { INVALIDATION_LABEL, InvalidationSchema, STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { rootInvalidation } from "@haibun/core/lib/records/derivations/dependencies.js";
import { FEATURE_WAYPOINTS_LABEL } from "@haibun/core/lib/actuality/domains/feature-waypoints.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, type TEarlOutcome, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { CAUSE, causeSaid as featureCauseSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import type { TSuiteFeature } from "@haibun/core/lib/records/domains/suite.js";
import { badgeSaid } from "./state-badge.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { EARL, EARL_TEST_CASE, EARL_TEST_REQUIREMENT, SCHEMA_HAS_PART, expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { WAYPOINT_ENSURE_METHOD } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import { HISTORY, navigate, route } from "../controllers/route-controller.js";

const ENSURE_METHOD = stepMethodName("Acts", "ensure");
const ISSUE_REPORT = stepMethodName("Issue", "issueReport");

/** The panes a view requests through a reference, in order. */
const requested: unknown[] = [];
/** The ids of two facts, each the record of the step that asserted it. */
const [FACT_ID, OTHER_FACT_ID] = ["1790000000000-1.0.1.1", "1790000000000-1.0.1.2"] as const;
vi.mock("../controllers/pane-controller.js", async (actual) => ({
	...(await actual<typeof import("../controllers/pane-controller.js")>()),
	requestPaneFrom: (_from: unknown, pane: unknown) => requested.push(pane),
}));

/** A requirement's relations where it relates nothing. */
const NO_RELATIONS = { tests: [], targets: [], parts: [], wholes: [] };

/** The step that reads the unification, as the show steps step describes it. */
const UNIFICATION_STEP = {
	method: RPC_METHOD.SHOW_UNIFICATION,
	stepperName: "LogicStepper",
	stepName: "showUnification",
	pattern: "show unification",
	contract: { read: true as const },
	readsAt: Access.public,
};

/** The actuality from which a snapshot records its facts. */
const ACTUALITY_FEATURE = "1790000000000-1";

/** `products` applies synchronously (app.ts coalesces the replay upstream), so just await the lit render. */
const applied = async (panel: { updateComplete: Promise<unknown> }): Promise<void> => {
	await panel.updateComplete;
};

/** A unification snapshot of the actuality, empty except what `offered` states. */
const snapshot = (offered: Partial<TOffered>, read?: TCriteriaVerdicts, links?: TCriteriaLinks): TOffered => offeredSteps(ACTUALITY_FEATURE, offered, read, links);

/** A mounted panel once it applied the snapshot `offered` states. */
const offeredPanel = async (offered: Partial<TOffered>, read?: TCriteriaVerdicts, links?: TCriteriaLinks): Promise<ShuUnification> => {
	const panel = document.body.appendChild(new ShuUnification());
	panel.products = snapshot(offered, read, links);
	await applied(panel);
	return panel;
};

/** The cause a waypoint's entry states where its proof isn't a read. */
const UNREAD = { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNREAD_ISSUE.notRead } as const;
/** The type of the requirements a test's unification lists. */
const REQUIREMENT_TYPE = "Action";

/** A waypoint entry whose proof is `watched` as a standing query, or isn't a read. */
const wp = (outcome: string, watched: boolean) => ({
	outcome,
	description: `the ${outcome}`,
	verdict: VERDICT.proved,
	method: ENSURE_METHOD,
	args: {},
	paramSlots: [],
	proofStatements: [`${outcome} holds`],
	wayfareStatements: [],
	source: { path: "acts.feature.ts" },
	isBackground: false,
	usedBy: ["/features/uses.feature.ts"],
	establishedBy: ["/features/establishes.feature.ts"],
	standingQuery: watched ? { persistedAs: STANDING_QUERY_LABEL, id: `${outcome}-query` } : null,
	evaluatedBy: watched ? "1790000000000-1.1.2" : null,
	readRefusal: watched ? null : UNREAD,
});

/** The text of the part `part` of the entry under the page target `target`: its subject, its line or its detail. */
const entryPart = (root: ShadowRoot | null | undefined, target: string, part: "subject" | "said" | "detail"): string | undefined =>
	root?.querySelector(`${target} .stated-${part}`)?.textContent.replace(/\s+/g, " ").trim();

/** The section of the panel's goals. */
const goalsSection = (panel: ShuUnification) => panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-goals"])}`);

/** Opens the section of the panel's goals as a reader does, where it is closed. */
const openGoals = async (panel: ShuUnification): Promise<void> => {
	const section = goalsSection(panel);
	if (!section) throw new Error("the panel doesn't show the goals' section");
	if (section.open) return;
	section.open = true;
	section.dispatchEvent(new Event("toggle"));
	await applied(panel);
};

/** Opens the goal `domain`'s entry through its control, in the section of goals. */
const openGoal = async (panel: ShuUnification, domain: string): Promise<void> => {
	await openGoals(panel);
	panel.shadowRoot?.querySelector<HTMLButtonElement>(`button${targetSelector(SHU_TARGETS["goal-toggle"](domain))}`)?.click();
	await applied(panel);
};

/**
 * The panel always reaches a terminal display state, rendering the forward/goals lists when
 * products arrive, or showing a clear "no data yet, trigger X" message when products haven't
 * been supplied. A persistent spinner is a defect.
 *
 * Tests use `await el.updateComplete` after every mutation because the component is a
 * `LitElement` subclass, `setState` / `products` mutations schedule a microtask-bound
 * update, so synchronous shadowRoot reads would race the render.
 */
describe("shu-unification", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest();
		clearStoredFields(SHU_TAG.UNIFICATION);
		// The page's route states the selection, and outlasts a test, so each test clears it.
		navigate(
			{ [UNIFICATION_PARAM.GOAL]: null, [UNIFICATION_PARAM.WAYPOINT]: null, [UNIFICATION_PARAM.CRITERION]: null, [UNIFICATION_PARAM.PLAN]: null },
			{ history: HISTORY.replace },
		);
		if (!customElements.get(SHU_TAG.SPINNER)) {
			class FakeSpinner extends HTMLElement {}
			customElements.define(SHU_TAG.SPINNER, FakeSpinner);
		}
		// A fact in a goal's graph opens the step that produced it, whose type the site shows in the step's view.
		declareFakeGraphPresenter({ [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [SEQ_PATH_LABEL]);
	});

	afterEach(() => handle.teardown());

	it("renders the goals section when products are assigned", async () => {
		const panel = await offeredPanel({
			forward: [offeredStep("X", "y", ["g"])],
			goals: [{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: ["fact-1"], plans: [] } }],
		});
		const root = panel.shadowRoot;
		expect(goalsSection(panel)?.querySelector("summary")?.textContent).toBe(`Goals ?- domain, Body ⊢ Goal (1): 1 proved`);
		expect(goalsSection(panel)?.open, "the section of goals is closed until a reader opens it").toBe(false);
		await openGoal(panel, "g");
		expect(root?.querySelector(targetSelector(SHU_TARGETS["goal-facts"]("g")))?.textContent).toContain("fact-1");
		expect(root?.querySelector(SHU_TAG.SPINNER)).toBeNull();
	});

	it("renders a goal's description as its domain's declaration before the page reads actuality's steps", async () => {
		const panel = await offeredPanel({ goals: [{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: [], plans: [] } }] });
		await openGoals(panel);
		const root = panel.shadowRoot;
		expect(root?.querySelector(targetSelector(SHU_TARGETS["unification-goals-holds"]))?.textContent).toBe(GOAL_HOLDS);
		expect(entryPart(root, targetSelector(SHU_TARGETS.goal("g")), "subject")).toContain("?- g");
		expect(entryPart(root, targetSelector(SHU_TARGETS.goal("g")), "said")).toBe("Goal g");
		expect(root?.querySelector(SHU_TAG.MARKDOWN)).toBeNull();
	});

	it("renders a proved goal with every fact that proves it", async () => {
		const panel = await offeredPanel({
			goals: [{ domain: "session", description: "Session", resolution: { verdict: "proved", goal: "session", factIds: ["s-1", "s-2", "s-3"], plans: [] } }],
		});
		await openGoal(panel, "session");
		const facts = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["goal-facts"]("session")))?.textContent ?? "";
		expect(facts).toMatch(/s-1.*s-2.*s-3 ⊢ session/);
		expect(facts).toContain("s-2");
		expect(facts).toContain("s-3");
	});

	it("renders an unknown goal's plans as a picker with one card per plan", async () => {
		const panel = await offeredPanel({
			goals: [
				{
					domain: "report",
					description: "Audit report",
					resolution: {
						verdict: "unknown",
						goal: "report",
						factIds: [],
						plans: [
							{ steps: [{ stepperName: "Issue", stepName: "issueReport", gwta: "issue report", produces: "report" }], bindings: [{ kind: "argument", domain: "issuer" }] },
							{ steps: [{ stepperName: "Issue", stepName: "issueReport", gwta: "issue a report", produces: "report" }], bindings: [] },
						],
					},
				},
			],
		});
		await openGoal(panel, "report");
		expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.goal("report")), "detail")).toContain(waysToReach(2));
		const stepLabels = Array.from(panel.shadowRoot?.querySelectorAll(".plan-steps li") ?? []).map((li) => li.textContent);
		expect(stepLabels.some((t) => t.includes("issue report"))).toBe(true);
		expect(stepLabels.some((t) => t.includes("issue a report"))).toBe(true);
		expect(panel.shadowRoot?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["start-path"] })).length).toBe(2);
	});

	it("links each plan step to the step as actuality declares it, which its pane opens", async () => {
		const ISSUE = { ...stepNames("Issue", "issueReport"), pattern: "issue report" };
		handle.teardown();
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? stepsShown([ISSUE]) : undefined) });
		const plan: TOfferedPlan = { steps: [{ stepperName: ISSUE.stepperName, stepName: ISSUE.stepName, gwta: ISSUE.pattern, produces: "report" }], bindings: [] };
		const panel = await offeredPanel({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [plan] } }],
		});
		await openGoal(panel, "report");
		const ref = panel.shadowRoot?.querySelector(`.plan-steps li ${SHU_TAG.REF}`);
		const read = refOf(ref?.getAttribute("kind"), JSON.parse(ref?.getAttribute("linkTarget") ?? "{}"));
		const pane = read === undefined ? undefined : desiredPaneFor(read);
		expect(pane).toEqual({ paneType: "step", method: ISSUE.method });
		const attach = PANE_ATTACH.step;
		if (pane?.paneType !== "step" || attach === undefined) throw new Error("a plan step's reference opens a step pane, which the page attaches");
		const view = document.body.appendChild(new ShuStepDefinition());
		await attach(pane, view);
		await view.updateComplete;
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-definition-pattern"]))?.textContent).toBe(ISSUE.pattern);
	});

	it("clicking 'Start this path' opens the path's first step in the actions bar without auto-dispatch", async () => {
		const path: TOfferedPlan = { steps: [{ stepperName: "Issue", stepName: "issueReport", produces: "report" }], bindings: [{ kind: "argument", domain: "issuer" }] };
		const panel = await offeredPanel({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [path] } }],
		});
		type TStepChoose = { method?: string; args?: Record<string, unknown>; auto?: boolean };
		const received: TStepChoose[] = [];
		document.addEventListener("step-choose", ((e: CustomEvent) => {
			received.push(e.detail as TStepChoose);
		}) as EventListener);
		await openGoal(panel, "report");
		const startBtn = panel.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["start-path"] })) as HTMLButtonElement;
		startBtn.click();
		const last = received[received.length - 1];
		expect(last?.method).toBe(ISSUE_REPORT);
		expect(last?.auto).toBeFalsy();
		expect(last?.args).toBeUndefined();
	});

	it("draws an open goal's paths in the site's graph presenter, previews the path a reader points at, and opens a step node in the actions bar", async () => {
		const panel = await offeredPanel({
			goals: [
				{
					domain: "report",
					description: "Audit report",
					resolution: {
						verdict: "unknown",
						goal: "report",
						factIds: [],
						plans: [{ steps: [{ stepperName: "Issue", stepName: "issueReport", gwta: "issue", produces: "report" }], bindings: [{ kind: "argument", domain: "issuer" }] }],
					},
				},
			],
		});
		await openGoal(panel, "report");
		const presenter = await mountedPresenter(panel, "goal-graph-report");
		expect(panel.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["goal-graph"]("report"))} slot[name="goal-graph-report"]`), "shown through the goal's slot").toBeTruthy();
		expect(providedGraphScope(presenter)?.persist, "the scope the host provides its presenter").toBe("goal-graph");
		const step = "step:Issue.issueReport";
		expect(
			presenter.quads.some((q) => q.subject === step && typeof q.objectType === "string"),
			"the path's step and its edges",
		).toBe(true);

		const card = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-card"]("0-0"))) as HTMLElement;
		card.dispatchEvent(new PointerEvent("pointermove"));
		expect(presenter.previewed).toContain(step);
		card.dispatchEvent(new PointerEvent("pointerleave"));
		expect(presenter.previewed).toBeNull();

		const chosen: string[] = [];
		const onChoose = (e: Event): void => {
			chosen.push((e as CustomEvent<{ method: string }>).detail.method);
		};
		document.addEventListener("step-choose", onChoose);
		presenter.openNode(step);
		presenter.openNode("arg:issuer");
		document.removeEventListener("step-choose", onChoose);
		expect(chosen, "a step opens its form, and an argument the form of the step that takes it").toEqual([ISSUE_REPORT, ISSUE_REPORT]);
		requested.length = 0;
		presenter.openNode("goal:report");
		expect(requested, "the goal opens the view of its type").toEqual([{ paneType: "type", persistedAs: "report" }]);

		await openGoal(panel, "report");
		expect(presenterIn(panel, "goal-graph-report"), "a closed goal's graph goes with it").toBeUndefined();
	});

	it("ends the preview of a path whose card comes to state another path, and previews that path once the pointer moves", async () => {
		const reachedBy = (stepName: string) => {
			const plans = [{ steps: [{ stepperName: "Issue", stepName, gwta: stepName, produces: "report" }], bindings: [] }];
			return { goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown" as const, goal: "report", factIds: [], plans } }] };
		};
		const panel = await offeredPanel(reachedBy("issueReport"));
		await openGoal(panel, "report");
		const presenter = await mountedPresenter(panel, "goal-graph-report");
		const point = (): void => void panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-card"]("0-0")))?.dispatchEvent(new PointerEvent("pointermove"));
		point();
		expect(presenter.previewed).toContain("step:Issue.issueReport");
		panel.products = snapshot(reachedBy("signReport"));
		await applied(panel);
		expect(presenter.previewed, "the pointer rests on a card of another path").toBeNull();
		point();
		expect(presenter.previewed).toContain("step:Issue.signReport");
	});

	it("keeps a section the reader closed closed through a new unification snapshot", async () => {
		const panel = await offeredPanel({ goals: [{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: ["fact-x"], plans: [] } }] });
		await openGoals(panel);
		const goals = () => goalsSection(panel);
		const section = goals();
		if (!section) throw new Error("the panel doesn't show the goals' section");
		section.open = false;
		section.dispatchEvent(new Event("toggle"));
		panel.products = snapshot({
			goals: [
				{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: ["fact-x"], plans: [] } },
				{ domain: "h", description: "Goal h", resolution: { verdict: "proved", goal: "h", factIds: ["fact-y"], plans: [] } },
			],
		});
		await applied(panel);
		expect(goals()?.open).toBe(false);
		expect(goals()?.querySelector("summary")?.textContent).toBe(`Goals ?- domain, Body ⊢ Goal (2): 2 proved`);
	});

	it("keeps composite bindings distinct and restores a closed binding after remounting", async () => {
		const compositePlan: TOfferedPlan = {
			steps: [{ stepperName: "Report", stepName: "issue", produces: "report" }],
			bindings: [
				{
					kind: "composite",
					domain: "report",
					fields: [
						{ fieldName: "issuer", fieldDomain: "issuer-vertex", fieldType: "object", optional: false, kind: "fact", factId: FACT_ID },
						{ fieldName: "subject", fieldDomain: "", fieldType: "string", optional: false, kind: "argument" },
					],
				},
				{
					kind: "composite",
					domain: "report",
					fields: [{ fieldName: "issuer", fieldDomain: "issuer-vertex", fieldType: "object", optional: false, kind: "fact", factId: OTHER_FACT_ID }],
				},
			],
		};
		const panel = await offeredPanel({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [compositePlan] } }],
		});
		await openGoal(panel, "report");
		const composite = panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-binding"])}`);
		expect(composite).toBeTruthy();
		if (!composite) throw new Error("unreachable");
		expect(composite.open).toBe(true);
		const fieldTypes = [...composite.querySelectorAll(".composite-fields .field-domain")];
		expect(
			fieldTypes.map((type) => type.querySelector(SHU_TAG.REF)?.getAttribute("text")),
			"a field's domain links its view; a primitive's type is text",
		).toEqual(["issuer-vertex", undefined]);
		expect(fieldTypes[1]?.textContent).toContain("string");
		composite.open = false;
		composite.dispatchEvent(new Event("toggle"));
		panel.products = snapshot({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [compositePlan] } }],
		});
		await applied(panel);
		const after = panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-binding"])}`);
		expect(after?.open).toBe(false);
		pagePreferences().flush();
		panel.remove();
		const reopened = await offeredPanel({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [compositePlan] } }],
		});
		const states = [...(reopened.shadowRoot?.querySelectorAll<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-binding"])}`) ?? [])].map(
			(binding) => binding.open,
		);
		expect(states).toEqual([false, true]);
	});

	it("states, under an open proved goal that still has plans, the facts that prove it and the paths that produce it again", async () => {
		const panel = await offeredPanel({
			goals: [
				{
					domain: "permit",
					description: "Permit",
					resolution: {
						verdict: "proved",
						goal: "permit",
						factIds: [FACT_ID],
						plans: [{ steps: [{ stepperName: "Issue", stepName: "issuePermit", gwta: "issue", produces: "report" }], bindings: [{ kind: "argument", domain: "issuer" }] }],
					},
				},
			],
		});
		await openGoal(panel, "permit");
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["goal-facts"]("permit")))?.textContent).toContain(FACT_ID);
		expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.goal("permit")), "detail")).toContain(RUN_AGAIN_SAID);
		expect(panel.shadowRoot?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["start-path"] })).length).toBe(1);
	});

	it("lists each feature of the suite's runs once beneath its config, as its latest run left it, and states why only where its run didn't pass or ran for a change", async () => {
		const config = "suite/tests/config.json";
		const run = (path: string, at: string, outcome: TEarlOutcome, cause: TSuiteFeature["cause"]) => ({
			config,
			path,
			name: path,
			outcome,
			at,
			generatedBy: `${path} ${at}`,
			cause,
		});
		const changed = { kind: CAUSE.source, of: "/features/b.feature", was: "1", now: "2", age: 0 } as const;
		const a = "/features/a.feature";
		const b = "/features/b.feature";
		const c = "/features/c.feature";
		const panel = await offeredPanel({
			suite: {
				configs: [config],
				features: [
					run(a, "2026-12-06T00:00:00.000Z", EARL_OUTCOME.failed, { kind: CAUSE.requested }),
					run(a, "2026-12-07T00:00:00.000Z", EARL_OUTCOME.passed, { kind: CAUSE.requested }),
					run(b, "2026-12-07T00:00:00.000Z", EARL_OUTCOME.passed, changed),
					run(c, "2026-12-07T00:00:00.000Z", EARL_OUTCOME.failed, { kind: CAUSE.requested }),
				],
				waypoints: [],
			},
		});
		const section = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-facet"](TEST_CASE_KIND.feature)));
		expect(section?.querySelector("summary")?.textContent, "a feature's runs are one test case").toBe(`Features ∈ ${EARL_TEST_CASE} (3): 1 refuted, 2 proved`);
		const group = section?.querySelector(`details${targetSelector(SHU_TARGETS["unification-config"](config))}`);
		expect(group?.querySelector("summary")?.textContent, "a config heads its features, with their count and tally").toBe("tests/config.json (3): 1 refuted, 2 proved");
		const testA = featureTestId(config, a);
		const testB = featureTestId(config, b);
		const testC = featureTestId(config, c);
		expect(section?.querySelector(targetSelector(SHU_TARGETS["unification-feature-state"](testA)))?.textContent).toContain(VERDICT.proved);
		const opened = vi.fn();
		document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
		section?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["unification-feature-state"](testA)))?.click();
		document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
		expect(opened.mock.calls[0]?.[0].detail.pane.data, "a feature's badge opens the derivation of its latest run").toEqual({ step: `${a} 2026-12-07T00:00:00.000Z` });
		const entry = (test: string) => targetSelector(SHU_TARGETS["unification-feature"](test));
		expect(
			group?.querySelector(`${entry(testA)} ${targetSelector(SHU_TARGETS["unification-test-case"](testA))}`)?.getAttribute("linkTarget"),
			"a feature whose file a package doesn't hold links its test case",
		).toBe(JSON.stringify({ persistedAs: EARL_LABEL.testCase, id: testA }));
		const said = (test: string) => entryPart(panel.shadowRoot, entry(test), "said");
		expect([said(testA), said(testB), said(testC)]).toEqual([
			undefined,
			`${EARL_OUTCOME.passed}, ${featureCauseSaid(changed)}`,
			`${EARL_OUTCOME.failed}, ${featureCauseSaid({ kind: CAUSE.requested })}`,
		]);
	});

	it("shows its next step, its lists or a refusal once it is mounted without products and its read ends, and not a wait alone", async () => {
		const panel = document.body.appendChild(new ShuUnification());
		// The panel's read ends on a later task than its mount.
		await nextTask();
		await applied(panel);
		// Either the actionable empty-state appears, or the panel rendered goals/waypoints lists. The forbidden outcome is only a spinner without a path forward.
		const emptyState = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-empty"]));
		const goalsList = goalsSection(panel);
		const waypointsList = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-facet"](TEST_CASE_KIND.waypoint)));
		expect(!!emptyState || !!goalsList || !!waypointsList || refusalsIn(panel).length > 0).toBe(true);
	});

	it("waypoints carried by `show unification` products render the waypoint section: the ONE verb brings the whole snapshot", async () => {
		const wp = {
			outcome: "deliver-report",
			description: "Deliver the report",
			verdict: VERDICT.unknown,
			cause: "the waypoint states a wayfare alone, so its verdict is read where it runs",
			method: ENSURE_METHOD,
			args: {},
			paramSlots: [],
			proofStatements: [],
			wayfareStatements: ["deliver the report"],
			source: { path: "acts.feature.ts" },
			isBackground: false,
			usedBy: ["/features/acts.feature.ts"],
			establishedBy: [],
			standingQuery: null,
			evaluatedBy: null,
			readRefusal: null,
		};
		handle.answers(() => ({}));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [wp] });
		document.body.appendChild(panel);
		await applied(panel);
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-facet"](TEST_CASE_KIND.waypoint)))).toBeTruthy();
		const entry = targetSelector(SHU_TARGETS.waypoint("deliver-report"));
		expect(entryPart(panel.shadowRoot, entry, "said"), "its description and the features that use it").toBe("Deliver the report; used by /features/acts.feature.ts");
		expect(entryPart(panel.shadowRoot, entry, "detail"), "the cause of its verdict").toContain(wp.cause);
	});

	it("shows a waypoint that takes arguments as a rule: the step caller of the line its slots fill, without a verdict, a standing query or a refusal", async () => {
		const rule = {
			outcome: "graph {view} lists node {id}",
			description: "The graph lists the node",
			verdict: VERDICT.unknown,
			cause: "the waypoint takes view, id, so it is proved where a line binds them",
			method: WAYPOINT_ENSURE_METHOD,
			args: { outcome: "graph {view} lists node {id}" },
			paramSlots: ["view", "id"],
			proofStatements: [],
			wayfareStatements: [],
			source: { path: "acts.feature.ts" },
			isBackground: false,
			usedBy: [],
			establishedBy: [],
			standingQuery: null,
			evaluatedBy: null,
			readRefusal: { cause: REFUSAL_CAUSE.invalid, field: "outcome", issue: "takes-arguments" },
		};
		handle.answers(() => ({}));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [rule] });
		document.body.appendChild(panel);
		await applied(panel);
		const card = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS.waypoint(rule.outcome)));
		const caller = card?.querySelector(SHU_TAG.STEP_CALLER);
		expect([caller?.getAttribute("step"), caller?.getAttribute("params")]).toEqual([rule.method, JSON.stringify(rule.args)]);
		expect(card?.querySelector(targetSelector(SHU_TARGETS["waypoint-unwatched"](rule.outcome)))).toBeNull();
		expect(card?.querySelector(targetSelector(SHU_TARGETS["waypoint-state"](rule.outcome)))).toBeNull();
		expect(card?.querySelector(targetSelector(SHU_TARGETS["waypoint-run"](rule.outcome)))).toBeNull();
	});

	it("states once the action the page lacks to ensure a waypoint, with its request remedy, and draws no form for a rule the page may not call", async () => {
		const ENSURE = { ...stepNames("WayfareStepper", "ensure"), pattern: "ensure {outcome}", paramDomains: { outcome: "statement" }, callable: false };
		declareRegistry(stepsShown([ENSURE]));
		const ruleOf = (outcome: string) => ({
			...wp(outcome, false),
			verdict: VERDICT.unknown,
			cause: "the waypoint takes id",
			method: ENSURE.method,
			args: { outcome },
			paramSlots: ["id"],
		});
		const panel = await offeredPanel({ waypoints: [ruleOf("first lists {id}"), ruleOf("second lists {id}")] });
		expect(panel.shadowRoot?.querySelectorAll(SHU_TAG.STEP_CALLER).length, "no rule draws a form").toBe(0);
		const action = requiredActionOf(ENSURE.method);
		expect(refusalsIn(panel)).toMatchObject([{ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action ?? "") }]);
	});

	it("lists each watched statement by its name with its line, its verdict and its standing query", async () => {
		const query = { persistedAs: STANDING_QUERY_LABEL, id: "q1" };
		const watched = [
			{ standingQuery: query, name: "the door", statement: 'variable door is "open"', evaluatedBy: "1790000000000-1.1.2", verdict: VERDICT.refuted, cause: "door is shut" },
			{ standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "q2" }, name: "the lamp", statement: "variable lamp is set", evaluatedBy: null, verdict: null, cause: null },
		];
		handle.answers(() => ({}));
		const panel = await offeredPanel({ watched });
		const cards = watched.map(({ standingQuery }) => panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS.watched(standingQuery.id))));
		expect(watched.map(({ standingQuery }) => entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.watched(standingQuery.id)), "subject"))).toEqual(
			watched.map(({ name, statement }) => `${name} ${statement}`),
		);
		expect(cards.map((card) => card?.querySelector("code")?.textContent)).toEqual(watched.map(({ statement }) => statement));
		expect(cards[0]?.querySelector(targetSelector(SHU_TARGETS["watched-state"]("q1")))?.textContent, "an evaluated statement states its verdict").toContain(VERDICT.refuted);
		expect(cards[0]?.querySelector(".stated-said")?.textContent).toContain("door is shut");
		expect(cards[1]?.querySelector(targetSelector(SHU_TARGETS["watched-state"]("q2")))?.textContent, "a statement not yet evaluated states an unknown verdict").toContain(
			VERDICT.unknown,
		);
		expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.watched("q2")), "said")).toContain(NOT_EVALUATED_YET);
	});

	it("opens a test case's derivation from its badge: the invalidation that flags its latest assertion, else the step that assertion was generated by", async () => {
		const decided = { persistedAs: EARL_LABEL.testCase, id: "decided" };
		const flagged = { persistedAs: EARL_LABEL.testCase, id: "flagged" };
		const invalidation = InvalidationSchema.parse(rootInvalidation({ label: EARL_LABEL.assertion, id: "flagged assertion" }, new Date("2026-01-01T00:00:00.000Z"), Access.public));
		const part = (address: typeof decided, latest: { generatedBy: string; invalidation: typeof invalidation | null }) => ({
			...address,
			name: address.id,
			kind: TEST_CASE_KIND.waypoint,
			verdict: VERDICT.proved,
			stale: latest.invalidation !== null,
			latest,
		});
		const row = { persistedAs: "Action", id: "both", name: "Both", ...NO_RELATIONS, tests: [decided, flagged], verdict: VERDICT.proved, stale: true };
		const panel = await offeredPanel(
			{},
			{ requirements: [row], tests: [part(decided, { generatedBy: "decided step", invalidation: null }), part(flagged, { generatedBy: "flagged step", invalidation })] },
		);
		const opens = (address: typeof decided) => {
			const opened = vi.fn();
			document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
			panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["unification-criterion-state"](recordCriterionAddress(address))))?.click();
			document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
			return opened.mock.calls[0]?.[0].detail.pane;
		};
		expect(opens(decided)?.data, "a decided test case opens the derivation of the step its assertion was generated by").toEqual({ step: "decided step" });
		requested.length = 0;
		opens(flagged);
		expect(requested, "a flagged test case opens the invalidation").toEqual([
			desiredPaneFor({ kind: REF_DENOTES.individual, target: { persistedAs: INVALIDATION_LABEL, id: invalidation.id } }),
		]);
	});

	it("lists each requirement first, with what its verdict is judged by and a link to each part's criterion, a suite's feature by its config's folder", async () => {
		const config = "suite/tests/config.json";
		const feature = { config, path: "/features/hang.feature", name: "Hang", outcome: EARL_OUTCOME.passed, at: "2026-01-01T00:00:00.000Z", generatedBy: "hang step", cause: null };
		const featureCase = { persistedAs: EARL_LABEL.testCase, id: featureTestId(config, feature.path) };
		const doorCase = watchedTestCase("q1");
		const watched = [
			{ standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "q1" }, name: "the door", statement: 'variable door is "open"', evaluatedBy: null, verdict: null, cause: null },
		];
		const row = { persistedAs: "Action", id: "hang", name: "Hang the door", ...NO_RELATIONS, tests: [doorCase, featureCase], verdict: VERDICT.unknown, stale: false };
		handle.answers(() => ({}));
		const panel = await offeredPanel({ watched, suite: { configs: [config], features: [feature], waypoints: [] } }, { requirements: [row], tests: [] });
		const root = panel.shadowRoot;
		const sections = [...(root?.querySelectorAll("details") ?? [])].map((details) => details.getAttribute("data-concern-key"));
		expect(sections.slice(0, 3), "the requirements lead").toEqual(["TestRequirement", TEST_CASE_KIND.watchedStatement, TEST_CASE_KIND.feature]);
		const entry = targetSelector(SHU_TARGETS["unification-criterion"](recordCriterionAddress(row)));
		expect(root?.querySelector(`${entry} ${SHU_TAG.REF}`)?.getAttribute("linkTarget")).toBe(JSON.stringify({ persistedAs: row.persistedAs, id: row.id }));
		expect(root?.querySelector(targetSelector(SHU_TARGETS["unification-criterion-state"](recordCriterionAddress(row))))?.textContent).toContain(VERDICT.unknown);
		expect(entryPart(root, entry, "said"), "a requirement names the tests its verdict is judged by").toBe(`${TESTED_BY_SAID} the door, tests/config.json /features/hang.feature`);
		const part = root?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["unification-part"](recordCriterionAddress(featureCase))));
		expect(part?.getAttribute("href")).toContain(`${UNIFICATION_PARAM.CRITERION}=${encodeURIComponent(recordCriterionAddress(featureCase))}`);
		expect(root?.querySelector(targetSelector(SHU_TARGETS["unification-facet-holds"]("TestRequirement")))?.textContent).toBe(FACET_HOLDS.TestRequirement);
	});

	it("runs a requirement's feature tests in their config through the step that starts a run of a config's features, chosen with its arguments", async () => {
		const config = "suite/tests/config.json";
		const feature = { config, path: "/features/hang.feature", name: "Hang", outcome: EARL_OUTCOME.failed, at: "2026-01-01T00:00:00.000Z", generatedBy: "hang step", cause: null };
		const featureCase = { persistedAs: EARL_LABEL.testCase, id: featureTestId(config, feature.path) };
		const RUN = { ...stepNames("TestRunnerStepper", "runTests"), pattern: "run tests {where} matching {filter}" };
		declareRegistry(stepsShown([{ ...RUN, paramDomains: { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter }, contract: { read: false, products: RUN_DOMAIN.started } }]));
		const row = { persistedAs: "Action", id: "hang", name: "Hang the door", ...NO_RELATIONS, tests: [featureCase], verdict: VERDICT.unknown, stale: false };
		handle.answers(() => ({}));
		const panel = await offeredPanel({ suite: { configs: [config], features: [feature], waypoints: [] } }, { requirements: [row], tests: [] });
		const received: unknown[] = [];
		document.addEventListener(SHU_EVENT.STEP_CHOOSE, (e) => received.push((e as CustomEvent).detail), { once: true });
		const run = panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["unification-run-tests"](`${recordCriterionAddress(row)} ${config}`)));
		expect(run?.textContent).toBe(runTestsLabel("tests/config.json"));
		run?.click();
		expect(received).toEqual([{ method: RUN.method, args: runOfFeatures(config, [feature.path]) }]);
	});

	it("offers the same operations on every kind of row: the link that plans a path to it, and the controls that run what works toward it", async () => {
		const config = "suite/tests/config.json";
		const feature = { config, path: "/features/hang.feature", name: "Hang", outcome: EARL_OUTCOME.failed, at: "2026-01-01T00:00:00.000Z", generatedBy: "hang step", cause: null };
		const RUN = { ...stepNames("TestRunnerStepper", "runTests"), pattern: "run tests {where} matching {filter}" };
		declareRegistry(stepsShown([{ ...RUN, paramDomains: { where: DOMAIN_FILE_PATH, filter: RUN_DOMAIN.featureFilter }, contract: { read: false, products: RUN_DOMAIN.started } }]));
		const watched = [
			{ standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "q1" }, name: "the door", statement: "variable door is set", evaluatedBy: null, verdict: null, cause: null },
		];
		const row = { persistedAs: "Action", id: "hang", name: "Hang the door", ...NO_RELATIONS, verdict: VERDICT.unknown, stale: false };
		handle.answers(() => ({}));
		const judged = [TEST_CASE_KIND.claim, TEST_CASE_KIND.quorum, TEST_CASE_KIND.check].map((kind) => ({
			persistedAs: EARL_LABEL.testCase,
			id: `urn:${kind}`,
			name: kind,
			kind,
			verdict: VERDICT.unknown,
			stale: false,
		}));
		const panel = await offeredPanel(
			{ watched, waypoints: [wp("report", true)], suite: { configs: [config], features: [feature], waypoints: [] }, goals: [unknownGoal("report-goal")] },
			{ requirements: [row], tests: judged },
		);
		await openGoals(panel);
		const rows = [...(panel.shadowRoot?.querySelectorAll(".criteria .criterion") ?? [])];
		const offered = rows.map((one) => {
			const [plan, ...runs] = [...(one.querySelector(".stated-operations")?.children ?? [])];
			return { plan: plan?.textContent, href: plan?.getAttribute("href")?.split("&")[0], runs: runs.map((run) => run.textContent) };
		});
		const planAt = (param: string, key: string) => `#?${new URLSearchParams([[param, key]])}`;
		const at = (record: { persistedAs: string; id: string }) => planAt(UNIFICATION_PARAM.PLAN, recordCriterionAddress(record));
		expect(offered).toEqual([
			{ plan: PLAN_A_PATH_SAID, href: at(row), runs: [] },
			{ plan: PLAN_A_PATH_SAID, href: at(waypointTestCase("report")), runs: [ENSURE_SAID] },
			{ plan: PLAN_A_PATH_SAID, href: at(watchedTestCase("q1")), runs: [] },
			{ plan: PLAN_A_PATH_SAID, href: at({ persistedAs: EARL_LABEL.testCase, id: featureTestId(config, feature.path) }), runs: [runTestsLabel("tests/config.json")] },
			...judged.map((one) => ({ plan: PLAN_A_PATH_SAID, href: at(one), runs: [] })),
			{ plan: PLAN_A_PATH_SAID, href: planAt(UNIFICATION_PARAM.GOAL, "report-goal"), runs: [] },
		]);
	});

	it("plans a path to a picked record at its criterion, else at its type's goal, and states where it plans none", async () => {
		const row = { persistedAs: "Action", id: "hang", name: "Hang the door", ...NO_RELATIONS, verdict: VERDICT.unknown, stale: false };
		const goals = [{ domain: "report", description: "Audit report", resolution: { verdict: VERDICT.unknown, goal: "report", factIds: [], plans: [] } }];
		handle.answers(() => ({}));
		const planned = async (plan: string): Promise<ShuUnification> => {
			// An open view plans what the address asks for, so each view of the case is the page's one view.
			document.querySelector(SHU_TAG.UNIFICATION)?.remove();
			navigate({ [UNIFICATION_PARAM.PLAN]: plan }, { history: HISTORY.replace });
			const panel = await offeredPanel({ goals }, { requirements: [row], tests: [] });
			await applied(panel);
			expect(route()[UNIFICATION_PARAM.PLAN], "the address no longer asks for the path").toBeNull();
			return panel;
		};
		await planned(recordCriterionAddress(row));
		expect(route()[UNIFICATION_PARAM.CRITERION]).toBe(recordCriterionAddress(row));
		await planned("report:r1");
		expect(route()[UNIFICATION_PARAM.GOAL]).toBe("report");
		const panel = await planned("Other:x");
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-unplanned"]))?.textContent).toBe(noPathSaid("Other:x"));
		handle.answers(() => ({}));
		panel.remove();
		navigate({ [UNIFICATION_PARAM.PLAN]: "Other:x" }, { history: HISTORY.replace });
		const produces = stepMethodName("OtherStepper", "make");
		const forward = [
			{ method: produces, stepperName: "OtherStepper", stepName: "make", inputDomains: [], outputDomains: ["Other"], readyToRun: true, capability: "OtherStepper:make" },
		];
		const offered = await offeredPanel({ goals, forward }, { requirements: [row], tests: [] });
		await applied(offered);
		const unplanned = offered.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-unplanned"]));
		expect(unplanned?.textContent).toContain(producedDirectlySaid("Other:x"));
		expect(unplanned?.querySelector(SHU_TAG.REF)?.textContent, "a step that produces one is linked").toContain(produces);
	});

	it("heads each section with the ontology its criteria hold under: the requirements' types ⊑ earl:TestRequirement, a kind ∈ earl:TestCase", async () => {
		const row = { persistedAs: "Action", id: "mix", name: "Mix", ...NO_RELATIONS, verdict: VERDICT.unknown, stale: false };
		const panel = await offeredPanel({ requirementClasses: ["Action", "Row"], goals: [unknownGoal("g")] }, { requirements: [row], tests: [] });
		const summary = (facet: string) => panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-facet"](facet)))?.querySelector("summary");
		expect(summary("TestRequirement")?.textContent).toBe(`Requirements Action, Row ⊑ ${EARL_TEST_REQUIREMENT} (1): 1 unknown`);
		const types = [...(summary("TestRequirement")?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"));
		expect(types, "each type links its view, which states its axioms").toEqual([{ domain: "Action" }, { domain: "Row" }]);
		const term = (facet: string) =>
			summary(facet)
				?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["unification-term"](facet)))
				?.getAttribute("href");
		expect(term("TestRequirement")).toBe(EARL.TestRequirement);
		expect(goalsSection(panel)?.querySelector("summary")?.textContent, "a goal isn't a test case").toBe(`Goals ?- domain, Body ⊢ Goal (1): 1 unknown`);
	});

	it("nests each requirement beneath the one it is part of, stating each relation the nesting doesn't show, and opens the derivation of its verdict from its badge", async () => {
		const plan = { persistedAs: "File", id: "docs/plan.md" };
		const source: TSourceLink = { package: "p", path: "docs/plan.md", line: 1, href: "https://example.org/docs/plan.md#L1" };
		const links: TCriteriaLinks = { target: ({ id }) => (id === plan.id ? source : undefined), source: () => undefined };
		const [whole, other, part] = [
			{ persistedAs: "Action", id: "build" },
			{ persistedAs: "Action", id: "paint" },
			{ persistedAs: "Row", id: "frame" },
		];
		const requirement = (address: typeof whole, verdict: (typeof VERDICT)[keyof typeof VERDICT]) => ({ ...address, name: address.id, ...NO_RELATIONS, verdict, stale: false });
		const requirements = [
			{ ...requirement(whole, VERDICT.unknown), parts: [part], taskStates: [TASK_STATE.blocked] },
			{ ...requirement(other, VERDICT.unknown), parts: [part] },
			{ ...requirement(part, VERDICT.proved), targets: [plan], wholes: [whole, other] },
		];
		handle.answers(() => ({}));
		const panel = await offeredPanel({ requirementClasses: ["Action", "Row"] }, { requirements, tests: [] }, links);
		const root = panel.shadowRoot;
		const [wholeAt, otherAt, partAt] = [recordCriterionAddress(whole), recordCriterionAddress(other), recordCriterionAddress(part)];
		const parts = root?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-parts"](wholeAt))}`);
		expect(parts?.open, "a requirement's few parts show beneath it").toBe(true);
		expect(parts?.querySelector("summary")?.textContent.replace(/\s+/g, " ").trim(), "the whole names its parts' relation").toBe(`build ${SCHEMA_HAS_PART} → (1): 1 proved`);
		const wholeEntry = targetSelector(SHU_TARGETS["unification-criterion"](wholeAt));
		expect(entryPart(root, wholeEntry, "subject"), "a requirement states its type where several types' records are requirements, and its task states").toContain(
			TASK_STATE.blocked,
		);
		expect(JSON.parse(root?.querySelector(`${wholeEntry} ${SHU_TAG.REF}`)?.getAttribute("linkTarget") ?? "{}")).toEqual({ domain: "Action" });
		const badge = root?.querySelector<HTMLButtonElement>(`${targetSelector(SHU_TARGETS["unification-criterion-state"](wholeAt))}`);
		expect(badge?.getAttribute("data-copy"), "a badge copies its mark, its state and why").toBe(badgeSaid(VERDICT.unknown, "build is unknown"));
		const opened = vi.fn();
		document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
		badge?.click();
		document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
		expect(opened.mock.calls[0]?.[0].detail.pane.data, "a requirement's badge opens the derivation of its verdict").toEqual({ requirement: whole });
		const partEntry = targetSelector(SHU_TARGETS["unification-criterion"](partAt));
		expect(root?.querySelectorAll(partEntry).length, "a part is drawn once, beneath the first whole that holds it").toBe(1);
		const target = root?.querySelector(`${partEntry} ${targetSelector(SHU_TARGETS["unification-target"](plan.id))}`);
		expect(target?.getAttribute("linkTarget")).toBe(JSON.stringify(plan));
		expect(root?.querySelector<HTMLAnchorElement>(`${partEntry} a[href="${source.href}"]`), "a target's file links its source").not.toBeNull();
		const relations = (entry: string) => [...(root?.querySelectorAll(`${entry} .relation a.term`) ?? [])].map((a) => a.getAttribute("href"));
		expect(relations(partEntry), "a part states the whole it isn't nested beneath").toEqual([LinkRelations.CONFORMS_TO.uri, LinkRelations.PART_OF.uri].map(expandedIri));
		expect(relations(wholeEntry), "the nesting shows the whole's part").toEqual([]);
		expect(relations(targetSelector(SHU_TARGETS["unification-criterion"](otherAt))), "the other whole states its part, nested elsewhere").toEqual([expandedIri(SCHEMA_HAS_PART)]);
		if (parts !== null && parts !== undefined) {
			parts.open = false;
			parts.dispatchEvent(new Event("toggle"));
		}
		await applied(panel);
		expect(root?.querySelector(partEntry), "a closed requirement draws none of its parts").toBeNull();
		navigate({ [UNIFICATION_PARAM.CRITERION]: partAt }, { history: HISTORY.push });
		await vi.waitFor(() =>
			expect(
				root?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-parts"](wholeAt))}`)?.open,
				"the address of a part opens the requirement it is placed beneath",
			).toBe(true),
		);
	});

	it("places a requirement only a cycle of parts reaches at the top, so each requirement is drawn", async () => {
		const [a, b] = [
			{ persistedAs: "Action", id: "a" },
			{ persistedAs: "Action", id: "b" },
		];
		const looped = (address: typeof a, other: typeof a) => ({
			...address,
			name: address.id,
			...NO_RELATIONS,
			parts: [other],
			wholes: [other],
			verdict: VERDICT.proved,
			stale: false,
		});
		const panel = await offeredPanel({ requirementClasses: ["Action"] }, { requirements: [looped(a, b), looped(b, a)], tests: [] });
		const parts = panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-parts"](recordCriterionAddress(a)))}`);
		expect(parts, "the first requirement of the cycle is at the top, and holds the other").not.toBeNull();
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-parts"](recordCriterionAddress(b)))), "the other holds no part beneath it").toBeNull();
	});

	it("links a feature's file by its path, and its config's file by the config's heading", async () => {
		const config = "suite/tests/config.json";
		const path = "/features/a.feature";
		const [source, subject]: TSourceLink[] = ["features/a.feature", "config.json"].map((file) => ({
			package: "p",
			path: `tests/${file}`,
			line: 1,
			href: `https://example.org/${file}`,
		}));
		const SOURCE = "suite/tests/features/a.feature";
		const feature = { config, path, name: "a", sourcePath: SOURCE, outcome: EARL_OUTCOME.passed, at: "2026-12-07T00:00:00.000Z", generatedBy: "a step", cause: null };
		const panel = await offeredPanel({ suite: { configs: [config], features: [feature], waypoints: [] } }, undefined, {
			target: () => undefined,
			source: (named) => (named === config ? subject : named === SOURCE ? source : undefined),
		});
		const test = featureTestId(config, path);
		const entry = targetSelector(SHU_TARGETS["unification-feature"](test));
		const sourceLink = panel.shadowRoot?.querySelector(`${entry} ${targetSelector(SHU_TARGETS["unification-source"](test))}`);
		expect([sourceLink?.getAttribute("href"), sourceLink?.textContent]).toEqual([source?.href, path]);
		const configLink = panel.shadowRoot?.querySelector(`summary ${targetSelector(SHU_TARGETS["unification-config-source"](config))}`);
		expect([configLink?.getAttribute("href"), configLink?.textContent]).toEqual([subject?.href, "tests/config.json"]);
	});

	it("orders a section's criteria as C9 states: what failed, then what is proved, then what is unknown", async () => {
		const statement = (id: string, verdict: (typeof VERDICT)[keyof typeof VERDICT] | null) => ({
			standingQuery: { persistedAs: STANDING_QUERY_LABEL, id },
			name: id,
			statement: `variable ${id} is set`,
			evaluatedBy: null,
			verdict,
			cause: null,
		});
		const panel = await offeredPanel({ watched: [statement("open", null), statement("held", VERDICT.proved), statement("broken", VERDICT.refuted)] });
		const listed = [...(panel.shadowRoot?.querySelectorAll(`${targetSelector(SHU_TARGETS["unification-facet"](TEST_CASE_KIND.watchedStatement))} .stated-entry`) ?? [])].map(
			(entry) => entry.getAttribute("data-concern-key"),
		);
		expect(listed).toEqual(["broken", "held", "open"]);
	});

	it("opens a section of at most FACET_OPEN_AT criteria, keeps a longer one closed, and opens it where the address names one of its criteria", async () => {
		const statements = (count: number) =>
			Array.from({ length: count }, (_, i) => ({
				standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: `q${i}` },
				name: `q${i}`,
				statement: `variable q${i} is set`,
				evaluatedBy: null,
				verdict: null,
				cause: null,
			}));
		const facet = TEST_CASE_KIND.watchedStatement;
		const section = (panel: ShuUnification) => panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-facet"](facet))}`);
		expect(section(await offeredPanel({ watched: statements(FACET_OPEN_AT) }))?.open, "a section at the bound opens").toBe(true);
		const longer = await offeredPanel({ watched: statements(FACET_OPEN_AT + 1) });
		expect(section(longer)?.open, "a longer section is closed").toBe(false);
		expect(section(longer)?.querySelector(targetSelector(SHU_TARGETS["unification-facet-holds"](facet))), "a closed section draws none of its criteria").toBeNull();
		const addressed = recordCriterionAddress(watchedTestCase("q3"));
		navigate({ [UNIFICATION_PARAM.CRITERION]: addressed }, { history: HISTORY.push });
		await vi.waitFor(() => expect(section(longer)?.open, "the address of one of its criteria opens it").toBe(true));
		expect(
			longer.shadowRoot
				?.querySelector(targetSelector(SHU_TARGETS["unification-criterion"](addressed)))
				?.querySelector(".stated-entry")
				?.hasAttribute("data-selected"),
		).toBe(true);
	});

	it("states the waypoints' tally in their section's label, each proof behind its own disclosure and each Ensure named by its waypoint", async () => {
		const wp = (outcome: string, verdict: typeof VERDICT.proved | typeof VERDICT.unknown) => ({
			outcome,
			description: `the ${outcome}`,
			...(verdict === VERDICT.proved ? { verdict } : { verdict, cause: `${outcome} doesn't hold` }),
			method: ENSURE_METHOD,
			args: {},
			paramSlots: [],
			proofStatements: [`${outcome} holds`],
			wayfareStatements: [],
			source: { path: "acts.feature.ts" },
			isBackground: false,
			usedBy: [],
			establishedBy: [],
			standingQuery: null,
			evaluatedBy: null,
			readRefusal: null,
		});
		handle.answers(() => ({}));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [wp("report", VERDICT.proved), wp("deliver", VERDICT.unknown)] });
		document.body.appendChild(panel);
		await applied(panel);
		const root = panel.shadowRoot;
		const list = root?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-facet"](TEST_CASE_KIND.waypoint))}`);
		expect(list?.open, "a section within the bound opens").toBe(true);
		expect(list?.querySelector("summary")?.textContent.trim()).toBe(`Waypoints ∈ ${EARL_TEST_CASE} (2): 1 proved, 1 unknown`);
		const proof = root?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["waypoint-proof"]("deliver"))}`);
		expect(proof?.querySelector("summary")?.textContent.trim()).toBe("Proof (1)");
		expect(proof?.textContent).toContain("deliver holds");
		expect(root?.querySelector(targetSelector(SHU_TARGETS["waypoint-run"]("deliver")))?.getAttribute("aria-label")).toBe(ensureRunLabel("deliver"));
	});

	it("links a waypoint's standing query and the derivation of its last evaluation, states why a proof that isn't a read isn't watched, and selects a waypoint through the address", async () => {
		handle.answers(() => ({}));
		const panel = await offeredPanel({ waypoints: [wp("watched", true), wp("written", false)] });
		const root = panel.shadowRoot;
		const link = root?.querySelector(targetSelector(SHU_TARGETS["waypoint-standing-query"]("watched")));
		expect(link?.getAttribute("linkTarget"), "the standing query's record, which the page's graph marks as its current subject").toBe(
			JSON.stringify({ persistedAs: STANDING_QUERY_LABEL, id: "watched-query" }),
		);
		expect(
			root?.querySelector(`${targetSelector(SHU_TARGETS.waypoint("watched"))} ${targetSelector(SHU_TARGETS.why)}`),
			"the control that opens the evaluation's derivation",
		).toBeTruthy();
		expect(entryPart(root, targetSelector(SHU_TARGETS.waypoint("watched")), "said")).toContain(`${FEATURES_SAID.establishedBy} /features/establishes.feature.ts`);
		for (const id of ["/features/establishes.feature.ts", "/features/uses.feature.ts"]) {
			const feature = root?.querySelector(`${targetSelector(SHU_TARGETS.waypoint("watched"))} ${targetSelector(SHU_TARGETS["waypoint-feature"](id))}`);
			expect(feature?.getAttribute("linkTarget"), `the record of ${id}`).toBe(JSON.stringify({ persistedAs: FEATURE_WAYPOINTS_LABEL, id }));
		}
		expect(root?.querySelector(targetSelector(SHU_TARGETS["waypoint-unwatched"]("written")))?.textContent).toBe(`not watched: ${causeSaid(UNREAD)}`);
		root?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["waypoint-select"]("watched")))?.click();
		await applied(panel);
		expect(route()[UNIFICATION_PARAM.WAYPOINT], "the address names the selected waypoint, which the domain chain lights").toBe("watched");
		expect(root?.querySelector(targetSelector(SHU_TARGETS.waypoint("watched")))?.hasAttribute("data-selected")).toBe(true);
	});

	it("reads the unification again as a record it states is written, so a page that isn't sent the end of a private step follows the public records the step writes", async () => {
		let snapshotCalls = 0;
		handle.answers((method) => {
			if (method === RPC_METHOD.SHOW_UNIFICATION) snapshotCalls++;
			return snapshot({ waypoints: [wp("watched", true)], requirementClasses: [REQUIREMENT_TYPE] });
		});
		declareRegistry(stepsShown([UNIFICATION_STEP]));
		const stream = handle.eventStream;
		const writeOf = (namedGraph: string) =>
			stream.emit(
				quadObservation(`unit-${namedGraph}`, 1, [{ subject: "r-1", predicate: "name", object: "x", namedGraph, timestamp: 1, accessLevel: Access.public }]) as unknown as TEvent,
			);
		const panel = document.body.appendChild(new ShuUnification());
		await vi.waitFor(() => expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.waypoint("watched")), "said")).toBeTruthy());
		expect(snapshotCalls, "the read as the panel mounts").toBe(1);
		writeOf("Unrelated");
		for (const [read, type] of [REQUIREMENT_TYPE, EARL_LABEL.assertion, STANDING_QUERY_LABEL].entries()) {
			writeOf(type);
			await vi.waitFor(() => expect(snapshotCalls, `the read after a write of ${type}, and none after a write of a type it doesn't state`).toBe(read + 2));
		}
		stream.disconnect();
		stream.reconnect();
		await vi.waitFor(() => expect(snapshotCalls, "the read as the stream opens again, since the page wasn't sent what happened between").toBe(5));
	});

	it("a burst of step ends coalesces to ONE snapshot refetch (without a spurious-RPC flood)", async () => {
		// A new subscriber is replayed the whole history, one step end per past step. Refetching per step end is an RPC flood;
		// the panel starts one timer per coalesce window (REFRESH_COALESCE_MS) and the burst rides it, exactly one read.
		handle.teardown();
		const time = movedPageClock();
		handle = setupShuTest();
		let snapshotCalls = 0;
		handle.answers((method) => {
			if (method === RPC_METHOD.SHOW_UNIFICATION) snapshotCalls++;
			return snapshot({ waypoints: [] });
		});
		declareRegistry(stepsShown([UNIFICATION_STEP]));
		const stream = handle.eventStream;
		document.body.appendChild(new ShuUnification()); // subscribes via subscribeBatchedEvents
		await time.idle();
		snapshotCalls = 0; // the read as the panel mounts isn't the burst's
		for (let i = 0; i < 30; i++) stream.emit({ id: `0.${i}`, kind: "lifecycle", type: "step", stage: "end" } as unknown as TEvent); // the whole history, one per past step
		await time.idle();
		expect(snapshotCalls).toBe(1);
	});

	it("keeps each term's node through a new unification, moves a term with its key, and keeps the open goal open where a goal joins before it", async () => {
		const [first, second] = [unknownGoal("first"), unknownGoal("second")];
		const panel = await offeredPanel({ goals: [first, second], waypoints: [wp("reached", true)] });
		const card = (domain: string) => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.goal(domain)));
		await openGoal(panel, "second");
		const [heldFirst, heldSecond] = [card("first"), card("second")];
		expect(heldSecond?.hasAttribute("data-selected")).toBe(true);
		panel.products = snapshot({ goals: [unknownGoal("joined"), first, second], waypoints: [wp("reached", true)] });
		await applied(panel);
		expect(card("first"), "a goal a new unification leaves as it was keeps its node").toBe(heldFirst);
		expect(card("second"), "the open goal keeps its node behind the goal that joined").toBe(heldSecond);
		expect(card("second")?.hasAttribute("data-selected"), "the open goal stays open").toBe(true);
		expect(card("joined")?.hasAttribute("data-selected"), "the goal that joined at the open goal's place isn't open").toBe(false);
	});

	it("keeps the open waypoint marked on its own entry where a waypoint joins before it", async () => {
		const panel = await offeredPanel({ waypoints: [wp("first", true), wp("reached", true)] });
		const entry = (outcome: string) => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.waypoint(outcome)));
		panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["waypoint-select"]("reached")))?.click();
		await applied(panel);
		const held = entry("reached");
		expect(held?.hasAttribute("data-selected")).toBe(true);
		panel.products = snapshot({ waypoints: [wp("joined", true), wp("first", true), wp("reached", true)] });
		await applied(panel);
		expect(entry("reached"), "the open waypoint keeps its node").toBe(held);
		expect(entry("reached")?.hasAttribute("data-selected"), "and its mark").toBe(true);
		expect(entry("joined")?.hasAttribute("data-selected"), "the waypoint that joined isn't marked").toBe(false);
	});

	it("keeps a watched statement's node where a statement joins before it, and a requirement's node where a read leaves it as it was", async () => {
		const door = {
			standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "door" },
			name: "the door",
			statement: "variable door is set",
			evaluatedBy: null,
			verdict: null,
			cause: null,
		};
		const lamp = { ...door, standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "lamp" }, name: "the lamp" };
		const row = (verdict: (typeof VERDICT)[keyof typeof VERDICT]) => ({
			persistedAs: "Action",
			id: "hang",
			name: "Hang",
			...NO_RELATIONS,
			tests: [watchedTestCase("door")],
			verdict,
			stale: false,
		});
		const panel = await offeredPanel({ watched: [door] }, { requirements: [row(VERDICT.unknown)], tests: [] });
		const card = (id: string) => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.watched(id)));
		const requirement = () => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["unification-criterion"](recordCriterionAddress(row(VERDICT.unknown)))));
		const [held, heldRow] = [card("door"), requirement()];
		panel.products = snapshot({ watched: [lamp, door] }, { requirements: [row(VERDICT.unknown)], tests: [] });
		await applied(panel);
		expect(card("door"), "the watched statement keeps its node behind the one that joined").toBe(held);
		expect(requirement(), "a requirement a read leaves as it was keeps its node").toBe(heldRow);
		panel.products = snapshot({ watched: [lamp, door] }, { requirements: [row(VERDICT.proved)], tests: [] });
		await applied(panel);
		expect(requirement()?.querySelector(".stated-entry")?.getAttribute("data-state"), "and states its new verdict").toBe(VERDICT.proved);
	});

	it("opens the proof scene as the view's graph, and heads the view with each built-in scene that draws its criteria's types where more than one does", async () => {
		const row = { persistedAs: "Action", id: "mix", name: "Mix", ...NO_RELATIONS, verdict: VERDICT.unknown, stale: false };
		declareSpec({ types: ["Action", "TestCase"] });
		const undrawn = await offeredPanel({}, { requirements: [row], tests: [] });
		expect(undrawn.graphShown(), "no graph where no type conforms to a record, since the page offers no proof scene").toBeUndefined();
		undrawn.remove();
		declareSpec({ types: ["Action", "TestCase"], rels: { Action: { conformsTo: "conformsTo" } }, edgeRanges: { Action: { conformsTo: ["TestCase"] } } });
		const single = await offeredPanel({}, { requirements: [row], tests: [] });
		expect(single.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.proof))), "one scene is the view's graph, without a bar").toBeNull();
		expect(single.graphShown(), "the view's graph tap action opens the proof scene left to right").toEqual({ scene: BUILT_IN_SCENE.proof, layout: VIEW.lr });
		single.remove();
		declareSpec({
			types: ["Action", "TestCase"],
			rels: { Action: { conformsTo: "conformsTo", requires: "requires" } },
			edgeRanges: { Action: { conformsTo: ["TestCase"], requires: ["Action"] } },
		});
		const panel = await offeredPanel({}, { requirements: [row], tests: [] });
		const control = panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.proof)));
		expect(control?.textContent.trim()).toBe(`${SHU_SYMBOLS.graph.glyph} ${layoutLinkSaid(BUILT_IN_SCENE.proof, VIEW.td)}`);
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.tasksGantt))), "and each other scene that draws them").not.toBeNull();
		const opened = vi.fn();
		document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
		control?.click();
		document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
		expect(opened.mock.calls[0]?.[0].detail.pane.tag).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(opened.mock.calls[0]?.[0].detail.route, "the control opens the graph in the layout's scene").toEqual(graphRoute({ scene: BUILT_IN_SCENE.proof }));
	});

	it("draws an open goal's graph again only where a new unification changes its resolution, and leaves each node where a read returns the same", async () => {
		const reached = (verdict: "unknown" | "proved") => ({
			domain: "report",
			description: "Audit report",
			resolution: {
				verdict,
				goal: "report",
				factIds: [],
				plans: [{ steps: [{ stepperName: "Issue", stepName: "issueReport", gwta: "issue", produces: "report" }], bindings: [] }],
			},
		});
		const panel = await offeredPanel({ goals: [reached("unknown"), unknownGoal("other")] });
		await openGoal(panel, "report");
		const presenter = await mountedPresenter(panel, "goal-graph-report");
		const drawn = presenter.quads;
		panel.products = snapshot({ goals: [reached("unknown"), unknownGoal("other"), unknownGoal("joined")] });
		await applied(panel);
		expect(presenter.quads, "another goal's change doesn't draw this goal's graph again").toBe(drawn);
		panel.products = snapshot({ goals: [reached("proved"), unknownGoal("other"), unknownGoal("joined")] });
		await applied(panel);
		expect(presenter.quads, "a change of the goal's resolution draws its graph again").not.toBe(drawn);
		const held = panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.goal("other")));
		panel.products = snapshot({ goals: [reached("proved"), unknownGoal("other"), unknownGoal("joined")] });
		await applied(panel);
		expect(panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.goal("other"))), "a read that returns the same leaves each node").toBe(held);
	});

	it("reads the unification from the products dispatch returns, beside the markers and pane it adds", async () => {
		const products = { ...snapshot({ goals: [unknownGoal("g")] }), ...dispatchMarkers(DOMAIN_UNIFICATION, SHU_TAG.UNIFICATION) };
		const panel = document.body.appendChild(new ShuUnification());
		panel.products = products;
		await applied(panel);
		expect(goalsSection(panel)).toBeTruthy();
	});

	it("takes the actuality its snapshot names as the actuality the page reads, where a fact's step opens, and refuses one that doesn't name an actuality", () => {
		const panel = document.body.appendChild(new ShuUnification());
		panel.products = snapshot({});
		expect(readingActualityFeature()).toBe(ACTUALITY_FEATURE);
		expect(() => {
			panel.products = { satisfiedDomains: [], forward: [], goals: [] };
		}).toThrow(new RegExp(`${productsMismatchPrefix(SHU_TAG.UNIFICATION)}[\\s\\S]*at actuality`));
	});
});
