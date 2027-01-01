// @vitest-environment jsdom
/** What a pane states of the actions its steps require: which the page holds, which it lacks, and which a call in the pane was refused for. */
import "fake-indexeddb/auto";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ZCAP_ROOT_PREFIX, ActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { lacksActionCallRefused, RefusedCall, type TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { DELEGATIONS_READ_METHOD, type TDelegations } from "@haibun/core/lib/domains/authority-types.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { hydrate, makeEntityDispatch, PAGE_ACTUALITY, servedWith, pressAction, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import ClientCacheStepper from "../../client-cache-stepper.js";
import GraphSourceStepper from "../../graph-source-stepper.js";
import ShuStepper from "../../shu-stepper.js";
import { endPage } from "../adapters/page-held.js";
import { hydrateFromDom } from "../controllers/hydration-controller.js";
import { forgetPageAuthority, openPageAuthority } from "../authority/controllers/page-authority-controller.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { NO_STEP_SAID } from "./pane-access.js";
import { paneLacksSaid } from "./held.js";
import { refusalTpl } from "./load-renders.js";
import { refusal as gateRefusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { UNRUN_SAID } from "../derivations/refusal.js";
import { lockedStepTitle } from "./step-control.js";
import type { ShuRecordSteps } from "./shu-record-steps.js";
import type { ShuRefusal } from "./shu-refusal.js";
import type { ShuRowDetail } from "./shu-row-detail.js";
import "./shu-row-detail.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import "./shu-column-pane.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import "./shu-ref-element.js";
import { nothing, render } from "lit";

const TASK = "Task";
const FINISH = "TaskStepper-finish";
const FINISHES = ActionSchema.parse("TaskStepper:finish");
const OPENS = ActionSchema.parse("ViewsStepper:open");
const SWEEPS = ActionSchema.parse("TaskStepper:sweep");
/** The steps the page holds that show a task or take one, in the pane of a task. */
const OTHERS = [ActionSchema.parse("GraphStepper:*"), ActionSchema.parse("ResourcesStepper:*"), readAction(Access.confidential)];

const taskRead = {
	vertex: {
		"@id": recordIri(TASK, "t1"),
		"@type": TASK,
		id: "t1",
		title: "a task",
		_links: { finish: { method: FINISH, params: { id: "t1" }, summary: "Finish the task", invoke: "direct" } },
	},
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
	const delegate = (...actions: string[]) => {
		delegated = () => ({
			delegations: actions.map((action) => ({
				id: `urn:uuid:${action}`,
				parentCapability: `${ZCAP_ROOT_PREFIX}page`,
				invocationTarget: window.location.origin,
				allowedAction: [action],
				expires: "2099-01-01T00:00:00Z",
			})),
		});
	};
	/** The methods the page called, and what the deployment returns of the page's delegations, or the failure of their read. */
	let called: string[];
	let delegated: () => TDelegations;
	/** The refusal the gate returns for a call of the task's step, where a test sets one. */
	let refuses: TRpcRefusal | undefined;
	const read = async () => delegated();
	const mayDo = (...actions: string[]) => {
		delegate(...actions);
		return openPageAuthority(read, OTHERS);
	};
	/** Declares the task's step among actuality's steps, as an instance that offers it does. */
	const declareFinish = () =>
		declareRegistry(stepsShown([{ ...stepNames("TaskStepper", "finish"), pattern: "finish {id}", paramDomains: { id: "record-id" } }], {}, catalogOf({ types: [TASK] })));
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
		called = [];
		refuses = undefined;
		const entity = makeEntityDispatch({ entity: () => taskRead, concerns: catalogOf({ types: [TASK] }) });
		handle = setupShuTest({
			dispatch: (method, params, options) => {
				called.push(method);
				if (method === FINISH && refuses !== undefined) throw new RefusedCall(refuses);
				if (method === FINISH) return {};
				return method === DELEGATIONS_READ_METHOD ? read() : entity(method, params, options);
			},
		});
		hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ verifiesDelegations: true, allowedWithoutDelegation: OTHERS }) });
		hydrateFromDom();
		await mayDo();
	});

	it("marks its header where the page lacks an action of a step it offers, and a press opens its details at the action, the step that requires it and the page's key", async () => {
		const pane = await taskPane();
		expect([lock(pane)?.localName, lock(pane)?.title, words(lock(pane))]).toEqual(["button", paneLacksSaid(1), SYMBOLS.locked.glyph]);
		expect(access(pane), "the details are closed until a person opens them").toBeNull();
		lock(pane)?.click();
		await drawn(pane);
		expect(pane.shadowRoot?.activeElement).toBe(access(pane));
		expect(words(stated(pane, FINISHES))).toContain("not held by this page's key");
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

	it("states an action a call in it was refused for, which no step of the pane states, though the page then reads that it holds it", async () => {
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
		expect(lock(pane)?.title).toBe(paneLacksSaid(1));
		expect(words(stated(pane, SWEEPS))).toContain("refused here, though the page reads that its key holds it");
	});

	it("takes the mark away as the page is delegated the action, unlocks the step it offers, and puts both back as the page loses it", async () => {
		const pane = await taskPane();
		const offered = () => pane.columnActions().filter(({ offered }) => offered.lacks !== undefined).length;
		expect([lock(pane) === null, offered()]).toEqual([false, 1]);
		await mayDo(FINISHES);
		await drawn(pane);
		expect([lock(pane) === null, offered()]).toEqual([true, 0]);
		pane.applyTapAction("inspect");
		await drawn(pane);
		expect(words(stated(pane, FINISHES))).toContain("held by this page's key");
		expect(access(pane)?.querySelectorAll("button"), "a pane that lacks nothing doesn't offer the page's key").toHaveLength(0);
		await mayDo();
		await drawn(pane);
		expect(lock(pane)?.title).toBe(paneLacksSaid(1));
	});

	it("opens its details at its access on a press on a step the page lacks the action of, and sends no call", async () => {
		const pane = await taskPane();
		const finish = pane.columnActions().find(({ offered }) => offered.lacks !== undefined);
		expect(finish?.offered.lacks).toBe(FINISHES);
		pressAction(finish);
		await drawn(pane);
		expect(pane.shadowRoot?.activeElement).toBe(access(pane));
		expect(called).not.toContain(FINISH);
	});

	it("opens its access on a press on a locked step of a row, whose control states the lock and the action, and sends no call", async () => {
		declareFinish();
		const pane = newPane();
		const row = pane.appendChild(document.createElement(SHU_TAG.ROW_DETAIL)) as ShuRowDetail;
		Object.assign(row, { record: { label: TASK, id: "t1" }, row: taskRead.vertex });
		await drawn(pane);
		const steps = row.renderRoot.querySelector<ShuRecordSteps>(SHU_TAG.RECORD_STEPS);
		const finish = await vi.waitFor(() => {
			const control = steps?.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["record-step"]("finish")));
			if (!control) throw new Error("the row doesn't offer its record's step");
			return control;
		});
		expect(finish.title).toBe(lockedStepTitle("Finish the task", FINISHES));
		finish.click();
		await drawn(pane);
		expect(pane.shadowRoot?.activeElement).toBe(access(pane));
		expect(called).not.toContain(FINISH);
	});

	it("states that an act refused since its delegation ended changed nothing, leads to the pane's access, and locks what the page no longer holds", async () => {
		await mayDo(FINISHES);
		const pane = await taskPane();
		declareFinish();
		await drawn(pane);
		delegate();
		refuses = gateRefusal(FINISH, FINISHES, { delegate: undefined });
		expect(lock(pane), "the page read that it holds the action").toBeNull();
		pressAction(pane.columnActions().find(({ label }) => label.includes("finish")));
		const refusal = await vi.waitFor(() => {
			const drawnRefusal = pane.columnView?.shadowRoot?.querySelector(SHU_TAG.RECORD_STEPS)?.shadowRoot?.querySelector<ShuRefusal>(SHU_TAG.REFUSAL);
			if (!drawnRefusal) throw new Error("the press isn't refused yet");
			return drawnRefusal;
		});
		await vi.waitFor(() => expect(lock(pane)?.title).toBe(paneLacksSaid(1)));
		await drawn(pane);
		expect(refusal.refusal?.verdict, "a refused call isn't judged").toBe(VERDICT.unknown);
		expect(words(refusal.renderRoot.querySelector(targetSelector(SHU_TARGETS["refusal-cause"])))).toContain(`${UNRUN_SAID}: this page's key doesn't hold ${FINISHES}`);
		expect(refusal.renderRoot.querySelector(targetSelector(SHU_TARGETS["refusal-action"]))?.getAttribute("linkTarget")).toContain(FINISHES);
		refusal.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["refusal-access"]))?.click();
		await drawn(pane);
		expect(pane.shadowRoot?.activeElement).toBe(access(pane));
		expect(words(stated(pane, FINISHES))).toContain("refused here");
	});

	it("states an action the site refused as refused while the page still reads that it holds it, offers its step again, and lets it go as a call of the step succeeds", async () => {
		await mayDo(FINISHES);
		const pane = await taskPane();
		declareFinish();
		await drawn(pane);
		// The site refuses the action although each read of the page's delegations returns it, as for a revoked delegation that an embedding page gave.
		refuses = gateRefusal(FINISH, FINISHES, { delegate: undefined });
		const press = () => pressAction(pane.columnActions().find(({ label }) => label.includes("finish")));
		press();
		await vi.waitFor(() => expect(lock(pane)?.title).toBe(paneLacksSaid(1)));
		lock(pane)?.click();
		await drawn(pane);
		expect(words(stated(pane, FINISHES))).toContain("refused here");
		expect(words(stated(pane, FINISHES)), "the row doesn't state that the key holds what the site refuses").not.toContain(": held by");
		expect(
			pane.columnActions().filter(({ offered }) => offered.lacks !== undefined),
			"a press sends the call again, which the gate decides",
		).toEqual([]);
		refuses = undefined;
		press();
		await vi.waitFor(() => expect(lock(pane)).toBeNull());
		expect(words(stated(pane, FINISHES))).toContain("held by this page's key");
	});

	it("states an action over a record, which no step requires, as refused as long as the pane shows its refusal", async () => {
		await mayDo(FINISHES);
		const pane = await taskPane();
		const refusing = pane.columnView?.appendChild(document.createElement("div"));
		if (refusing === undefined) throw new Error("the pane shows a view");
		const refuse = async (refused: boolean) => {
			render(refused ? refusalTpl(lacksActionCallRefused("ArchiveStepper-close", ActionSchema.parse("Archive:close"), undefined)) : nothing, refusing);
			await drawn(pane);
			return lock(pane)?.title;
		};
		expect([await refuse(true), await refuse(false), await refuse(true)]).toEqual([paneLacksSaid(1), undefined, paneLacksSaid(1)]);
	});

	it("states no action as lacking before the page reads what it holds, and reads it again as the page is shown again", async () => {
		forgetPageAuthority();
		const pane = await taskPane();
		pane.applyTapAction("inspect");
		await drawn(pane);
		expect([lock(pane), words(stated(pane, FINISHES)).startsWith(FINISHES), words(stated(pane, FINISHES)).includes("not held")]).toEqual([null, true, false]);
		document.dispatchEvent(new Event("visibilitychange"));
		await vi.waitFor(() => expect(words(stated(pane, FINISHES))).toContain("not held by this page's key"));
		expect(lock(pane)?.title).toBe(paneLacksSaid(1));
	});

	it("shows an action delegated since the page opened as held once a person opens it, without a reload", async () => {
		const pane = await taskPane();
		delegate(FINISHES);
		lock(pane)?.click();
		await vi.waitFor(() => expect(lock(pane)).toBeNull());
		expect(words(stated(pane, FINISHES))).toMatch(/^TaskStepper:finish: held by this page's key/);
		expect(pane.columnActions().filter(({ offered }) => offered.lacks !== undefined)).toEqual([]);
	});

	it("reads what the page holds again as the page is shown again while it lacks something, and not while it lacks nothing", async () => {
		const pane = await taskPane();
		const reads = () => called.filter((method) => method === DELEGATIONS_READ_METHOD).length;
		delegate(FINISHES);
		document.dispatchEvent(new Event("visibilitychange"));
		await vi.waitFor(() => expect(lock(pane)).toBeNull());
		expect(reads()).toBe(1);
		document.dispatchEvent(new Event("visibilitychange"));
		await drawn(pane);
		expect(reads()).toBe(1);
	});

	it("keeps what the page held where the read again fails, and states the refusal in its access", async () => {
		await mayDo(FINISHES);
		const pane = await taskPane();
		delegated = () => {
			throw new Error("the deployment isn't reachable");
		};
		pane.access.open();
		await vi.waitFor(() => expect(words(access(pane)?.querySelector("shu-refusal")?.shadowRoot?.firstElementChild ?? access(pane))).toContain("isn't reachable"));
		expect([lock(pane), words(stated(pane, FINISHES)).includes("held by this page's key")]).toEqual([null, true]);
	});

	it("reads what the page holds again once where the site refuses that read for an action the page read that it holds", async () => {
		await mayDo(FINISHES);
		const pane = await taskPane();
		const refusing = lacksActionCallRefused(DELEGATIONS_READ_METHOD, FINISHES);
		delegated = () => {
			throw new RefusedCall(refusing);
		};
		const reads = () => called.filter((method) => method === DELEGATIONS_READ_METHOD).length;
		pane.access.open();
		await vi.waitFor(() => expect(words(stated(pane, FINISHES))).toContain("refused here"));
		const read = reads();
		for (let drawing = 0; drawing < 5; drawing++) await drawn(pane);
		expect(reads() - read).toBeLessThanOrEqual(1);
	});

	it("keeps each action's entry as an action before it leaves the list, so a press on its link opens that action", async () => {
		const pane = await taskPane();
		const view = {};
		pane.access.offers(view, new Map([["ArchiveStepper-close", { method: "ArchiveStepper-close", capability: ActionSchema.parse("ArchiveStepper:close") }]]));
		pane.access.open();
		await drawn(pane);
		const entry = stated(pane, FINISHES);
		expect(entry?.previousElementSibling, "an entry comes before it").not.toBeNull();
		pane.access.withdraws(view);
		await drawn(pane);
		expect(stated(pane, FINISHES)).toBe(entry);
		expect(entry?.previousElementSibling).toBeNull();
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
		(stepper.cycles.getConcerns?.().domains ?? []).flatMap((domain) => {
			const [key] = domain.selectors;
			return "ui" in domain && domain.ui?.component !== undefined && key !== undefined ? [{ key, ui: domain.ui, component: domain.ui.component }] : [];
		}),
	);

	it.each(views.map(({ key, ui, component }) => [component, key, ui] as const))("%s states the step that opens it, by the pane alone", async (component, key, ui) => {
		endPage();
		const opens = { method: "ViewsStepper-open", stepperName: "ViewsStepper", stepName: "open", pattern: "open", capability: OPENS, contract: { read: false, products: key } };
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
