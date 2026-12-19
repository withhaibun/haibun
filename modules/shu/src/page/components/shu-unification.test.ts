// @vitest-environment jsdom
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { TASK_STATE } from "@haibun/core/lib/records/domains/task-state.js";
import { TASK_STATE_MARKS } from "../derivations/status-mark.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
	ALREADY_ASSERTED,
	ShuUnification,
	NOT_EVALUATED_YET,
	RUN_AGAIN_SAID,
	conformsToTests,
	ensureRunLabel,
	establishedByLine,
	chainNodesSaid,
	waysToReach,
} from "./shu-unification.js";
import { projectDomainChain } from "../derivations/project-domain-chain.js";
import { conformingRecordsLabel } from "./task-states-mark.js";
import { productsMismatchPrefix } from "./shu-element.js";
import type { ShuRefusal } from "./shu-refusal.js";
import { unresolvedRefusal } from "../derivations/task-states.js";
import { installConduit, pagePreferences } from "../root.js";
import { clearStoredFields, stepsShown, TestConduit, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { declareRegistry, declareSpec } from "../../test/catalog-fixture.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { VIEW_LABELS } from "../graph/domains/views.js";
import { SCENE_PARAM } from "../derivations/address.js";
import { installCarriedEventStream } from "../root.js";
import { type TEvent } from "../ports.js";
import * as PageHash from "../controllers/hash-controller.js";
import { UNIFICATION_PARAM, SHU_TAG } from "../../domains/elements.js";
import { DOMAIN_UNIFICATION, LINT_FINDING, ShownUnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { dispatchMarkers, offeredStep, offeredSteps, unknownGoal, type TOffered, type TOfferedPlan } from "../../test/unification-fixture.js";
import type { ShuDomainChainView } from "./shu-domain-chain-view.js";
import { RPC_METHOD } from "../../domains/elements.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { declareFakeGraphPresenter, mountedPresenter } from "../../graph-presenter.test-fake.js";
import { presenterIn } from "../controllers/presenter-controller.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { desiredPaneFor } from "./ref-navigation.js";
import { PANE_ATTACH } from "../controllers/pane-controller.js";
import { ShuStepDefinition } from "./shu-step-definition.js";
import { refOf } from "../derivations/markdown.js";
import { providedGraphScope } from "../../test/setup.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { REFUSAL_CAUSE, causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import { requiredActionOf } from "../controllers/registry-controller.js";
import { UNREAD_ISSUE } from "@haibun/core/lib/steps/derivations/read-statement.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { EARL_OUTCOME, type TEarlOutcome, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { CAUSE, causeSaid as featureCauseSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { OPEN_DECLARATION } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { sourceLinkSaid } from "@haibun/core/lib/domains/source-link.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";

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
const snapshot = (offered: Partial<TOffered>): TOffered => offeredSteps(ACTUALITY_FEATURE, offered);

/** A mounted panel once it applied the snapshot `offered` states. */
const offeredPanel = async (offered: Partial<TOffered>): Promise<ShuUnification> => {
	const panel = document.body.appendChild(new ShuUnification());
	panel.products = snapshot(offered);
	await applied(panel);
	return panel;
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

/** The cause a waypoint's entry states where its proof isn't a read. */
const UNREAD = { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNREAD_ISSUE.notRead } as const;
/** A waypoint entry whose proof is `watched` as a standing query, or isn't a read. */
const wp = (outcome: string, watched: boolean) => ({
	outcome,
	description: `the ${outcome}`,
	verdict: VERDICT.proved,
	method: "Acts-ensure",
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

/** Opens the goal `domain`'s entry through its control. */
const openGoal = async (panel: ShuUnification, domain: string): Promise<void> => {
	panel.shadowRoot?.querySelector<HTMLButtonElement>(`button${targetSelector(SHU_TARGETS["goal-toggle"](domain))}`)?.click();
	await applied(panel);
};

describe("shu-unification", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		document.body.innerHTML = "";
		handle = setupShuTest();
		clearStoredFields(SHU_TAG.UNIFICATION);
		provideLayout();
		// The view hash holds the deep link, which is module state: clear it the way the app does, or one test's
		// open goal is the next one's starting point.
		PageHash.mergeHashParams({ [UNIFICATION_PARAM.GOAL]: undefined, [UNIFICATION_PARAM.WAYPOINT]: undefined }, PageHash.HASH_WRITE.replacement);
		if (!customElements.get("shu-spinner")) {
			class FakeSpinner extends HTMLElement {}
			customElements.define("shu-spinner", FakeSpinner);
		}
		declareFakeGraphPresenter({}, []);
	});

	afterEach(() => handle.teardown());

	it("renders the goals section when products are assigned", async () => {
		const panel = await offeredPanel({
			forward: [offeredStep("X", "y", ["g"])],
			goals: [{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: ["fact-1"], plans: [] } }],
		});
		const root = panel.shadowRoot;
		expect(root?.querySelector(targetSelector(SHU_TARGETS["unification-goals"]))?.querySelector("summary")?.textContent).toBe("Goals (1): 1 proved");
		await openGoal(panel, "g");
		expect(root?.querySelector(targetSelector(SHU_TARGETS["goal-facts"]("g")))?.textContent).toContain("fact-1");
		expect(root?.querySelector("shu-spinner")).toBeNull();
	});

	it("renders a goal's description as its domain's declaration before the page reads actuality's steps", async () => {
		const panel = await offeredPanel({ goals: [{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: [], plans: [] } }] });
		const root = panel.shadowRoot;
		expect(entryPart(root, targetSelector(SHU_TARGETS.goal("g")), "said")).toBe("Goal g");
		expect(root?.querySelector(SHU_TAG.MARKDOWN)).toBeNull();
	});

	it("holds the domain chain while its section is open, gives it the unification it reads, and states how many nodes it draws", async () => {
		const offered = snapshot({ forward: [offeredStep("X", "y", ["g"])], goals: [unknownGoal("g")], findings: [{ kind: LINT_FINDING.UNREACHABLE_DOMAIN, domain: "dead" }] });
		expect(projectDomainChain(ShownUnificationSchema.parse(offered)).nodes.length, "the chain draws the goal").toBeGreaterThan(0);
		const panel = document.body.appendChild(new ShuUnification());
		panel.products = offered;
		await applied(panel);
		const section = panel.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["unification-chain"]));
		expect(section?.querySelector("summary")?.textContent).toBe(`Domain chain: ${chainNodesSaid(projectDomainChain(ShownUnificationSchema.parse(offered)).nodes.length)}`);
		expect(panel.querySelector(SHU_TAG.DOMAIN_CHAIN_VIEW), "the chain isn't held while its section is closed").toBeNull();
		if (!section) throw new Error("the panel doesn't show the chain's section");
		section.open = true;
		section.dispatchEvent(new Event("toggle"));
		await applied(panel);
		const chain = panel.querySelector<ShuDomainChainView>(SHU_TAG.DOMAIN_CHAIN_VIEW);
		expect(chain?.products, "the chain draws the unification the panel read").toEqual(offered);
		pagePreferences().flush();
		panel.remove();
		const reopened = await offeredPanel(offered);
		expect(reopened.querySelector<ShuDomainChainView>(SHU_TAG.DOMAIN_CHAIN_VIEW)?.products, "the stored open section mounts its chain again").toEqual(offered);
		const reopenedSection = reopened.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["unification-chain"]));
		if (!reopenedSection) throw new Error("the reopened panel doesn't show the chain's section");
		reopenedSection.open = false;
		reopenedSection.dispatchEvent(new Event("toggle"));
		await applied(reopened);
		expect(reopened.querySelector(SHU_TAG.DOMAIN_CHAIN_VIEW)).toBeNull();
	});

	it("renders a proved goal with every fact that proves it", async () => {
		const panel = await offeredPanel({
			goals: [{ domain: "session", description: "Session", resolution: { verdict: "proved", goal: "session", factIds: ["s-1", "s-2", "s-3"], plans: [] } }],
		});
		await openGoal(panel, "session");
		const facts = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["goal-facts"]("session")))?.textContent ?? "";
		expect(facts).toContain(`${ALREADY_ASSERTED}s-1`);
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
		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
		expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.goal("report")), "detail")).toContain(waysToReach(2));
		const stepLabels = Array.from(panel.shadowRoot?.querySelectorAll(".plan-steps li") ?? []).map((li) => li.textContent);
		expect(stepLabels.some((t) => t.includes("issue report"))).toBe(true);
		expect(stepLabels.some((t) => t.includes("issue a report"))).toBe(true);
		expect(panel.shadowRoot?.querySelectorAll(".start-path").length).toBe(2);
	});

	it("links each plan step to the step as actuality declares it, which its pane opens", async () => {
		const ISSUE = { method: "Issue-issueReport", stepperName: "Issue", stepName: "issueReport", pattern: "issue report" };
		handle.teardown();
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? stepsShown([ISSUE]) : undefined) });
		const plan: TOfferedPlan = { steps: [{ stepperName: ISSUE.stepperName, stepName: ISSUE.stepName, gwta: ISSUE.pattern, produces: "report" }], bindings: [] };
		const panel = await offeredPanel({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [plan] } }],
		});
		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
		const ref = panel.shadowRoot?.querySelector(".plan-steps li shu-ref");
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
		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
		const startBtn = panel.shadowRoot?.querySelector(".start-path") as HTMLButtonElement;
		startBtn.click();
		const last = received[received.length - 1];
		expect(last?.method).toBe("Issue-issueReport");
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
		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
		const presenter = await mountedPresenter(panel, "goal-graph-report");
		expect(panel.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["goal-graph"]("report"))} slot[name="goal-graph-report"]`), "shown through the goal's slot").toBeTruthy();
		expect(providedGraphScope(presenter)?.persist, "the scope the host provides its presenter").toBe("goal-graph");
		const step = "step:Issue.issueReport";
		expect(
			presenter.quads.some((q) => q.subject === step && typeof q.objectType === "string"),
			"the path's step and its edges",
		).toBe(true);

		const card = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-card"]("0-0"))) as HTMLElement;
		card.dispatchEvent(new MouseEvent("mouseenter"));
		expect(presenter.previewed).toContain(step);
		card.dispatchEvent(new MouseEvent("mouseleave"));
		expect(presenter.previewed).toBeNull();

		const chosen: string[] = [];
		const onChoose = (e: Event): void => {
			chosen.push((e as CustomEvent<{ method: string }>).detail.method);
		};
		document.addEventListener("step-choose", onChoose);
		presenter.openNode(step);
		document.removeEventListener("step-choose", onChoose);
		expect(chosen).toEqual(["Issue-issueReport"]);

		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
		expect(presenterIn(panel, "goal-graph-report"), "a closed goal's graph goes with it").toBeUndefined();
	});

	it("keeps a section the reader closed closed through a new unification snapshot", async () => {
		const panel = await offeredPanel({ goals: [{ domain: "g", description: "Goal g", resolution: { verdict: "proved", goal: "g", factIds: ["fact-x"], plans: [] } }] });
		const goals = () => panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-goals"])}`);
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
		expect(goals()?.querySelector("summary")?.textContent).toBe("Goals (2): 2 proved");
	});

	it("keeps composite bindings distinct and restores a closed binding after remounting", async () => {
		const compositePlan: TOfferedPlan = {
			steps: [{ stepperName: "Report", stepName: "issue", produces: "report" }],
			bindings: [
				{
					kind: "composite",
					domain: "report",
					fields: [
						{ fieldName: "issuer", fieldDomain: "issuer-vertex", fieldType: "object", optional: false, kind: "fact", factId: "fact-1" },
						{ fieldName: "subject", fieldDomain: "", fieldType: "string", optional: false, kind: "argument" },
					],
				},
				{
					kind: "composite",
					domain: "report",
					fields: [{ fieldName: "issuer", fieldDomain: "issuer-vertex", fieldType: "object", optional: false, kind: "fact", factId: "fact-2" }],
				},
			],
		};
		const panel = await offeredPanel({
			goals: [{ domain: "report", description: "Audit report", resolution: { verdict: "unknown", goal: "report", factIds: [], plans: [compositePlan] } }],
		});
		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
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
						factIds: ["fact-1"],
						plans: [{ steps: [{ stepperName: "Issue", stepName: "issuePermit", gwta: "issue", produces: "report" }], bindings: [{ kind: "argument", domain: "issuer" }] }],
					},
				},
			],
		});
		await openGoal(panel, "permit");
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["goal-facts"]("permit")))?.textContent).toContain("fact-1");
		expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.goal("permit")), "detail")).toContain(RUN_AGAIN_SAID);
		expect(panel.shadowRoot?.querySelectorAll(".start-path").length).toBe(1);
	});

	it("lists the unification's lint findings in their section, each step, domain and declaration a link to its view", async () => {
		const source = { package: "@haibun/example", path: "features/a.feature.ts", line: 3, href: "https://example.org/features/a.feature.ts#L3" };
		const panel = await offeredPanel({
			findings: [
				{ kind: LINT_FINDING.UNSUPPLIED_STEP, stepperName: "S", stepName: "s", inputDomain: "order" },
				{ kind: LINT_FINDING.UNREACHABLE_DOMAIN, domain: "dead" },
				{ kind: LINT_FINDING.UNUSED_WAYPOINT, waypoint: "Made", remedy: { do: OPEN_DECLARATION, source } },
			],
		});
		const section = panel.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["unification-findings"]));
		expect(section?.querySelector("summary")?.textContent).toBe("Findings (3)");
		const refs = [...(section?.querySelectorAll(`${targetSelector(SHU_TARGETS["unification-finding"])} shu-ref`) ?? [])].map((ref) => [
			ref.getAttribute("kind"),
			JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
		]);
		expect(refs).toEqual([
			["step", { method: "S-s" }],
			[REF_DENOTES.type, { domain: "order" }],
			[REF_DENOTES.type, { domain: "dead" }],
		]);
		const link = section?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["unification-declaration"]));
		expect([link?.href, link?.textContent]).toEqual([source.href, sourceLinkSaid(source)]);
	});

	it("lists each feature of the suite's runs once, as its latest run left it, with its verdict, its cause and the records that conform to its test", async () => {
		const config = "file:///suite/tests/config.json";
		const run = (at: string, outcome: TEarlOutcome) => ({ config, path: "/features/a.feature", name: "a", outcome, at, cause: { kind: CAUSE.requested } });
		const row = { persistedAs: "Action", id: "ship", states: [TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [] };
		const test = featureTestId(config, "/features/a.feature");
		const panel = await offeredPanel({
			suite: { configs: [config], features: [run("2026-12-06T00:00:00.000Z", EARL_OUTCOME.failed), run("2026-12-07T00:00:00.000Z", EARL_OUTCOME.passed)], waypoints: [] },
			tasks: [row],
			conformedBy: { [test]: [{ persistedAs: row.persistedAs, id: row.id }] },
		});
		const section = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-features"]));
		expect(section?.querySelector("summary")?.textContent, "a feature's runs are one test case").toBe("Features (1): 1 proved");
		expect(section?.querySelector(targetSelector(SHU_TARGETS["unification-feature-state"](test)))?.textContent).toContain(VERDICT.proved);
		expect(entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS["unification-feature"](test)), "said")).toContain(
			`${EARL_OUTCOME.passed}, ${featureCauseSaid({ kind: CAUSE.requested })}`,
		);
		const list = section?.querySelector(targetSelector(SHU_TARGETS["conformed-by"](test)));
		expect(list?.getAttribute("aria-label")).toBe(conformingRecordsLabel("/features/a.feature"));
		expect([...(list?.querySelectorAll("shu-ref") ?? [])].map((ref) => ref.getAttribute("linkTarget"))).toEqual([JSON.stringify({ persistedAs: row.persistedAs, id: row.id })]);
	});

	it("must NOT show 'Loading unification…' forever when mounted without products (regression: reload-without-fetch hangs)", async () => {
		const panel = document.body.appendChild(new ShuUnification());
		// The panel's read ends on a later task than its mount.
		await new Promise((resolve) => setTimeout(resolve, 0));
		await applied(panel);
		// Either the actionable empty-state appears, or the panel rendered goals/waypoints lists. The forbidden outcome is only a spinner without a path forward.
		const emptyState = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-empty"]));
		const goalsList = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-goals"]));
		const waypointsList = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-waypoints"]));
		const refusal = panel.shadowRoot?.querySelector("shu-refusal");
		expect(!!emptyState || !!goalsList || !!waypointsList || !!refusal).toBe(true);
	});

	it("waypoints carried by `show unification` products render the waypoint section: the ONE verb brings the whole snapshot", async () => {
		const wp = {
			outcome: "deliver-report",
			description: "Deliver the report",
			verdict: VERDICT.unknown,
			cause: "the waypoint states a wayfare alone, so its verdict is read where it runs",
			method: "Acts-ensure",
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
		installConduit(new TestConduit(async () => ({})));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [wp] });
		document.body.appendChild(panel);
		await applied(panel);
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-waypoints"]))).toBeTruthy();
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
			method: "WayfareStepper-ensure",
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
		installConduit(new TestConduit(async () => ({})));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [rule] });
		document.body.appendChild(panel);
		await applied(panel);
		const card = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS.waypoint(rule.outcome)));
		const caller = card?.querySelector("shu-step-caller");
		expect([caller?.getAttribute("step"), caller?.getAttribute("params")]).toEqual([rule.method, JSON.stringify(rule.args)]);
		expect(card?.querySelector(targetSelector(SHU_TARGETS["waypoint-unwatched"](rule.outcome)))).toBeNull();
		expect(card?.querySelector(targetSelector(SHU_TARGETS["waypoint-state"](rule.outcome)))).toBeNull();
		expect(card?.querySelector(targetSelector(SHU_TARGETS["waypoint-run"](rule.outcome)))).toBeNull();
	});

	it("states once the action the page lacks to ensure a waypoint, with its request remedy, and draws no form for a rule the page may not call", async () => {
		const ENSURE = {
			method: "WayfareStepper-ensure",
			stepperName: "WayfareStepper",
			stepName: "ensure",
			pattern: "ensure {outcome}",
			paramDomains: { outcome: "statement" },
			callable: false,
		};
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
		expect(panel.shadowRoot?.querySelectorAll("shu-step-caller").length, "no rule draws a form").toBe(0);
		const refusals = [...(panel.shadowRoot?.querySelectorAll<Element & { refusal?: unknown }>("shu-refusal") ?? [])];
		const action = requiredActionOf(ENSURE.method);
		expect(refusals.map(({ refusal }) => refusal)).toMatchObject([{ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action ?? "") }]);
	});

	it("lists each watched statement by its name with its line, its verdict and its standing query, and the records that conform to its test", async () => {
		const query = { persistedAs: STANDING_QUERY_LABEL, id: "q1" };
		const watched = [
			{ standingQuery: query, name: "the door", statement: 'variable door is "open"', evaluatedBy: "1790000000000-1.1.2", verdict: VERDICT.refuted, cause: "door is shut" },
			{ standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "q2" }, name: "the lamp", statement: "variable lamp is set", evaluatedBy: null, verdict: null, cause: null },
		];
		const task = { persistedAs: "Action", id: "hang", states: [TASK_STATE.open], prerequisites: [], waitsFor: [], unresolved: [] };
		installConduit(new TestConduit(async () => ({})));
		const panel = await offeredPanel({ watched, tasks: [task], conformedBy: { [watchedTestCase(query.id).id]: [{ persistedAs: task.persistedAs, id: task.id }] } });
		const cards = watched.map(({ standingQuery }) => panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS.watched(standingQuery.id))));
		expect(watched.map(({ standingQuery }) => entryPart(panel.shadowRoot, targetSelector(SHU_TARGETS.watched(standingQuery.id)), "subject"))).toEqual(
			watched.map(({ name, statement }) => `${name} ${statement}`),
		);
		expect(cards.map((card) => card?.querySelector("code")?.textContent)).toEqual(watched.map(({ statement }) => statement));
		expect(cards[0]?.querySelector(targetSelector(SHU_TARGETS["watched-state"]("q1")))?.textContent, "an evaluated statement states its verdict").toContain(VERDICT.refuted);
		expect(cards[0]?.querySelector(".stated-said")?.textContent).toContain("door is shut");
		expect(cards[1]?.querySelector(targetSelector(SHU_TARGETS["watched-state"]("q2"))), "a statement that hasn't been evaluated states no verdict").toBeNull();
		expect(cards[1]?.textContent).toContain(NOT_EVALUATED_YET);
		const conforming = cards[0]?.querySelector(targetSelector(SHU_TARGETS["conformed-by"](watchedTestCase(query.id).id)));
		expect([...(conforming?.querySelectorAll("shu-ref") ?? [])].map((ref) => ref.getAttribute("linkTarget"))).toEqual([JSON.stringify({ persistedAs: "Action", id: "hang" })]);
		expect(cards[1]?.querySelector(".conformed"), "a test no record conforms to lists none").toBeNull();
	});

	it("lists the tasks first, each once with its states and the tests it conforms to by their names", async () => {
		const query = { persistedAs: STANDING_QUERY_LABEL, id: "q1" };
		const watched = [{ standingQuery: query, name: "the door", statement: 'variable door is "open"', evaluatedBy: null, verdict: null, cause: null }];
		const feature = { config: "file:///suite/config.json", path: "/features/hang.feature", name: "Hang", outcome: "passed" as const, at: "2026-01-01T00:00:00.000Z", cause: null };
		const task = { persistedAs: "Action", id: "hang", states: [TASK_STATE.open, TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [] };
		const address = { persistedAs: task.persistedAs, id: task.id };
		installConduit(new TestConduit(async () => ({})));
		const panel = await offeredPanel({
			watched,
			suite: { configs: [feature.config], features: [feature], waypoints: [] },
			tasks: [task],
			conformedBy: { [watchedTestCase(query.id).id]: [address], [featureTestId(feature.config, feature.path)]: [address] },
		});
		const listed = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-tasks"]));
		const entries = [...(listed?.querySelectorAll(targetSelector(SHU_TARGETS["unification-task"](curieOf({ label: task.persistedAs, id: task.id })))) ?? [])];
		expect(entries, "a task that conforms to two tests is listed once").toHaveLength(1);
		expect(entries[0]?.querySelector("shu-ref")?.getAttribute("linkTarget")).toBe(JSON.stringify(address));
		expect(entries[0]?.textContent).toContain(TASK_STATE.verified);
		expect(entries[0]?.querySelector(".stated-said")?.textContent.replace(/\s+/g, " ").trim()).toBe(conformsToTests("the door, /features/hang.feature"));
		expect(listed?.querySelector("summary")?.textContent).toBe("Tasks (1)");
		const none = await offeredPanel({ watched });
		expect(none.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-tasks"])), "a unification without tasks lists none").toBeNull();
	});

	it("lists the records that conform to a waypoint's test, each as a link to its view with its task states in words beside their mark", async () => {
		const conformedBy = [
			{
				persistedAs: "Action",
				id: "mix",
				states: [TASK_STATE.open, TASK_STATE.blocked],
				prerequisites: [],
				waitsFor: [],
				unresolved: [{ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: "Action", id: "milled" } }],
			},
			{ persistedAs: "Remark", id: "noted", states: [], prerequisites: [], waitsFor: [], unresolved: [] },
		];
		const wp = {
			outcome: "the dough is mixed",
			description: "The dough is mixed",
			verdict: VERDICT.proved,
			method: "Acts-ensure",
			args: {},
			paramSlots: [],
			proofStatements: [],
			wayfareStatements: [],
			source: { path: "acts.feature.ts" },
			isBackground: false,
			usedBy: [],
			establishedBy: [],
			standingQuery: null,
			evaluatedBy: null,
			readRefusal: null,
		};
		const test = waypointTestCase(wp.outcome).id;
		installConduit(new TestConduit(async () => ({})));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [wp], tasks: conformedBy, conformedBy: { [test]: conformedBy.map(({ persistedAs, id }) => ({ persistedAs, id })) } });
		document.body.appendChild(panel);
		await applied(panel);
		const list = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["conformed-by"](test)));
		expect(list?.getAttribute("aria-label")).toBe(conformingRecordsLabel("the dough is mixed"));
		const items = [...(list?.querySelectorAll("li") ?? [])];
		expect(items.map((li) => li.querySelector("shu-ref")?.getAttribute("linkTarget"))).toEqual(conformedBy.map(({ persistedAs, id }) => JSON.stringify({ persistedAs, id })));
		expect(items.map((li) => li.querySelector(".task-states")?.textContent.trim() ?? "")).toEqual([`${TASK_STATE_MARKS.blocked.icon} open, blocked`, ""]);
		const refusals = items.map((li) => [...li.querySelectorAll("shu-refusal")].map((element) => (element as ShuRefusal).refusal));
		expect(refusals, "a prerequisite the store doesn't hold is shown as the refusal that names it, with the remedy that opens its type's records").toEqual([
			[unresolvedRefusal({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: "Action", id: "milled" } })],
			[],
		]);
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.proof))), "no layout is linked where the page's types state none").toBeNull();
	});

	it("links, beneath the records that conform to a test, each layout of the graph that draws their types, which opens the graph in that layout's scene", async () => {
		declareSpec({ types: ["Action", "TestCase"], rels: { Action: { conformsTo: "conformsTo" } }, edgeRanges: { Action: { conformsTo: ["TestCase"] } } });
		const mix = { persistedAs: "Action", id: "mix", states: [TASK_STATE.open], prerequisites: [], waitsFor: [], unresolved: [] };
		const test = watchedTestCase("q1").id;
		const watched = [
			{ standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "q1" }, name: "the door", statement: 'variable opened is "yes"', evaluatedBy: null, verdict: null, cause: null },
		];
		const panel = await offeredPanel({ watched, tasks: [mix], conformedBy: { [test]: [{ persistedAs: mix.persistedAs, id: mix.id }] } });
		const link = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.proof)));
		expect(link?.textContent.trim()).toBe(VIEW_LABELS.td);
		expect(link?.getAttribute("href")).toContain(`${SCENE_PARAM}=${BUILT_IN_SCENE.proof}`);
	});

	it("states the waypoints' tally in their section's label, holds their list one activation away, each proof behind its own disclosure and each Ensure named by its waypoint", async () => {
		const wp = (outcome: string, verdict: typeof VERDICT.proved | typeof VERDICT.unknown) => ({
			outcome,
			description: `the ${outcome}`,
			...(verdict === VERDICT.proved ? { verdict } : { verdict, cause: `${outcome} doesn't hold` }),
			method: "Acts-ensure",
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
		installConduit(new TestConduit(async () => ({})));
		const panel = new ShuUnification();
		panel.products = snapshot({ waypoints: [wp("report", VERDICT.proved), wp("deliver", VERDICT.unknown)] });
		document.body.appendChild(panel);
		await applied(panel);
		const root = panel.shadowRoot;
		const list = root?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-waypoints"])}`);
		expect(list?.open, "the list is one activation away").toBe(false);
		expect(list?.querySelector("summary")?.textContent.trim()).toBe("Waypoints (2): 1 proved, 1 unknown");
		const proof = root?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["waypoint-proof"]("deliver"))}`);
		expect(proof?.querySelector("summary")?.textContent.trim()).toBe("Proof (1)");
		expect(proof?.textContent).toContain("deliver holds");
		expect(root?.querySelector(targetSelector(SHU_TARGETS["waypoint-run"]("deliver")))?.getAttribute("aria-label")).toBe(ensureRunLabel("deliver"));
	});

	it("links a waypoint's standing query and the derivation of its last evaluation, states why a proof that isn't a read isn't watched, and selects a waypoint through the address", async () => {
		installConduit(new TestConduit(async () => ({})));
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
		expect(entryPart(root, targetSelector(SHU_TARGETS.waypoint("watched")), "said")).toContain(establishedByLine("/features/establishes.feature.ts"));
		expect(root?.querySelector(targetSelector(SHU_TARGETS["waypoint-unwatched"]("written")))?.textContent).toBe(`not watched: ${causeSaid(UNREAD)}`);
		root?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["waypoint-select"]("watched")))?.click();
		await applied(panel);
		expect(PageHash.hashParam(UNIFICATION_PARAM.WAYPOINT), "the address names the selected waypoint, which the domain chain lights").toBe("watched");
		expect(root?.querySelector(targetSelector(SHU_TARGETS.waypoint("watched")))?.hasAttribute("data-selected")).toBe(true);
	});

	it("reads the unification again after the store announces the verdict of a standing query an entry links, which a step's end doesn't carry", async () => {
		let snapshotCalls = 0;
		installConduit(
			new TestConduit((method: string) => {
				if (method === RPC_METHOD.SHOW_UNIFICATION) snapshotCalls++;
				return snapshot({ waypoints: [wp("watched", true)] });
			}),
		);
		declareRegistry(stepsShown([UNIFICATION_STEP]));
		const stream = installCarriedEventStream();
		document.body.appendChild(new ShuUnification());
		await vi.waitFor(() => expect(snapshotCalls, "the read as the panel mounts").toBe(1));
		stream.emit(
			quadObservation("unit-sq", 1, [
				{ subject: "watched-query", predicate: "verdict", object: VERDICT.refuted, namedGraph: STANDING_QUERY_LABEL, timestamp: 1, accessLevel: Access.private },
			]) as unknown as TEvent,
		);
		await vi.waitFor(() => expect(snapshotCalls, "the read after the standing query's announcement").toBe(2));
	});

	it("a burst of step ends coalesces to ONE snapshot refetch (without a spurious-RPC flood)", async () => {
		// A new subscriber is replayed the whole history, one step end per past step. Refetching per step end is an RPC flood;
		// the panel starts one timer per coalesce window (REFRESH_COALESCE_MS) and the burst rides it, exactly one read.
		let snapshotCalls = 0;
		installConduit(
			new TestConduit((method: string) => {
				if (method === RPC_METHOD.SHOW_UNIFICATION) snapshotCalls++;
				return snapshot({ waypoints: [] });
			}),
		);
		declareRegistry(stepsShown([UNIFICATION_STEP]));
		const stream = installCarriedEventStream();
		document.body.appendChild(new ShuUnification()); // subscribes via subscribeBatchedEvents
		await new Promise((r) => setTimeout(r, 40)); // let the mount-time fetchInitial settle, then measure ONLY the burst
		snapshotCalls = 0;
		for (let i = 0; i < 30; i++) stream.emit({ id: `0.${i}`, kind: "lifecycle", type: "step", stage: "end" } as unknown as TEvent); // the whole history, one per past step
		await new Promise((r) => requestAnimationFrame(() => r(undefined))); // drain the rAF batch
		await new Promise((r) => setTimeout(r, 500)); // ride out the coalesce window; the single refetch fires within it
		expect(snapshotCalls).toBe(1);
	});

	it("keeps each term's node through a new unification, moves a term with its key, and keeps the open goal open where a goal joins before it", async () => {
		const [first, second] = [unknownGoal("first"), unknownGoal("second")];
		const panel = await offeredPanel({ goals: [first, second], waypoints: [wp("reached", true)] });
		const toggle = (domain: string) => panel.shadowRoot?.querySelector<HTMLButtonElement>(`button${targetSelector(SHU_TARGETS["goal-toggle"](domain))}`);
		const card = (domain: string) => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.goal(domain)));
		toggle("second")?.click();
		await applied(panel);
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

	it("keeps a watched statement's node where a statement joins before it, and lists a task under it once its states change", async () => {
		const door = {
			standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "door" },
			name: "the door",
			statement: "variable door is set",
			evaluatedBy: null,
			verdict: null,
			cause: null,
		};
		const lamp = { ...door, standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: "lamp" }, name: "the lamp" };
		const task = (states: (typeof TASK_STATE)[keyof typeof TASK_STATE][]) => ({ persistedAs: "Action", id: "hang", states, prerequisites: [], waitsFor: [], unresolved: [] });
		const conformedBy = { [watchedTestCase("door").id]: [{ persistedAs: "Action", id: "hang" }] };
		const panel = await offeredPanel({ watched: [door], tasks: [task([TASK_STATE.open])], conformedBy });
		const card = (id: string) => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS.watched(id)));
		const held = card("door");
		panel.products = snapshot({ watched: [lamp, door], tasks: [task([TASK_STATE.open, TASK_STATE.blocked])], conformedBy });
		await applied(panel);
		expect(card("door"), "the watched statement keeps its node behind the one that joined").toBe(held);
		expect(card("door")?.querySelector(".task-states")?.textContent, "and states its task's new states").toContain("blocked");
	});

	it("draws an open goal's graph again only where a new unification changes its resolution, and gives the chain the unification it holds where a read returns the same", async () => {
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
		(panel.shadowRoot?.querySelector(`button${targetSelector(SHU_TARGETS["goal-toggle"]("report"))}`) as HTMLButtonElement | null)?.click();
		await applied(panel);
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
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-goals"]))).toBeTruthy();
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
