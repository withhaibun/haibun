// @vitest-environment jsdom
/**
 * The actions bar's step mode, held apart from the bar: the step options with those for the selected type first, a
 * caller opened in the history or the last one retargeted, the Ask mode offered only with the step an ask runs, and the
 * newest output kept in view as a step settles. A statement typed in the selector opens the step it states, holding its terms.
 * A waypoint's outcome is offered beside the steps, marked with the library that states it, and opens the step that ensures it.
 * A choice of a type limits both to those whose declaration states that a call concerns the type's records.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { SHOW_STEP_DEFINITIONS_METHOD, VALIDATE_STEP_METHOD, type TPredicate, type TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { html, render } from "lit";
import { stepMethodName, stepOfMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { namedStepAction } from "@haibun/core/lib/domains/actions.js";
import { CHAT_DECLARED, CHAT_DOMAINS, CHAT_STEP, CHAT_STEPPER, MODELS_ONLY } from "../ask/components/chat-pane.test-fake.js";
import { ActionsBarSteps, FOR_THE_TYPE, LOCKED, stepDetails, stepOptions, stepSecondary, UNDERSTANDING_STEPS, waypointOptions } from "./actions-bar-steps.js";
import type { TColumnPane } from "../controllers/column-pane-context.js";
import type { ShuStepCaller } from "./shu-step-caller.js";
import type { TComboboxOption } from "../../domains/schemas.js";
import { REMEDY, requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import { aControllerHost } from "./controller-host.test-fake.js";
import { ANY_TYPE_LABEL, CALL_OUTCOME, SHU_ATTR, SHU_TAG, STEP_TYPE_LABEL } from "../../domains/elements.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE, concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { declaringSteps, pageHoldsWhere, setupShuTest, stepsChanged, stepsReadAgain, stepsShown, type TShuTestHandle, refusalsIn, nextTask } from "../../test/setup.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_PERSISTED_TYPE } from "@haibun/core/lib/domains/resources.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { StepContractSchema, type TStatedContract } from "@haibun/core/lib/contract.js";
import { WAYPOINT_ENSURE_METHOD } from "@haibun/core/lib/steps/domains/waypoint-call.js";

/** The steps actuality offers. */
const offered: TStepDefinition[] = [];
/** A page on a run that offers the steps `offered` holds when the page reads them. */
const anActuality = () => setupShuTest({ dispatch: declaringSteps(() => stepsShown(offered, CHAT_DOMAINS, MODELS_ONLY)) });

/** A step's definition as the steps' read states it, from a method, a pattern, and the domains its fixture names as text. */
const step = (
	method: string,
	pattern: string,
	extra: Partial<Omit<TStepDefinition, "paramDomains" | "contract">> & { paramDomains?: Record<string, string>; contract?: TStatedContract } = {},
) => {
	const { stepperName, stepName } = stepOfMethod(method);
	const { paramDomains = {}, contract, ...rest } = extra;
	return {
		method: StepMethodSchema.parse(method),
		stepperName,
		stepName,
		pattern,
		capability: namedStepAction(stepperName, stepName),
		description: `what ${pattern} does`,
		paramDomains: Object.fromEntries(Object.entries(paramDomains).map(([name, key]) => [name, DomainKeySchema.parse(key)])),
		...(contract === undefined ? {} : { contract: StepContractSchema.parse(contract) }),
		...rest,
	} as TStepDefinition;
};
const SHOW = step(stepMethodName("GraphStepper", "showGraph"), "show graph {name}", { paramDomains: { name: "string" }, contract: { read: false, products: "graph" } });
const LIST = step(stepMethodName("GraphStepper", "listTypes"), "list types");
const ASK = step(stepMethodName(CHAT_STEPPER, CHAT_STEP.ask), "ask {prompt}", CHAT_DECLARED[CHAT_STEP.ask]);

/** The history callers open in, as the steps address it. */
type THistory = HTMLElement & { append: ReturnType<typeof vi.fn> };

async function aStepsPage(selectedLabel = "", pane?: TColumnPane) {
	const host = aControllerHost();
	const held = document.createElement("div");
	const history = Object.assign(held, { append: vi.fn((entry: HTMLElement) => held.appendChild(entry)) }) as THistory;
	host.append(history);
	const steps = new ActionsBarSteps(host, { selectedLabel: () => selectedLabel, history: history as never, pane: () => pane });
	host.connect();
	await steps.load();
	return { host, history, steps };
}

const callers = (history: HTMLElement) => Array.from(history.querySelectorAll(SHU_TAG.STEP_CALLER));
/** A caller already in the history, which has called its step or not. A call this page's run refuses is still a call. It waits a turn of the queue for its
 *  step's definition, which it starts reading as it connects. */
async function aCaller(history: HTMLElement, method: string, executed: boolean): Promise<ShuStepCaller> {
	const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
	caller.setAttribute("step", method);
	caller.setAttribute("method", method);
	history.append(caller);
	await nextTask();
	if (executed) await caller.callStep({ name: "all" });
	expect(caller.executed).toBe(executed);
	return caller;
}

describe("the actions bar's step mode", () => {
	let t: TShuTestHandle;
	beforeEach(() => {
		offered.splice(0, offered.length, SHOW, LIST);
		t = anActuality();
	});
	afterEach(() => t.teardown());

	it("offers the steps actuality holds once the page has read them again", async () => {
		const { host, steps } = await aStepsPage();
		expect(steps.offersAsk).toBe(false);
		offered.push(ASK);
		const asked = host.updatesAsked;
		const added = stepsReadAgain();
		stepsChanged(t, 1);
		await added;
		expect(host.updatesAsked).toBeGreaterThan(asked);
		expect(steps.offersAsk, "the step actuality added is one the bar offers").toBe(true);
		host.disconnect();
		const shown = host.updatesAsked;
		offered.pop();
		const removed = stepsReadAgain();
		stepsChanged(t, 2);
		await removed;
		expect(host.updatesAsked, "and a bar no longer shown isn't updated").toBe(shown);
		expect(steps.offersAsk).toBe(true);
	});

	it("states what a step takes and gives, by domain, and what it requires", () => {
		expect(stepSecondary(SHOW)).toBe("string → graph");
		expect(stepSecondary(LIST)).toBe("");
		expect(stepDetails(SHOW)).toBe(`what show graph {name} does\ninputs:\n  name: string\noutputs: graph\nrequires: ${SHOW.capability}`);
	});

	it("offers the steps for the selected type first and marked, then every other step once, each by its method", () => {
		const options = stepOptions([SHOW, LIST], [LIST]);
		expect(options.map((o) => [o.value, o.mark, o.label])).toEqual([
			[LIST.method, FOR_THE_TYPE, "list types"],
			[SHOW.method, undefined, "show graph {name}"],
		]);
	});

	it("offers the understanding commands first, then the selected type's kaname steps, its other steps and every other step", () => {
		const AXIOMS = step(itemAt(UNDERSTANDING_STEPS, 0), "show axioms of {view}");
		const KANAME = step(stepMethodName("GraphStepper", "revokeIt"), "revoke it", { kaname: true });
		const options = stepOptions([SHOW, LIST, KANAME, AXIOMS], [LIST, KANAME]);
		expect(options.map((o) => o.value)).toEqual([AXIOMS.method, KANAME.method, LIST.method, SHOW.method]);
	});

	it("offers a step the page may not call last, locked, with the action it lacks, and a pick of it outside a pane shows the refusal that requests the action", async () => {
		t.teardown();
		offered.push(ASK);
		t = anActuality();
		pageHoldsWhere((action) => action !== namedStepAction(CHAT_STEPPER, CHAT_STEP.ask));
		const { host, history, steps } = await aStepsPage();
		const line = document.createElement("div");
		render(steps.template(html``), line);
		const options = line.querySelector<HTMLElement & { options: TComboboxOption[] }>(".step-combo")?.options ?? [];
		const lacked = namedStepAction(CHAT_STEPPER, CHAT_STEP.ask);
		expect(options.map((option) => [option.value, option.mark])).toEqual([
			[SHOW.method, undefined],
			[LIST.method, undefined],
			[ASK.method, LOCKED],
		]);
		expect(options.at(-1)?.secondary).toContain(`doesn't hold ${lacked}`);
		steps.pick(ASK.method, {});
		const caller = itemAt(callers(history) as ShuStepCaller[], 0);
		await vi.waitFor(() => expect(refusalsIn(caller)).toMatchObject([{ remedy: requestRemedy(lacked) }]));
		host.disconnect();
	});

	it("opens the pane's access on a pick of a step the page may not call, in place of a caller, and states the step to the pane", async () => {
		t.teardown();
		offered.push(ASK);
		t = anActuality();
		pageHoldsWhere((action) => action !== namedStepAction(CHAT_STEPPER, CHAT_STEP.ask));
		const access = { open: vi.fn(), offers: vi.fn(), withdraws: vi.fn(), refused: vi.fn() };
		const { host, history, steps } = await aStepsPage("", Object.assign(document.createElement("div"), { access }) as unknown as TColumnPane);
		steps.pick(ASK.method, {});
		expect([access.open.mock.calls.length, callers(history).length]).toEqual([1, 0]);
		for (const controller of host.controllers) controller.hostUpdate?.();
		steps.template(html``);
		for (const controller of host.controllers) controller.hostUpdated?.();
		expect([...(access.offers.mock.lastCall?.[1].keys() ?? [])]).toContain(ASK.method);
		host.disconnect();
	});

	it("offers the ask mode only where actuality offers the step an ask runs", async () => {
		expect((await aStepsPage()).steps.offersAsk).toBe(false);
		t.teardown();
		offered.push(ASK);
		t = anActuality();
		expect((await aStepsPage()).steps.offersAsk).toBe(true);
	});

	it("removes a caller that wasn't called as another opens, and keeps one whose call is under way", async () => {
		const { history, steps } = await aStepsPage();
		const waiting = await aCaller(history, SHOW.method, false);
		steps.open(LIST.method, {});
		expect(callers(history).includes(waiting)).toBe(false);
		const running = await aCaller(history, SHOW.method, false);
		const ended = running.callStep({ name: "all" });
		expect([running.executed, running.uncalled], "the call is under way").toEqual([false, false]);
		steps.open(LIST.method, {});
		expect(callers(history).includes(running)).toBe(true);
		await ended;
	});

	it("opens a caller for a picked step in the history, numbered among the callers of its method, and keeps it in view", async () => {
		const { history, steps } = await aStepsPage();
		await aCaller(history, SHOW.method, true);
		steps.open(SHOW.method, {});
		const opened = callers(history).at(-1);
		expect(opened?.getAttribute("method")).toBe(SHOW.method);
		expect(opened?.getAttribute("call-index"), "the second caller of its method").toBe("1");
		expect(history.append, "the caller is placed by the history, which keeps the newest in view").toHaveBeenCalled();
	});

	it("replaces the last caller that has not run rather than adding a second, and adds one for fixed arguments or a step run at once", async () => {
		const { history, steps } = await aStepsPage();
		const waiting = await aCaller(history, LIST.method, false);
		waiting.setAttribute("params", JSON.stringify({ name: "fixed" }));
		steps.open(LIST.method, {});
		expect(callers(history)).toHaveLength(1);
		expect(waiting.isConnected, "the caller that had not run is gone, with what was fixed for it").toBe(false);
		expect(itemAt(callers(history), 0).getAttribute("method")).toBe(LIST.method);
		expect(itemAt(callers(history), 0).hasAttribute("params")).toBe(false);
		expect(itemAt(callers(history), 0).getAttribute("call-index"), "numbered among the callers left").toBe("0");
		steps.open(SHOW.method, { args: { name: "all" } });
		steps.open(SHOW.method, { auto: true });
		expect(callers(history)).toHaveLength(3);
		expect(itemAt(callers(history), 1).getAttribute("params")).toBe(JSON.stringify({ name: "all" }));
		expect(itemAt(callers(history), 2).hasAttribute("auto")).toBe(true);
	});

	it("numbers a new caller past the highest that stands, so each caller keeps its own page target", async () => {
		const { history, steps } = await aStepsPage();
		/** Opens a caller through the steps and runs its step, which leaves it in the history as one that has called. */
		const called = async (): Promise<ShuStepCaller> => {
			steps.open(SHOW.method, {});
			const caller = callers(history).at(-1) as ShuStepCaller;
			await nextTask();
			await caller.callStep({ name: "all" });
			await caller.updateComplete;
			return caller;
		};
		// Three calls of one step, the first dismissed by its own dismiss control. The bar numbers the next caller one past the
		// highest number still standing, so the third is `show-graph-2` and the second keeps stating its own `show-graph-1`. Two
		// elements stating one target is a fault: a locator for the target holds its first match, which is the earlier caller
		// and the outcome its own call ended with, not the call a feature just made.
		const first = await called();
		const second = await called();
		first.remove();
		const third = await called();
		await second.updateComplete;
		await third.updateComplete;
		expect(
			[first, second, third].map((caller) => caller.getAttribute("call-index")),
			"the number each caller carries",
		).toEqual(["0", "1", "2"]);
		const stating = (key: string) => Array.from(history.querySelectorAll(`[${CONCERN_ATTRIBUTE.concern}="${SHU_CONCERNS["step-call"]}"][${CONCERN_ATTRIBUTE.key}="${key}"]`));
		expect(stating("show-graph-1"), "one element states the second call's page target").toEqual([second]);
		expect(stating("show-graph-2"), "one element states the third call's page target").toEqual([third]);
		expect(
			[second, third].map((caller) => caller.getAttribute(SHU_ATTR.CALL_OUTCOME) !== null),
			"each caller that stands states the outcome of its own call",
		).toEqual([true, true]);
	});
});

describe("a statement typed in step mode", () => {
	const VALIDATE = step(VALIDATE_STEP_METHOD, "validate step {text}", { paramDomains: { text: "text" }, contract: { read: true }, readsAt: "public" });
	const STATED = "show graph all";
	const CLAIMED = "show graph claim";
	const ENSURE = step(WAYPOINT_ENSURE_METHOD, "ensure {outcome}", { paramDomains: { outcome: "statement" } });
	const WAYPOINT_LINE = "show graph is shown";
	/** Why the instance doesn't resolve a line, and the step it offers in its place. */
	const UNMATCHED = (line: string): string => `"${line}" doesn't match a step`;
	const UNMATCHED_REMEDY = { do: REMEDY.call, step: LIST.method };
	/** What a claim checks, as the instance states it, which the page shows as it is. */
	const ENTAILMENT = { task: "instance check", functional: "ClassAssertion(E X)", manchester: "Individual: X Types: E", entails: "K ⊨ ClassAssertion(E X)", dl: "K ⊨ X ∈ E" };
	let t: TShuTestHandle;
	beforeEach(() => {
		offered.splice(0, offered.length, SHOW, VALIDATE, ENSURE);
		t = setupShuTest({
			dispatch: (method, params) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown(offered, CHAT_DOMAINS, MODELS_ONLY);
				if (method === ENSURE.method) return { total: 1, _about: { persistedAs: "File", id: "f1" }, _type: "annotations" };
				if (method === VALIDATE_STEP_METHOD && params.text === WAYPOINT_LINE) return { valid: true, method: ENSURE.method, values: { outcome: WAYPOINT_LINE }, readings: {} };
				if (method !== VALIDATE_STEP_METHOD) throw new Error(`unexpected ${method}`);
				if (params.text === CLAIMED) return { valid: true, method: SHOW.method, values: { name: "claim" }, readings: {}, entailment: ENTAILMENT };
				return params.text === STATED
					? { valid: true, method: SHOW.method, values: { name: "all" }, readings: {} }
					: { valid: false, error: UNMATCHED(String(params.text)), completions: [], remedy: UNMATCHED_REMEDY };
			},
		});
	});
	afterEach(() => t.teardown());

	/** Types `text` in the step selector and picks it as the new value it offers. Returns the page, and the refusal its line shows. */
	async function entered(text: string) {
		const page = await aStepsPage();
		render(page.steps.template(html``), page.host);
		page.host.querySelector(".step-combo")?.dispatchEvent(new CustomEvent("combo-change", { detail: { value: text } }));
		const refused = () => {
			render(page.steps.template(html``), page.host);
			return refusalsIn(page.host)[0];
		};
		return { ...page, refused };
	}

	/** Types a `text` that states a step, and returns the page once that step's caller opened. */
	async function typed(text: string) {
		const page = await entered(text);
		await vi.waitFor(() => expect(page.history.children.length).toBe(1));
		return page;
	}

	it("opens a caller for the step the statement states, its inputs starting with the statement's terms", async () => {
		const { history } = await typed(STATED);
		const caller = itemAt(callers(history), 0) as ShuStepCaller;
		expect(caller.getAttribute("method")).toBe(SHOW.method);
		expect(caller.values).toEqual({ name: "all" });
	});

	it("opens the caller of the method the validation returns where it isn't the step the line names, and the form states its call's outcome", async () => {
		const { history } = await typed(WAYPOINT_LINE);
		const caller = itemAt(callers(history), 0) as ShuStepCaller;
		expect(caller.getAttribute("method")).toBe(ENSURE.method);
		await caller.callStep(caller.values);
		await caller.updateComplete;
		expect(caller.getAttribute(SHU_ATTR.CALL_OUTCOME)).toBe(CALL_OUTCOME.result);
	});

	it("shows what a typed claim checks under its inputs, as the instance states it", async () => {
		const { history } = await typed(CLAIMED);
		const caller = itemAt(callers(history), 0) as ShuStepCaller;
		expect(caller.entailment).toEqual(ENTAILMENT);
		await caller.updateComplete;
		const shown = caller.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["step-entailment"] }));
		expect(shown === null || shown === undefined ? [] : [...shown.children].map((line) => line.textContent)).toEqual([
			ENTAILMENT.task,
			ENTAILMENT.entails,
			ENTAILMENT.manchester,
			ENTAILMENT.dl,
		]);
	});

	it("states why under the selector where the statement doesn't resolve to one step, until the next statement", async () => {
		const { history, host, refused } = await entered("show nothing at all");
		await vi.waitFor(() => expect(refused()).toEqual({ error: UNMATCHED("show nothing at all"), remedy: UNMATCHED_REMEDY }));
		expect(callers(history)).toEqual([]);
		host.querySelector(".step-combo")?.dispatchEvent(new CustomEvent("combo-change", { detail: { value: STATED } }));
		await vi.waitFor(() => expect(callers(history)).toHaveLength(1));
		expect(refused(), "a statement that resolves replaces the refusal").toBeUndefined();
	});
});

describe("a waypoint's outcome in step mode", () => {
	const ENSURE = step(WAYPOINT_ENSURE_METHOD, "ensure {outcome}", { paramDomains: { outcome: "statement" } });
	const OUTCOME = "view {view} is scrolled to its end";
	const RULE: TPredicate = {
		name: OUTCOME,
		parts: [{ name: "view", domain: "waypoint-argument", optional: false }],
		line: OUTCOME,
		method: stepMethodName("WayfareStepper", "apply"),
		waypoint: "@haibun/shu",
		description: "Open a view",
	};
	const STEP: TPredicate = { name: SHOW.method, parts: [{ name: "name", domain: "string", optional: false }], line: SHOW.pattern, method: SHOW.method };
	let t: TShuTestHandle;
	beforeEach(() => {
		offered.splice(0, offered.length, SHOW, ENSURE);
		t = setupShuTest({ dispatch: declaringSteps(() => ({ ...stepsShown(offered, CHAT_DOMAINS, MODELS_ONLY), predicates: [STEP, RULE] })) });
	});
	afterEach(() => t.teardown());

	it("offers each waypoint's outcome as a sentence, marked as a waypoint with the library that states it, and not a step's predicate", () => {
		expect(waypointOptions([STEP, RULE])).toEqual([{ value: OUTCOME, label: OUTCOME, secondary: "Open a view · waypoint · @haibun/shu" }]);
	});

	it("offers the outcomes beside the steps, and opens a pick of one as the statement of the step that ensures it", async () => {
		const page = await aStepsPage();
		render(page.steps.template(html``), page.host);
		const selector = page.host.querySelector(".step-combo") as HTMLElement & { options: { value: string; secondary?: string }[] };
		expect(selector.options.map((o) => [o.value, o.secondary])).toContainEqual([OUTCOME, "Open a view · waypoint · @haibun/shu"]);
		selector.dispatchEvent(new CustomEvent("combo-change", { detail: { value: OUTCOME } }));
		const caller = itemAt(callers(page.history), 0);
		expect(caller.getAttribute("method")).toBe(ENSURE.method);
		expect(caller.getAttribute("params")).toBe(JSON.stringify({ outcome: OUTCOME }));
	});
});

describe("the type the steps are limited to", () => {
	const [PERMIT, AUDIT] = ["Permit", "Audit"];
	const CATALOG = { ...catalogOf({ types: [PERMIT, AUDIT] }), references: { "permit-ref": { refDomain: "permit-ref", targetDomain: "permit", targetPersistedAs: PERMIT } } };
	const DOMAINS = { permit: { persistedAs: PERMIT }, audit: { persistedAs: AUDIT } };
	const permits = (name: string) => stepMethodName("PermitStepper", name);
	const RENEW = step(permits("renew"), "renew {permit}", { paramDomains: { permit: "permit-ref" }, contract: { read: false, changes: [AUDIT] } });
	const LATEST = step(permits("latest"), "latest audit", { contract: { read: true, products: "audit" }, readsAt: "public" });
	const NOTE_ON = step(permits("noteOn"), "note on {label}", { paramDomains: { label: DOMAIN_PERSISTED_TYPE } });
	/** A step whose pattern names a type, and whose declaration doesn't state that a call concerns its records. */
	const PRINT = step(permits("print"), "print the permit form");
	const REVIEWED = "{permit} is reviewed";
	const OUTCOME: TPredicate = { name: REVIEWED, parts: [{ name: "permit", domain: "permit-ref", optional: false }], waypoint: "@haibun/shu", description: "Review a permit" };
	let t: TShuTestHandle;
	beforeEach(() => {
		offered.splice(0, offered.length, RENEW, LATEST, NOTE_ON, PRINT);
		t = setupShuTest({ dispatch: declaringSteps(() => ({ ...stepsShown(offered, DOMAINS, CATALOG), predicates: [OUTCOME] })) });
	});
	afterEach(() => t.teardown());

	/** The bar's steps, drawn with `selectedLabel` selected in the index: the choice of a type, the options the input offers, and a choice of a type. */
	async function aLimit(selectedLabel = "") {
		const page = await aStepsPage(selectedLabel);
		const draw = () => render(page.steps.template(html``), page.host);
		draw();
		const select = page.host.querySelector<HTMLSelectElement>(concernSelector({ concern: SHU_CONCERNS["step-type"] }));
		if (select === null) throw new Error("the bar draws no choice of a type");
		const offers = () => (page.host.querySelector(".step-combo") as HTMLElement & { options: TComboboxOption[] }).options.map(({ value, mark }) => [value, mark]);
		const choose = (type: string): void => {
			select.value = type;
			select.dispatchEvent(new Event("change"));
			draw();
		};
		return { ...page, select, offers, choose, draw };
	}

	it("offers each type some step concerns, under a name, and sets no limit until a reader chooses one", async () => {
		const { select, offers } = await aLimit();
		expect([...select.options].map(({ value, textContent }) => [value, textContent])).toEqual([
			["", ANY_TYPE_LABEL],
			[AUDIT, AUDIT],
			[PERMIT, PERMIT],
		]);
		expect(select.getAttribute("aria-label")).toBe(STEP_TYPE_LABEL);
		expect(offers().map(([value]) => value)).toEqual([RENEW, LATEST, NOTE_ON, PRINT].map(({ method }) => method as string).concat(REVIEWED));
	});

	it("limits the steps and the waypoints to those that take, return or change the type's records, marked, and those that take any type's", async () => {
		const { offers, choose } = await aLimit(PERMIT);
		choose(AUDIT);
		expect(offers(), "one changes audits and one returns them").toEqual([
			[RENEW.method, FOR_THE_TYPE],
			[LATEST.method, FOR_THE_TYPE],
			[NOTE_ON.method, undefined],
		]);
		choose(PERMIT);
		expect(offers()).toEqual([
			[RENEW.method, FOR_THE_TYPE],
			[NOTE_ON.method, undefined],
			[REVIEWED, undefined],
		]);
		choose("");
		expect(offers()).toHaveLength(5);
	});

	it("drops a limit to a type no step concerns once the steps are read again", async () => {
		const { steps, select, offers, choose, draw } = await aLimit();
		choose(AUDIT);
		offered.splice(0, offered.length, { ...RENEW, contract: undefined }, PRINT);
		const read = stepsReadAgain();
		stepsChanged(t, 1);
		await read;
		await steps.load();
		draw();
		expect(select.value).toBe("");
		expect(offers()).toHaveLength(3);
	});
});
