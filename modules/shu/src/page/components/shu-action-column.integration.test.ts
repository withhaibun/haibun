// @vitest-environment jsdom
/**
 * An action's view lists the steps this page may call that the action allows, by the reading every gate on a call uses:
 * the steps requiring it, reads at a narrower level for a read, and every step whose action a trailing `*` begins. An action
 * that doesn't allow one of them links the steps actuality declares that it allows, and the view states who holds the action here.
 */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { ZCAP_ROOT_PREFIX, ActionSchema, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ShuActionColumn } from "./shu-action-column.js";
import "./shu-ref-element.js";

import { openReportingPage, pageLacksStep, setupShuTest, stepsShown, type TShuTestHandle, stepNames } from "../../test/setup.js";
import { installMemoryDeviceStore } from "../client-cache/root.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TAG } from "../../domains/elements.js";

const DELEGATE = "Authority:delegate";
const [PUBLIC_READ, PRIVATE_READ, DELEGATES, REVOKES] = [
	{ ...stepNames("GraphStepper", "graphQuery"), pattern: "query {label}", contract: { read: true }, readsRecordsAt: Access.unrestricted },
	{ ...stepNames("GraphStepper", "getPrivate"), pattern: "get confidential {id}", contract: { read: true }, readsRecordsAt: Access.confidential },
	{ ...stepNames("DelegationStepper", "delegate"), pattern: "delegate {actions}", capability: DELEGATE },
	{ ...stepNames("DelegationStepper", "revoke"), pattern: "revoke {capability}", capability: "Authority:revoke" },
];

const SUSPENDS = ActionSchema.parse("AccountStepper:suspendAccount");
const SUSPEND = { ...stepNames("AccountStepper", "suspendAccount"), pattern: "suspend account {id}" };
const DELEGATION = { id: "urn:uuid:delegation-1", persistedAs: "Delegation" };
const EXPIRES = "2099-01-01T00:00:00Z";

describe("an action's view", () => {
	let handle: TShuTestHandle;
	const start = (delegator?: string): void => {
		endPage();
		installMemoryDeviceStore();
		handle = setupShuTest({
			delegator,
			dispatch: (method) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown([PUBLIC_READ, PRIVATE_READ, DELEGATES, REVOKES, SUSPEND]);
				throw new Error(`unexpected ${method}`);
			},
		});
	};
	beforeEach(() => start());
	afterEach(() => {
		handle.teardown();
	});

	const opened = async (action: string) => {
		const view = document.body.appendChild(new ShuActionColumn());
		await view.open(ActionSchema.parse(action));
		await view.updateComplete;
		return view;
	};
	const linked = (view: ShuActionColumn, target: string, field: string) =>
		[...(view.shadowRoot?.querySelectorAll(targetSelector(target)) ?? [])].flatMap((at) =>
			[...(at.matches(SHU_TAG.REF) ? [at] : at.querySelectorAll(SHU_TAG.REF))].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}")[field]),
		);
	const allows = async (action: string) => linked(await opened(action), SHU_TARGETS["action-column-step"], "method");

	it("links each step the action allows, each read at a narrower level, and each step a trailing * begins", async () => {
		expect(await allows(DELEGATE)).toEqual([DELEGATES.method]);
		expect(await allows(readAction(Access.confidential)), "a confidential read allows an unrestricted one").toEqual([PUBLIC_READ.method, PRIVATE_READ.method]);
		expect(await allows(readAction(Access.unrestricted))).toEqual([PUBLIC_READ.method]);
		expect(await allows("Authority:*")).toEqual([DELEGATES.method, REVOKES.method]);
		expect(await allows("Nothing:here")).toEqual([]);
	});

	it("links each step actuality declares that an action allows where it doesn't allow a step this page may call, and states that the page doesn't hold it", async () => {
		pageLacksStep(SUSPEND.method);
		const view = await opened(SUSPENDS);
		expect(linked(view, SHU_TARGETS["action-column-requirer"], "method")).toEqual([SUSPEND.method]);
		expect(linked(view, SHU_TARGETS["action-column-holds"], "action")).toEqual([SUSPENDS]);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["action-column-holds"]))?.textContent).toContain("doesn't hold");
	});

	it("names the key that can delegate an action the page doesn't hold, as the page's own delegations state it", async () => {
		handle.teardown();
		start("did:key:zOwner");
		const named = (await opened(SUSPENDS)).shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-delegator"]));
		expect(named?.querySelector("code")?.textContent).toBe("did:key:zOwner");
	});

	it("links the delegation of an action this page holds", async () => {
		await openReportingPage(async () => ({
			delegations: [{ id: DELEGATION.id, parentCapability: `${ZCAP_ROOT_PREFIX}page`, allowedAction: [DELEGATE, readAction(Access.unrestricted)], expires: EXPIRES }],
			records: { [DELEGATION.id]: { persistedAs: DELEGATION.persistedAs, accessLevel: Access.unrestricted } },
		}));
		const view = await opened(DELEGATE);
		expect(linked(view, SHU_TARGETS["action-column-holds"], "id")).toContain(DELEGATION.id);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["action-column-holds"]))?.textContent).toContain("holds");
	});

	it("states that the page holds the action once it is delegated, while the view is open", async () => {
		const view = await opened(DELEGATE);
		const said = () => view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["action-column-holds"]))?.textContent;
		expect(said()).toContain("doesn't hold");
		await openReportingPage(async () => ({ delegations: [{ id: DELEGATION.id, parentCapability: `${ZCAP_ROOT_PREFIX}page`, allowedAction: [DELEGATE], expires: EXPIRES }] }));
		await vi.waitFor(() => expect(said()).toContain("key holds"));
	});
});
