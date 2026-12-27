// @vitest-environment jsdom
/** What a pane states of the actions its steps require: which the page holds, which it lacks, and which a call in the pane was refused for. */
import "fake-indexeddb/auto";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { lacksActionCallRefused } from "@haibun/core/lib/rpc-wire.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { makeEntityDispatch, setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import ClientCacheStepper from "../../client-cache-stepper.js";
import GraphSourceStepper from "../../graph-source-stepper.js";
import ShuStepper from "../../shu-stepper.js";
import { endPage } from "../adapters/page-held.js";
import { forgetPageAuthority, openPageAuthority } from "../authority/controllers/page-authority-controller.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { NO_STEP_SAID, paneLacksSaid } from "./pane-access.js";
import { refusalTpl } from "./load-renders.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import "./shu-column-pane.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import "./shu-ref-element.js";
import { render } from "lit";

const TASK = "Task";
const FINISH = "TaskStepper-finish";
const FINISHES = ActionSchema.parse("TaskStepper:finish");
const OPENS = ActionSchema.parse("ViewsStepper:open");
const SWEEPS = ActionSchema.parse("TaskStepper:sweep");
/** The steps the page holds that show a task or take one, in the pane of a task. */
const OTHERS = [ActionSchema.parse("GraphStepper:*"), ActionSchema.parse("ResourcesStepper:*"), readAction(Access.private)];

const taskRead = {
	vertex: { "@id": recordIri(TASK, "t1"), "@type": TASK, id: "t1", title: "a task", _links: { finish: { method: FINISH, params: { id: "t1" }, summary: "Finish the task" } } },
	edges: [],
	incomingCount: { total: 0, saturated: false },
	stale: { invalidation: null },
	corrected: { correction: null },
	modelDerived: { verdict: VERDICT.refuted },
	taskStates: { tasks: [] },
};

const shown = (pane: ShuColumnPane, target: string): HTMLElement | null => pane.renderRoot.querySelector<HTMLElement>(targetSelector(target));
const lock = (pane: ShuColumnPane) => shown(pane, SHU_TARGETS["pane-access-lacks"]);
const access = (pane: ShuColumnPane) => shown(pane, SHU_TARGETS["pane-access"]);
const stated = (pane: ShuColumnPane, action: string) => shown(pane, SHU_TARGETS["pane-access-action"](action));
const words = (element: Element | null): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

const newPane = (): ShuColumnPane => document.body.appendChild(document.createElement(SHU_TAG.COLUMN_PANE)) as ShuColumnPane;
/** Draws what the pane's views stated since its last update. */
const drawn = async (pane: ShuColumnPane): Promise<void> => {
	await new Promise((done) => setTimeout(done));
	await pane.updateComplete;
};

let handle: TShuTestHandle;
afterEach(() => {
	document.body.replaceChildren();
	forgetPageAuthority();
	handle.teardown();
});

describe("the access of a pane that shows a record", () => {
	const mayDo = (...actions: string[]) => openPageAuthority(undefined, [...OTHERS, ...actions]);
	const taskPane = async (): Promise<ShuColumnPane> => {
		const pane = newPane();
		const view = pane.appendChild(new ShuEntityColumn());
		await view.open("t1", TASK);
		await view.updateComplete;
		await drawn(pane);
		return pane;
	};
	beforeEach(async () => {
		endPage();
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: () => taskRead, concerns: catalogOf({ types: [TASK] }) }) });
		await mayDo();
	});

	it("marks its header where the page lacks an action of a step it offers, and a press opens its details at the action, the step that requires it and the page's key", async () => {
		const pane = await taskPane();
		expect([lock(pane)?.localName, lock(pane)?.title, words(lock(pane))]).toEqual(["button", paneLacksSaid(1), SYMBOLS.locked.glyph]);
		expect(access(pane), "the details are closed until a person opens them").toBeNull();
		lock(pane)?.click();
		await drawn(pane);
		expect(pane.shadowRoot?.activeElement).toBe(access(pane));
		expect(words(stated(pane, FINISHES))).toContain("not allowed to this page");
		expect(stated(pane, FINISHES)?.querySelector(targetSelector(SHU_TARGETS["pane-access-step"]))?.getAttribute("linkTarget")).toContain(FINISH);
		expect(access(pane)?.querySelector("li"), "a lacked action comes first").toBe(stated(pane, FINISHES));
		expect(access(pane)?.querySelectorAll("button"), "the page's key is offered once").toHaveLength(1);
	});

	it("links each action to the column that states what it allows and who can delegate it", async () => {
		const pane = await taskPane();
		lock(pane)?.click();
		await drawn(pane);
		expect(stated(pane, FINISHES)?.querySelector("shu-ref")?.shadowRoot?.querySelector("a")?.getAttribute("href")).toBe(paneHref({ paneType: "action", action: FINISHES }));
	});

	it("states an action a call in it was refused for, which no step of the pane states, until the page holds it", async () => {
		await mayDo(FINISHES);
		const pane = await taskPane();
		expect(lock(pane), "a pane that lacks nothing has no mark").toBeNull();
		const refusing = pane.columnView?.appendChild(document.createElement("div"));
		if (refusing === undefined) throw new Error("the pane shows a view");
		render(refusalTpl(lacksActionCallRefused("TaskStepper-sweep", SWEEPS, undefined)), refusing);
		await drawn(pane);
		expect(lock(pane)?.title).toBe(paneLacksSaid(1));
		lock(pane)?.click();
		await drawn(pane);
		expect(words(stated(pane, SWEEPS))).toContain("refused here");
		await mayDo(FINISHES, SWEEPS);
		await drawn(pane);
		expect([lock(pane), stated(pane, SWEEPS)]).toEqual([null, null]);
	});

	it("takes the mark away as the page is delegated the action, unlocks the step it offers, and puts both back as the page loses it", async () => {
		const pane = await taskPane();
		const offered = () => pane.columnActions().filter(({ locked }) => locked).length;
		expect([lock(pane) === null, offered()]).toEqual([false, 1]);
		await mayDo(FINISHES);
		await drawn(pane);
		expect([lock(pane) === null, offered()]).toEqual([true, 0]);
		pane.applyTapAction("inspect");
		await drawn(pane);
		expect(words(stated(pane, FINISHES))).toContain("allowed to this page");
		expect(access(pane)?.querySelectorAll("button"), "a pane that lacks nothing doesn't offer the page's key").toHaveLength(0);
		await mayDo();
		await drawn(pane);
		expect(lock(pane)?.title).toBe(paneLacksSaid(1));
	});

	it("lets go of a view's steps as the view leaves it", async () => {
		const pane = await taskPane();
		pane.replaceChildren();
		await drawn(pane);
		expect(lock(pane)).toBeNull();
	});
});

describe("the access of each view a declaration names", () => {
	const views = [new ShuStepper(), new GraphSourceStepper(), new ClientCacheStepper()].flatMap((stepper) =>
		(stepper.cycles.getConcerns?.()?.domains ?? []).flatMap((domain) => {
			const [key] = domain.selectors;
			return "ui" in domain && domain.ui?.component !== undefined && key !== undefined ? [{ key, ui: domain.ui, component: domain.ui.component }] : [];
		}),
	);

	it.each(views.map(({ key, ui, component }) => [component, key, ui] as const))("%s states the step that opens it, by the pane alone", async (component, key, ui) => {
		endPage();
		const opens = {
			method: "ViewsStepper-open",
			stepperName: "ViewsStepper",
			stepName: "open",
			pattern: "open",
			capability: OPENS,
			contract: { read: false, products: key },
			callable: false,
		};
		handle = setupShuTest({ may: () => false });
		declareRegistry({ ...stepsShown([opens]), domains: { [key]: { ui } } });
		const pane = newPane();
		pane.appendChild(document.createElement(component));
		pane.applyTapAction("inspect");
		await drawn(pane);
		expect(words(stated(pane, OPENS))).toContain("ViewsStepper-open");
	});

	it("a pane whose view offers nothing says so", async () => {
		endPage();
		handle = setupShuTest();
		const pane = newPane();
		pane.appendChild(document.createElement("a-view-of-another-bundle"));
		pane.applyTapAction("inspect");
		await drawn(pane);
		expect([words(access(pane)), lock(pane)]).toEqual([NO_STEP_SAID, null]);
	});
});
