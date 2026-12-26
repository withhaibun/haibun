// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { RPC_METHOD, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import type { TStepChoice } from "../../domains/schemas.js";
import { declareFakeGraphPresenter, mountedPresenter } from "../../graph-presenter.test-fake.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { clearStoredFields, providedGraphScope, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { offeredStep, offeredSteps, type TOffered, type TOfferedPlan } from "../../test/unification-fixture.js";
import { PANE_ATTACH } from "../controllers/pane-controller.js";
import { ensureRunLabel } from "../derivations/criterion-runs.js";
import { entryHref } from "../derivations/project-domain-chain.js";
import { refOf } from "../derivations/markdown.js";
import type { DesiredPane } from "../derivations/pane-kinds.js";
import { criterionNodeId } from "../derivations/project-criterion-path.js";
import { factSaid } from "../derivations/record-said.js";
import { ENTRY_RELATION, noStepReturnsSaid } from "../derivations/unification-entries.js";
import { noPathSaid, producedDirectlySaid, RUN_AGAIN_SAID, startPathSaid, waysToReach } from "../derivations/unification-plan.js";
import { VIEW } from "../graph/domains/views.js";
import { pagePreferences } from "../root.js";
import { desiredPaneFor } from "./ref-navigation.js";
import "./shu-column-pane.js";
import { ENTRY_PART, ShuPathColumn } from "./shu-path-column.js";

const ACTUALITY = "1790000000000-1";
const GRAPH_SLOT = "path-graph";
const ENSURE = stepMethodName("Acts", "ensure");
const SHOW_UNIFICATION = { ...stepNames("LogicStepper", "showUnification"), pattern: "show unification", contract: { read: true as const }, readsRecordsAt: Access.public };

const plan = (stepName: string, bindings: TOfferedPlan["bindings"] = []): TOfferedPlan => ({
	steps: [{ stepperName: "Issue", stepName, gwta: `${stepName} now`, produces: "report" }],
	bindings,
});
const goal = (plans: TOfferedPlan[], stated: Partial<TOffered["goals"][number]["resolution"]> = {}): TOffered["goals"][number] => ({
	domain: "report",
	description: "Audit report",
	resolution: { goal: "report", verdict: VERDICT.unknown, factIds: [], plans, ...stated },
});
const waypoint = (outcome: string, paramSlots: string[] = []): TOffered["waypoints"][number] => ({
	outcome,
	description: `the ${outcome}`,
	verdict: VERDICT.unknown,
	cause: "nothing states it",
	method: ENSURE,
	args: { outcome },
	paramSlots,
	proofStatements: [],
	wayfareStatements: [],
	source: { path: "acts.feature.ts" },
	isBackground: false,
	usedBy: [],
	establishedBy: [],
	standingQuery: null,
	evaluatedBy: null,
	readRefusal: null,
});

describe("shu-path-column", () => {
	let handle: TShuTestHandle;
	let served: TOffered;

	beforeEach(() => {
		served = offeredSteps(ACTUALITY);
		handle = setupShuTest({
			dispatch: (method) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown([SHOW_UNIFICATION]);
				return method === RPC_METHOD.SHOW_UNIFICATION ? served : {};
			},
		});
		clearStoredFields(SHU_TAG.PATH_COLUMN);
		declareRegistry(stepsShown([SHOW_UNIFICATION]));
		declareFakeGraphPresenter({ [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [SEQ_PATH_LABEL]);
	});
	afterEach(() => {
		document.body.replaceChildren();
		handle.teardown();
	});

	/** The column as its pane opens it at `at`, once it holds the unification that states `offered`. */
	const opened = (at: string, offered: Partial<TOffered>, within: HTMLElement = document.body): Promise<ShuPathColumn> => {
		served = offeredSteps(ACTUALITY, offered);
		return shown(at, within);
	};
	const shown = async (at: string, within: HTMLElement = document.body): Promise<ShuPathColumn> => {
		const view = within.appendChild(new ShuPathColumn());
		const pane: DesiredPane = { paneType: "path", plan: at };
		if (PANE_ATTACH.path === undefined) throw new Error("the page attaches a path's pane");
		await PANE_ATTACH.path(pane, view);
		await vi.waitUntil(() => view.shadowRoot?.querySelector(".text-part"));
		return view;
	};
	const at = (view: ShuPathColumn, target: string) => view.shadowRoot?.querySelector<HTMLElement>(targetSelector(target));
	const starts = (view: ShuPathColumn) => [...(view.shadowRoot?.querySelectorAll<HTMLButtonElement>(concernSelector({ concern: SHU_CONCERNS["start-path"] })) ?? [])];
	const chosenBy = (act: () => void): TStepChoice[] => {
		const chosen: TStepChoice[] = [];
		const onChoose = (e: Event): void => void chosen.push((e as CustomEvent<TStepChoice>).detail);
		document.addEventListener(SHU_EVENT.STEP_CHOOSE, onChoose);
		act();
		document.removeEventListener(SHU_EVENT.STEP_CHOOSE, onChoose);
		return chosen;
	};

	it("draws a goal's plans from left to right with a card for each, lights the path a reader points at, and starts it", async () => {
		const view = await opened("report", { goals: [goal([plan("issueReport", [{ kind: "argument", domain: "issuer" }]), plan("signReport")])] });
		const presenter = await mountedPresenter(view, GRAPH_SLOT);
		await vi.waitUntil(() => presenter.quads.length > 0);
		expect(providedGraphScope(presenter)).toMatchObject({ persist: GRAPH_SLOT, layout: VIEW.lr });
		expect(view.shadowRoot?.textContent).toContain(waysToReach(2));
		expect([...(view.shadowRoot?.querySelectorAll(".plan-steps li") ?? [])].map((li) => li.textContent.replace(/\s+/g, " "))).toEqual([
			expect.stringContaining("issueReport now"),
			expect.stringContaining("signReport now"),
		]);
		const card = at(view, SHU_TARGETS["path-card"]("report-1"));
		card?.dispatchEvent(new PointerEvent("pointermove"));
		expect(presenter.previewed).toEqual(["step:Issue.signReport", "goal:report"]);
		card?.dispatchEvent(new PointerEvent("pointerleave"));
		expect(presenter.previewed).toBeNull();
		expect(
			starts(view).map((control) => control.textContent.trim()),
			"each path's control names its path",
		).toEqual([startPathSaid(0), startPathSaid(1)]);
		expect(chosenBy(() => starts(view)[1]?.click())).toEqual([{ method: stepMethodName("Issue", "signReport") }]);
		expect(chosenBy(() => presenter.openNode("step:Issue.issueReport"))).toEqual([{ method: stepMethodName("Issue", "issueReport") }]);
	});

	it("draws a path that starts from a record the reader holds, and links the record among the path's inputs", async () => {
		const record = { persistedAs: "issuer", id: "town" };
		const view = await opened("report", { goals: [goal([plan("issueReport", [{ kind: "record", domain: "issuer", record }])])] });
		const presenter = await mountedPresenter(view, GRAPH_SLOT);
		await vi.waitUntil(() => presenter.quads.length > 0);
		at(view, SHU_TARGETS["path-card"]("report-0"))?.dispatchEvent(new PointerEvent("pointermove"));
		expect(presenter.previewed).toEqual(expect.arrayContaining(["record:issuer#issuer:town", "step:Issue.issueReport", "goal:report"]));
		const refs = [...(view.shadowRoot?.querySelectorAll(`.binding-fact ${SHU_TAG.REF}`) ?? [])].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"));
		expect(refs).toContainEqual(record);
	});

	it("ends the preview of a path whose card comes to state another path, and previews that path once the pointer moves", async () => {
		const view = await opened("report", { goals: [goal([plan("issueReport")])] });
		const presenter = await mountedPresenter(view, GRAPH_SLOT);
		const point = (): void => void at(view, SHU_TARGETS["path-card"]("report-0"))?.dispatchEvent(new PointerEvent("pointermove"));
		point();
		expect(presenter.previewed).toContain("step:Issue.issueReport");
		served = offeredSteps(ACTUALITY, { goals: [goal([plan("signReport")])] });
		view.open("report");
		await vi.waitUntil(() => view.shadowRoot?.querySelector(".plan-steps")?.textContent.includes("signReport"));
		expect(presenter.previewed, "the pointer rests on a card of another path").toBeNull();
		point();
		expect(presenter.previewed).toContain("step:Issue.signReport");
	});

	it("links each step of a path to the step as actuality declares it", async () => {
		const view = await opened("report", { goals: [goal([plan("issueReport")])] });
		const ref = view.shadowRoot?.querySelector(`.plan-steps li ${SHU_TAG.REF}`);
		const read = refOf(ref?.getAttribute("kind"), JSON.parse(ref?.getAttribute("linkTarget") ?? "{}"));
		expect(read === undefined ? undefined : desiredPaneFor(read)).toEqual({ paneType: "step", method: stepMethodName("Issue", "issueReport") });
	});

	it("says what a goal lacks that no declared step returns, and draws no graph of the goal alone", async () => {
		const view = await opened("report", { goals: [goal([], { unmet: "no step returns it", unmetChain: ["report"] })] });
		expect(at(view, SHU_TARGETS["path-part"]("reach"))?.textContent).toContain(noStepReturnsSaid("report"));
		expect(at(view, SHU_TARGETS["path-graph"])).toBeNull();
		expect(starts(view)).toEqual([]);
	});

	it("offers to produce a proved goal again beside the facts that prove it", async () => {
		const view = await opened("report", { goals: [goal([plan("issueReport")], { verdict: VERDICT.proved, factIds: [`${ACTUALITY}.1.2`] })] });
		expect(at(view, SHU_TARGETS["path-relation"](ENTRY_RELATION.provedBy))?.textContent).toContain(factSaid(`${ACTUALITY}.1.2`));
		expect(view.shadowRoot?.textContent).toContain(RUN_AGAIN_SAID);
		expect(starts(view)).toHaveLength(1);
	});

	it("plans a path to a waypoint through the step that ensures it, with its arguments, and opens its column from its node", async () => {
		const address = recordCriterionAddress(waypointTestCase("Opened"));
		const view = await opened(address, { waypoints: [waypoint("Opened")] });
		const presenter = await mountedPresenter(view, GRAPH_SLOT);
		await vi.waitUntil(() => presenter.quads.length > 0);
		expect(at(view, SHU_TARGETS["path-card"](`${address}-0`))?.textContent).toContain(ensureRunLabel("Opened"));
		const ensure = { method: ENSURE, args: { outcome: "Opened" } };
		expect(
			chosenBy(() => starts(view)[0]?.click()),
			"the card's control",
		).toEqual([ensure]);
		expect(
			chosenBy(() => presenter.openNode("run:0")),
			"the step's node",
		).toEqual([ensure]);
		const requests = followPaneRequests();
		presenter.openNode(criterionNodeId(address));
		requests.stop();
		expect(requests.requested).toEqual([{ paneType: "path", plan: address }]);
	});

	it("titles the pane that holds it by the name of what its paths lead to, and not by its address", async () => {
		const pane = document.body.appendChild(document.createElement(SHU_TAG.COLUMN_PANE));
		pane.dataset.columnKey = "path:door";
		const titles: unknown[] = [];
		pane.addEventListener(SHU_EVENT.PANE_RELABEL, (e) => titles.push((e as CustomEvent).detail));
		await opened(recordCriterionAddress(waypointTestCase("The door is open")), { waypoints: [waypoint("The door is open")] }, pane);
		await vi.waitUntil(() => titles.length > 0);
		expect(titles).toEqual([{ label: "The door is open" }]);
	});

	it("starts a waypoint that takes arguments through the form of the step that ensures it, which asks for them", async () => {
		const address = recordCriterionAddress(waypointTestCase("Greet {name}"));
		const view = await opened(address, { waypoints: [waypoint("Greet {name}", ["name"])] });
		expect(chosenBy(() => starts(view)[0]?.click())).toEqual([{ method: ENSURE, args: { outcome: "Greet {name}" } }]);
	});

	it("states what an entry relates to under each relation's name and term, each thing as a link to it", async () => {
		const whole = {
			persistedAs: "Action",
			id: "hang",
			name: "Hang the door",
			tests: [waypointTestCase("Opened")],
			targets: [],
			parts: [],
			wholes: [],
			verdict: VERDICT.unknown,
			stale: false,
		};
		served = offeredSteps(ACTUALITY, { waypoints: [waypoint("Opened")] }, { requirements: [whole], tests: [] });
		const view = await shown(recordCriterionAddress(whole));
		const tested = recordCriterionAddress(waypointTestCase("Opened"));
		const link = at(view, SHU_TARGETS["path-relation"](ENTRY_RELATION.tests))?.querySelector(targetSelector(SHU_TARGETS["path-related"](tested)));
		expect([link?.textContent, link?.getAttribute("href")]).toEqual(["Opened", entryHref(tested)]);
		expect(at(view, SHU_TARGETS["path-part"]("states"))?.textContent).toContain(ENTRY_PART.states.none);
	});

	it("plans a path to a record through its type's goal, and names the steps that produce one of a type without a goal", async () => {
		const byType = await opened("report:r1", { goals: [goal([plan("issueReport")])] });
		expect(starts(byType)).toHaveLength(1);
		byType.remove();
		const none = await opened("Other:x", {});
		expect(at(none, SHU_TARGETS["path-unplanned"])?.textContent).toBe(noPathSaid("Other:x"));
		none.remove();
		const produced = at(await opened("Other:x", { forward: [offeredStep("OtherStepper", "make", ["Other"])] }), SHU_TARGETS["path-unplanned"]);
		expect(produced?.textContent).toContain(producedDirectlySaid("Other:x"));
		expect(produced?.querySelector(SHU_TAG.REF)?.textContent).toContain(stepMethodName("OtherStepper", "make"));
	});

	it("gives its graph the whole pane as the graph enters the room its scope names, and takes it back as the graph leaves", async () => {
		const view = await opened("report", { goals: [goal([plan("issueReport")])] });
		const presenter = await mountedPresenter(view, GRAPH_SLOT);
		const room = providedGraphScope(presenter)?.room;
		room?.enter(presenter);
		expect(view.hasAttribute("data-graph-fills")).toBe(true);
		room?.leave(presenter);
		expect(view.hasAttribute("data-graph-fills")).toBe(false);
	});

	it("keeps an input's fields closed as a reader left them, each input apart, in the next column", async () => {
		const field = (factId: string) => ({ fieldName: "issuer", fieldDomain: "issuer-vertex", fieldType: "object", optional: false, kind: "fact" as const, factId });
		const supplied = { fieldName: "subject", fieldDomain: "", fieldType: "string", optional: false, kind: "argument" as const };
		const composite = (fields: (typeof supplied | ReturnType<typeof field>)[]) => ({ kind: "composite" as const, domain: "report", fields });
		const offered = { goals: [goal([plan("issueReport", [composite([field(`${ACTUALITY}.1.1`), supplied]), composite([field(`${ACTUALITY}.1.2`)])])])] };
		const bindings = (view: ShuPathColumn) => [
			...(view.shadowRoot?.querySelectorAll<HTMLDetailsElement>(`details${concernSelector({ concern: SHU_CONCERNS["path-binding"] })}`) ?? []),
		];
		const view = await opened("report", offered);
		const [first] = bindings(view);
		if (first === undefined) throw new Error("the card states no input");
		const types = [...first.querySelectorAll(".composite-fields .field-domain")];
		expect(
			types.map((type) => type.querySelector(SHU_TAG.REF)?.getAttribute("text")),
			"a field's domain links its view; a primitive's type is text",
		).toEqual(["issuer-vertex", undefined]);
		expect(types[1]?.textContent).toContain("string");
		first.open = false;
		first.dispatchEvent(new Event("toggle"));
		await view.updateComplete;
		pagePreferences().flush();
		view.remove();
		expect(bindings(await opened("report", offered)).map(({ open }) => open)).toEqual([false, true]);
	});

	it("draws the graph again only where a read changes the paths", async () => {
		const view = await opened("report", { goals: [goal([plan("issueReport")])] });
		const presenter = await mountedPresenter(view, GRAPH_SLOT);
		await vi.waitUntil(() => presenter.quads.length > 0);
		const drawn = presenter.quads;
		served = offeredSteps(ACTUALITY, {
			goals: [goal([plan("issueReport")]), { ...goal([]), domain: "other", resolution: { goal: "other", verdict: VERDICT.unknown, factIds: [], plans: [] } }],
		});
		view.open("report");
		await view.updateComplete;
		await vi.waitUntil(() => view.summarizeForContext() !== null);
		expect(presenter.quads).toBe(drawn);
		served = offeredSteps(ACTUALITY, { goals: [goal([plan("issueReport"), plan("signReport")])] });
		view.open("report");
		await vi.waitUntil(() => presenter.quads !== drawn);
		expect(presenter.quads.some(({ subject }) => subject === "step:Issue.signReport")).toBe(true);
	});
});
