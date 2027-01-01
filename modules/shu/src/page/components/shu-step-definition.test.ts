// @vitest-environment jsdom
/**
 * A step's view states the step as actuality declares it: its line, the domain of each argument and of what it returns,
 * each a link to the domain's view, the view of the type it persists as where it persists, and the step is chosen in the
 * actions bar from here. A step actuality declares and the page may not call states its line, the action it requires, and
 * the action the page lacks, each linked; a method actuality doesn't declare is refused with the method named.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { StepMethodSchema, stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { ActionSchema, actionsRequired, requirementsOf } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { ShuStepDefinition } from "./shu-step-definition.js";
import "./shu-ref-element.js";

import { setupShuTest, stepsShown, type TShuTestHandle, refusalsIn, stepNames } from "../../test/setup.js";
import { installMemoryDeviceStore } from "../client-cache/root.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { undeclaredStepRefusal } from "../controllers/registry-controller.js";

const [RECORD, RECORD_TYPE, CHECK] = ["record", "SubmittedOrder", "verification"];
const VERIFY = { ...stepNames("InspectorStepper", "verify"), pattern: "verify {record}", paramDomains: { record: RECORD }, contract: { read: false, products: CHECK } };
const SOURCE = { package: "@haibun/core", path: "modules/core/src/steps/example.ts", line: 42, href: "https://example.test/steps/example.ts#L42" };
const STATEMENT_PARAM = "what";
const [TYPE_PARAM, RECORD_ID] = ["label", "record-id"];
const READ = {
	...stepNames("GraphStepper", "getRelated"),
	pattern: `get related for {${TYPE_PARAM}} {id}`,
	paramDomains: { [TYPE_PARAM]: "persisted-type", id: RECORD_ID },
	recordIds: { id: TYPE_PARAM },
};
const SUSPEND = { ...stepNames("AccountStepper", "suspendAccount"), pattern: "suspend account {id}", description: "Suspends an account" };
const SUSPENDING = ActionSchema.parse("AccountStepper:suspendAccount");
const EXPORT = {
	...stepNames("AccountStepper", "exportAccounts"),
	pattern: "export accounts to {path}",
	capability: ActionSchema.parse("AccountStepper:read"),
	readsAt: Access.confidential,
	alsoRequires: [WRITE_FILES_ACTION],
};
const HOLDING = {
	...stepNames("AuthorityStepper", "holdingOnly"),
	pattern: `holding only {actions}, {${STATEMENT_PARAM}: statement}`,
	paramDomains: { actions: "string", [STATEMENT_PARAM]: "statement" },
	contract: { read: false, products: { of: STATEMENT_PARAM } },
};

describe("a step's view", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		installMemoryDeviceStore();
		handle = setupShuTest({
			may: (action) => action !== SUSPENDING,
			dispatch: (method) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) {
					const shown = stepsShown([VERIFY, HOLDING, READ, SUSPEND, EXPORT], { [RECORD]: { persistedAs: RECORD_TYPE }, [CHECK]: {} });
					return { ...shown, steps: shown.steps.map((step) => (step.method === VERIFY.method ? { ...step, _links: { ...step._links, source: SOURCE } } : step)) };
				}
				throw new Error(`unexpected ${method}`);
			},
		});
	});
	afterEach(() => {
		handle.teardown();
	});

	const opened = async (method: string) => {
		const view = document.body.appendChild(new ShuStepDefinition());
		await view.open(StepMethodSchema.parse(method));
		await view.updateComplete;
		return view;
	};
	const refsAt = (view: ShuStepDefinition, target: string) =>
		[...(view.shadowRoot?.querySelectorAll(`${targetSelector(target)} ${SHU_TAG.REF}`) ?? [])].map((ref) => ({
			kind: ref.getAttribute("kind"),
			target: JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
			text: ref.textContent,
		}));

	it("states its line and links each domain it takes and returns to the domain's view", async () => {
		const view = await opened(VERIFY.method);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-definition-pattern"]))?.textContent).toBe(VERIFY.pattern);
		expect(refsAt(view, SHU_TARGETS["step-definition-param"])).toEqual([{ kind: REF_DENOTES.type, target: { domain: RECORD_TYPE }, text: RECORD }]);
		expect(refsAt(view, SHU_TARGETS["step-definition-products"])).toEqual([{ kind: REF_DENOTES.type, target: { domain: CHECK }, text: CHECK }]);
	});

	it("links the step definition to its declared source", async () => {
		const view = await opened(VERIFY.method);
		const link = view.shadowRoot?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["step-definition-source"]));
		expect(link?.getAttribute("href")).toBe(SOURCE.href);
		expect(link?.textContent).toBe(`${SOURCE.package}:${SOURCE.path}#L${SOURCE.line}`);
	});

	it("states the type a record id's step names it by", async () => {
		const view = await opened(READ.method);
		const params = [...(view.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["step-definition-param"])) ?? [])].map((dd) => dd.textContent.replace(/\s+/g, " ").trim());
		expect(params).toContain(`${RECORD_ID} of the type {${TYPE_PARAM}} names`);
	});

	it("states that a step passing on what its statement returns returns that", async () => {
		const view = await opened(HOLDING.method);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-definition-products"]))?.textContent).toBe(`what its {${STATEMENT_PARAM}} returns`);
	});

	it("chooses the step in the actions bar", async () => {
		const view = await opened(VERIFY.method);
		const chosen: unknown[] = [];
		document.addEventListener(SHU_EVENT.STEP_CHOOSE, (e) => chosen.push((e as CustomEvent).detail), { once: true });
		const choose = view.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["step-definition-choose"]));
		expect(choose).toBeTruthy();
		choose?.click();
		expect(chosen).toEqual([{ method: VERIFY.method }]);
	});

	it("states a step this page can't call: its line, the action it requires and the action the page lacks, each linked, and doesn't offer to choose it", async () => {
		const view = await opened(SUSPEND.method);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-definition-pattern"]))?.textContent).toBe(SUSPEND.pattern);
		expect(refsAt(view, SHU_TARGETS["step-definition-lacks"])).toEqual([{ kind: "action", target: { action: SUSPENDING }, text: SUSPENDING }]);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-definition-choose"]))).toBeNull();
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["action-column-holds"]))?.textContent).toContain("doesn't hold");
	});

	it("lists each action a step requires, the actions beside its own among them", async () => {
		const listed = refsAt(await opened(EXPORT.method), SHU_TARGETS["step-definition-requires"]);
		expect(listed.map(({ text }) => text)).toEqual(actionsRequired(requirementsOf(EXPORT)));
	});

	it("refuses a method actuality doesn't declare, naming it", async () => {
		const undeclared = stepMethodName(VERIFY.stepperName, "nothing");
		expect(refusalsIn(await opened(undeclared))).toMatchObject([{ error: undeclaredStepRefusal(undeclared) }]);
	});
});
