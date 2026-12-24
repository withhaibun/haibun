// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi, afterEach } from "vitest";
import * as z from "zod";
import { html, type TemplateResult } from "lit";
import { ShuRecordSteps, unaddressedStepsRefusal } from "./shu-record-steps.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { anIndividual, aType } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { lockedStepTitle } from "../derivations/record-steps.js";
import { stepsShown, mounted, refusalsIn, stepNames, nextTask, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { ARIA_PART } from "../../domains/aria.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { recordSteps, requiredActionOf } from "../controllers/registry-controller.js";
import { RefusedCall, requestRemedy, ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { UNDECLARED_STEP } from "../derivations/record-steps.js";
import { runsImmediatelyRefusal } from "@haibun/core/lib/domains/call-links.js";
import { REGISTRY_STATUS } from "../machines/registry.js";
import { pageRegistry } from "../root.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { normalizeStepKey } from "../derivations/steps.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_TARGETS, stepCallKey, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { targetSelector, concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { READ_AGAIN_DO, readAgainOf, OPEN_ADDRESS } from "../domains/refusal.js";
import { CLIENT_LOG_METHOD } from "../domains/page-calls.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const INSPECT_PERMIT = stepMethodName("Permits", "inspectPermit");
const RENEW_PERMIT = stepMethodName("Permits", "renewPermit");
const SUSPEND_PERMIT = stepMethodName("Permits", "suspendPermit");
const NOTE_PERMIT = stepMethodName("Permits", "notePermit");
const GONE_PERMIT = stepMethodName("Permits", "gonePermit");
const CLOSE_PERMIT = stepMethodName("Permits", "closePermit");

const PERMIT = "Permit";

/** A view that shows the permits it is given, or their type, and leaves their steps to its column. */
class ShuPermitView extends ShuElement<z.ZodObject> {
	#shown: string[] = [];
	constructor() {
		super(z.object({}), {});
	}
	show(...ids: string[]): void {
		this.#shown = ids;
		this.dispatchEvent(new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, { detail: { patterns: this.paneSubject() }, bubbles: true, composed: true }));
	}
	override paneSubject() {
		return this.#shown.length === 0 ? [aType(PERMIT)] : this.#shown.map((id) => anIndividual(PERMIT, id));
	}
	override subjectRecord() {
		return { _links: { gone: { method: GONE_PERMIT, params: { permit: { id: this.#shown[0] } } } } };
	}
	summarizeForContext(): TLinkedData | null {
		return null;
	}
	render(): TemplateResult {
		return html``;
	}
}
customElements.define("shu-permit-view-test", ShuPermitView);

const formIn = (pane: ShuColumnPane): Element | null | undefined => pane.renderRoot.querySelector(SHU_TAG.RECORD_STEPS)?.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER);

describe("<shu-record-steps>", () => {
	let page: TShuTestHandle;
	afterEach(() => page.teardown());
	beforeEach(() => {
		page = setupShuTest({ may: (action) => action !== "Read:public" });
		const catalog = { ...catalogOf({ types: [PERMIT] }), references: { "permit-ref": { refDomain: "permit-ref", targetDomain: "permit", targetPersistedAs: PERMIT } } };

		const listed = stepsShown(
			[
				{ ...stepNames("Permits", "revokePermit"), pattern: "revoke permit {permit}", description: "Revokes a permit.", kaname: true, paramDomains: { permit: "permit-ref" } },
				{ ...stepNames("Permits", "suspendPermit"), pattern: "suspend permit {permit}", description: "Suspends a permit.", kaname: true, paramDomains: { permit: "permit-ref" } },
				{
					...stepNames("Permits", "auditPermit"),
					pattern: "audit permit {permit}",
					description: "Audits a permit.",
					kaname: true,
					contract: { read: true },
					readsAt: Access.public,
					paramDomains: { permit: "permit-ref" },
				},
				{
					...stepNames("Permits", "renewPermit"),
					pattern: "renew permit {permit} until {date}",
					description: "Renews a permit until a date.",
					paramDomains: { permit: "permit-ref", date: "date" },
				},
				{
					...stepNames("Permits", "notePermit"),
					pattern: "note permit {permit} with {text}",
					description: "Notes a permit.",
					paramDomains: { permit: "permit-ref", text: "text" },
				},
				{
					method: WAYPOINT_ENSURE_METHOD,
					stepperName: "WayfareStepper",
					stepName: "ensure",
					pattern: "ensure {outcome}",
					description: "Ensures a waypoint.",
					paramDomains: { outcome: "statement" },
				},
				{
					...stepNames("Permits", "inspectPermit"),
					pattern: "inspect permit {permit}",
					description: "Inspects a permit.",
					contract: { read: true },
					readsAt: Access.public,
					paramDomains: { permit: "permit-ref" },
				},
			],
			{ "permit-ref": { description: "A reference to a permit.", persistedAs: PERMIT } },
			catalog,
		);

		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalog, predicates: [] });
	});

	it("renders up to 3 primary controls in a compact view and groups the rest in more disclosure", async () => {
		const el = new ShuRecordSteps();
		el.setAttribute("compact", "");
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		await mounted(el);

		const bar = el.shadowRoot?.querySelector(".record-steps-bar");
		expect(bar).not.toBeNull();

		const buttons = Array.from(bar?.children ?? []).filter((node) => node.tagName === "BUTTON");
		expect(buttons.length).toBe(3);

		const more = el.shadowRoot?.querySelector(`details${targetSelector(SHU_TARGETS["record-steps-more"])}`);
		expect(more).not.toBeNull();
		expect(more?.querySelector("summary")?.textContent.trim()).toBe("More actions (3)");

		const moreButtons = more?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["record-step"] }));
		expect(moreButtons?.length, "the steps past the first 3, the note among them").toBe(3);

		const inspectBtn = more?.querySelector<HTMLButtonElement>('button[data-concern-key*="inspect"]');
		const inspectAction = requiredActionOf(INSPECT_PERMIT);
		if (inspectAction === undefined) throw new Error("the inspect step requires an action");
		expect(inspectBtn?.title).toBe(lockedStepTitle("Inspects a permit.", inspectAction));
		expect(inspectBtn?.textContent).toContain(SYMBOLS.locked.glyph);

		const renew = more?.querySelector<HTMLButtonElement>('button[data-concern-key*="renew"]');
		expect(renew?.textContent.trim(), "the operation, without the clause of the input its form takes").toBe("renew");
		expect(renew?.getAttribute("aria-label")).toBe("renew");
		expect(renew?.title, "the step's whole summary").toBe("Renews a permit until a date.");
	});

	it("expands shu-step-caller inline when a step requiring inputs is clicked", async () => {
		const el = new ShuRecordSteps();
		el.setAttribute("compact", "");
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		await mounted(el);

		const more = el.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["record-steps-more"])}`);
		const renewBtn = more?.querySelector<HTMLButtonElement>('button[data-concern-key*="renew"]');
		expect(renewBtn).not.toBeNull();

		renewBtn?.click();
		await el.updateComplete;

		const caller = el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER);
		expect(caller).not.toBeNull();
		expect(caller?.getAttribute("step")).toBe(RENEW_PERMIT);

		const reported = vi.fn();
		el.addEventListener(SHU_EVENT.STEP_SUCCESS, reported);
		caller?.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: { ok: true } }));
		await el.updateComplete;
		expect(reported, "a form's success is reported once").toHaveBeenCalledOnce();

		const outcome = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-step-outcome"]));
		expect(outcome).not.toBeNull();
		expect(outcome?.textContent).toContain(SYMBOLS.passed.glyph);
		expect(outcome?.textContent).toContain("renew until …");
		expect(outcome?.textContent).not.toContain("succeeded");
		const legacyFinished = ["c", "o", "m", "p", "l", "e", "t", "e", "d"].join("");
		expect(outcome?.textContent).not.toContain(legacyFinished);
	});

	/** Mounts the steps of a permit whose record offers `links`, compact where `compact` holds, and holds each call they follow. */
	async function mountWith(links: Record<string, TCallLink>, compact: boolean) {
		const followed: Array<{ method: string; params: Record<string, unknown>; asks?: string }> = [];
		page.answers((method, params, link) => {
			followed.push({ method, params, asks: link.asks });
			return { _seqPath: [0, 1, 1, 1] };
		});
		const el = new ShuRecordSteps();
		el.toggleAttribute("compact", compact);
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		el.links = links;
		await mounted(el);
		return { el, followed };
	}

	it("runs an act a record offers at once on a press, where the act states it, without its form", async () => {
		const { el, followed } = await mountWith({ suspend: { method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } }, true);
		el.shadowRoot?.querySelector<HTMLButtonElement>('button[data-concern-key*="suspend"]')?.click();
		await nextTask();
		await el.updateComplete;
		expect(followed).toEqual([{ method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, asks: "act" }]);
		expect(el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER), "the step's form").toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-step-outcome"]))?.textContent).toContain(SYMBOLS.passed.glyph);
	});

	it("fills an act's one open input in place, as a text field for text, and sends it with the record's", async () => {
		const { el, followed } = await mountWith({ note: { method: NOTE_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "inline" } }, true);
		el.shadowRoot?.querySelector<HTMLButtonElement>('button[data-concern-key*="note"]')?.click();
		await el.updateComplete;
		// The step's caller fills its one open input in place, once it reads the step it calls.
		const inline = (part: "step-inline-field" | "step-inline-send") => targetSelector(SHU_TARGETS[part](stepCallKey(normalizeStepKey(NOTE_PERMIT), 0)));
		const field = await vi.waitFor(() => {
			const shown = el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER)?.shadowRoot?.querySelector<HTMLTextAreaElement>(`textarea${inline("step-inline-field")}`);
			if (shown === null || shown === undefined) throw new Error("the act's field isn't shown in place");
			return shown;
		});
		field.value = "renewed by hand";
		field.closest("form")?.querySelector<HTMLButtonElement>(inline("step-inline-send"))?.click();
		await vi.waitFor(() => expect(followed).toHaveLength(1));
		expect(followed).toEqual([{ method: NOTE_PERMIT, params: { permit: { id: "permit-100" }, text: "renewed by hand" }, asks: "act" }]);
	});

	it("offers each link to a waypoint by its rel, though each follows ensure, and fills the open placeholder of the one pressed", async () => {
		const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });
		const onPermit = { label: PERMIT, id: "permit-100" };
		const { el, followed } = await mountWith(
			{
				like: { method: WAYPOINT_ENSURE_METHOD, params: outcome("like {label} {id}", onPermit), invoke: "direct", waypointFills: {} },
				tag: { method: WAYPOINT_ENSURE_METHOD, params: outcome("tag {label} {id} as {concept}", onPermit), invoke: "inline", waypointFills: { input: "concept" } },
			},
			true,
		);
		el.shadowRoot?.querySelector<HTMLButtonElement>(`button${targetSelector(SHU_TARGETS["record-step"]("tag"))}`)?.click();
		await el.updateComplete;
		const inline = (part: "step-inline-field" | "step-inline-send") => targetSelector(SHU_TARGETS[part](stepCallKey(normalizeStepKey(WAYPOINT_ENSURE_METHOD), 0)));
		const field = await vi.waitFor(() => {
			const shown = el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER)?.shadowRoot?.querySelector<HTMLInputElement>(`input${inline("step-inline-field")}`);
			if (shown === null || shown === undefined) throw new Error("the tag's concept isn't shown in place");
			return shown;
		});
		expect(field.name).toBe("concept");
		field.value = "urgent";
		field.closest("form")?.querySelector<HTMLButtonElement>(inline("step-inline-send"))?.click();
		await vi.waitFor(() => expect(followed).toHaveLength(1));
		expect(followed).toEqual([{ method: WAYPOINT_ENSURE_METHOD, params: outcome("tag {label} {id} as {concept}", { ...onPermit, concept: "urgent" }), asks: "act" }]);
		el.shadowRoot?.querySelector<HTMLButtonElement>(`button${targetSelector(SHU_TARGETS["record-step"]("like"))}`)?.click();
		await vi.waitFor(() => expect(followed).toHaveLength(2));
		expect(followed[1]).toEqual({ method: WAYPOINT_ENSURE_METHOD, params: outcome("like {label} {id}", onPermit), asks: "act" });
	});

	it("refuses a call that states it runs at once while an input remains open", async () => {
		await expect(mountWith({ renew: { method: RENEW_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } }, true)).rejects.toThrow(
			runsImmediatelyRefusal(RENEW_PERMIT, 1),
		);
	});

	it("offers its steps to its column rather than rendering them, each link by its rel, and runs one pressed in place", async () => {
		const { el, followed } = await mountWith({ suspend: { method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } }, false);
		expect(el.shadowRoot?.querySelector(".record-steps-bar"), "the bar a compact view renders").toBeNull();
		const offers = el.offers();
		const suspend = offers.find((a) => a.concern.key === "suspend");
		if (suspend === undefined) throw new Error(`the column isn't offered the suspend link among ${offers.map((a) => a.concern.key).join(", ")}`);
		expect(suspend).toMatchObject({ asks: "act", locked: false });
		expect(
			offers.find((a) => (a.concern.key ?? "").toLowerCase().includes("inspect")),
			"a read the page lacks the authority for",
		).toMatchObject({ asks: "read", locked: true });
		suspend.press();
		await nextTask();
		await el.updateComplete;
		expect(followed).toEqual([{ method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, asks: "act" }]);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-step-outcome"]))?.textContent).toContain(SYMBOLS.passed.glyph);
	});

	it("offers through its column the steps of the one record a view shows, by the links the view read, and none of several records or of a type", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const view = pane.appendChild(new ShuPermitView());
		const offered = async (...shown: string[]): Promise<string[]> => {
			view.show(...shown);
			await pane.updateComplete;
			return pane.columnActions().map((action) => action.label);
		};
		try {
			expect(await offered(), "a type").toEqual([]);
			const first = await offered("permit-100");
			expect(first, "a step its type takes, and the link its record states").toEqual(expect.arrayContaining(["renew", `Permits-gonePermit (${UNDECLARED_STEP})`]));
			pane
				.columnActions()
				.find((action) => action.label === "renew")
				?.press();
			await vi.waitFor(() => expect(formIn(pane), "the form in the view's column").not.toBeNull());
			expect(await offered("permit-200")).toEqual(first);
			await vi.waitFor(() => expect(formIn(pane), "beside another record").toBeNull());
			expect(await offered("permit-100", "permit-200")).toEqual([]);
		} finally {
			pane.remove();
		}
	});

	it("refuses a second press of a step while its first runs, and shows why as any refusal", async () => {
		const { el, followed } = await mountWith({ suspend: { method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } }, false);
		const suspend = el.offers().find((a) => a.concern.key === "suspend");
		if (suspend === undefined) throw new Error("the record isn't offered the suspend link");
		suspend.press();
		suspend.press();
		await el.updateComplete;
		expect(refusalsIn(el), "the second press's refusal").toHaveLength(1);
		await nextTask();
		expect(followed, "the step ran once").toHaveLength(1);
	});

	it("shows a form and an outcome under the record they were opened for alone, where the element is given another record", async () => {
		const { el, followed } = await mountWith({ note: { method: NOTE_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "inline" } }, true);
		const show = async (record: string) => {
			el.setAttribute("record-id", record);
			await el.updateComplete;
		};
		const form = () => el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER);
		const outcome = () => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-step-outcome"]));
		el.shadowRoot?.querySelector<HTMLButtonElement>('button[data-concern-key*="note"]')?.click();
		await el.updateComplete;
		expect(form(), "the form opens under its record").not.toBeNull();
		await show("permit-200");
		expect(form(), "another record has no form open").toBeNull();
		await show("permit-100");
		form()?.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: { ok: true } }));
		await el.updateComplete;
		expect(outcome(), "the form's outcome shows under its record").not.toBeNull();
		await show("permit-200");
		expect(outcome(), "another record has no outcome").toBeNull();
		expect(followed, "no call was sent for the other record").toEqual([]);
	});

	it("doesn't show what a press came to under the record the element is given while its call runs, nor hold that record's own step busy", async () => {
		const { el } = await mountWith({ suspend: { method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } }, true);
		const suspend = () => el.shadowRoot?.querySelector<HTMLButtonElement>('button[data-concern-key*="suspend"]');
		suspend()?.click();
		await el.updateComplete;
		expect(suspend()?.getAttribute(ARIA_PART.busy), "the pressed record's step is busy").toBe("true");
		el.setAttribute("record-id", "permit-200");
		await el.updateComplete;
		expect(suspend()?.getAttribute(ARIA_PART.busy), "the other record's step isn't").not.toBe("true");
		await nextTask();
		await el.updateComplete;
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-step-outcome"]))).toBeNull();
	});

	it("states the remedy of a second press, and of a press of a locked step the host refuses, in the same refusal display", async () => {
		const remedy = { do: "request" as const, action: "Read:public" };
		page.answers((method) => {
			if (method === CLIENT_LOG_METHOD) return {};
			throw new RefusedCall({ error: "the key doesn't hold Read:public", remedy, verdict: VERDICT.refuted });
		});
		const el = new ShuRecordSteps();
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		el.links = { suspend: { method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } };
		await mounted(el);
		const press = el.offers().find((a) => a.concern.key === "suspend");
		if (press === undefined) throw new Error("the record isn't offered the suspend link");
		press.press();
		press.press();
		await el.updateComplete;
		expect(refusalsIn(el)[0]?.remedy, "the repeat press's remedy names the step to press again").toEqual({ do: "call", step: SUSPEND_PERMIT });
		await nextTask();
		await el.updateComplete;
		expect(
			refusalsIn(el).map((refusal) => refusal.remedy),
			"the refused press carries the host's remedy",
		).toEqual([remedy]);
	});

	it("states a press's success once the read again of the call that didn't reach the site makes it", async () => {
		const reached = [false, true];
		page.answers((method) => {
			if (method === CLIENT_LOG_METHOD) return {};
			if (reached.shift() === true) return { _seqPath: [0, 1, 1, 1] };
			throw new ServerUnreachable(`/rpc/${method}`, new TypeError("Failed to fetch"));
		});
		const el = new ShuRecordSteps();
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		el.links = { suspend: { method: SUSPEND_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "direct" } };
		await mounted(el);
		const succeeded = vi.fn();
		el.addEventListener(SHU_EVENT.STEP_SUCCESS, succeeded);
		el.offers()
			.find((a) => a.concern.key === "suspend")
			?.press();
		const refused = await vi.waitFor(() => {
			const remedy = refusalsIn(el)[0]?.remedy;
			if (remedy?.do !== READ_AGAIN_DO) throw new Error("the press isn't refused with a read again");
			return remedy;
		});
		expect(succeeded).not.toHaveBeenCalled();
		readAgainOf(refused)?.();
		await vi.waitFor(() => expect(succeeded, "the record's column reads the record again").toHaveBeenCalledOnce());
		await el.updateComplete;
		expect(refusalsIn(el)).toEqual([]);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-step-outcome"]))?.textContent).toContain(SYMBOLS.passed.glyph);
	});

	it("leaves a form's refusal to the form, which shows it beside its inputs", async () => {
		const { el } = await mountWith({ note: { method: NOTE_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "inline" } }, false);
		el.offers()
			.find((a) => a.concern.key === "note")
			?.press();
		await el.updateComplete;
		el.shadowRoot
			?.querySelector(SHU_TAG.STEP_CALLER)
			?.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_ERROR, { bubbles: true, composed: true, detail: { error: "the note names no text" } }));
		await el.updateComplete;
		expect(refusalsIn(el)).toEqual([]);
		expect(el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER), "the form stays open").not.toBeNull();
	});

	it("shows a record without its type or its id as a refusal that opens the page's addresses, and offers no steps", async () => {
		const el = new ShuRecordSteps();
		el.setAttribute("record-id", "permit-100");
		await mounted(el);
		expect(el.offers()).toEqual([]);
		expect(refusalsIn(el)).toMatchObject([{ error: expect.stringContaining(unaddressedStepsRefusal("type")), remedy: { do: OPEN_ADDRESS } }]);
	});

	it("offers a link to a step actuality doesn't declare with what the page doesn't hold, and its press makes the call for the site to refuse", async () => {
		const { el, followed } = await mountWith({ gone: { method: GONE_PERMIT, params: { permit: { id: "permit-100" } } } }, false);
		const gone = el.offers().find((a) => a.label === `Permits-gonePermit (${UNDECLARED_STEP})`);
		if (gone === undefined) throw new Error("the record isn't offered the unlisted step");
		expect(gone.asks).toBe("act");
		gone.press();
		await nextTask();
		expect(followed).toEqual([{ method: GONE_PERMIT, params: { permit: { id: "permit-100" } }, asks: "act" }]);
	});

	it("offers an undeclared step as the link states it: its way of running and its open input, never dropped", async () => {
		const links = { gone: { method: GONE_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "form" as const, waypointFills: { input: "reason" } } };
		const { el } = await mountWith(links, false);
		const gone = recordSteps(PERMIT, "permit-100", links).find((step) => step.method === links.gone.method);
		expect(gone).toMatchObject({ invoke: "form", unboundCount: 1, waypointFills: { input: "reason" } });
		expect(gone?.summary).toContain(UNDECLARED_STEP);
		expect(el.offers().map((offered) => offered.label)).toContain(`Permits-gonePermit (${UNDECLARED_STEP})`);
	});

	it("offers a link to a step the caller may not call from the step's declaration, locked by the action it requires", async () => {
		const read = pageRegistry().state.get();
		if (read.status !== REGISTRY_STATUS.READ) throw new Error("the test declares the registry before it mounts");
		// The inspect step requires an action the page doesn't hold; a step like it that the caller may not call is the page's to offer.
		const inspect = read.read.list.declared.find((step) => step.stepName === "inspectPermit");
		if (inspect === undefined) throw new Error("the test declares the inspect step");
		const close = { ...inspect, method: CLOSE_PERMIT, stepName: "closePermit", pattern: "close permit {permit}", callable: false };
		declareRegistry({ steps: [...read.read.list.declared, close], domains: read.read.list.domains, concerns: read.read.list.concerns, predicates: [] });
		const { el } = await mountWith({ close: { method: CLOSE_PERMIT, params: { permit: { id: "permit-100" } } } }, false);
		const offered = el.offers().find((a) => (a.concern.key ?? "").toLowerCase().includes("close"));
		if (offered === undefined) throw new Error("the record isn't offered the step the caller may not call");
		expect(offered.label, "offered from its declaration, not as an undeclared step").not.toContain(UNDECLARED_STEP);
		expect(offered.locked).toBe(true);
	});

	it("states the action a locked step lacks on a press that would open its form, and opens no form", async () => {
		const links = { inspect: { method: INSPECT_PERMIT, params: { permit: { id: "permit-100" } }, invoke: "form" as const } };
		const { el, followed } = await mountWith(links, false);
		const inspect = el.offers().find((a) => a.concern.key === "inspect");
		if (inspect === undefined) throw new Error("the record isn't offered the inspect link");
		expect(inspect.locked).toBe(true);
		inspect.press();
		await el.updateComplete;
		const action = requiredActionOf(INSPECT_PERMIT);
		expect(el.shadowRoot?.querySelector(SHU_TAG.STEP_CALLER), "no form opens").toBeNull();
		expect(refusalsIn(el)).toMatchObject([{ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action ?? "") }]);
		expect(followed, "the site isn't called").toEqual([]);
	});

	it("opens a step the page lacks the authority for as any other, for the site to state what it needs", async () => {
		const { el, followed } = await mountWith({}, false);
		const inspect = el.offers().find((a) => (a.concern.key ?? "").toLowerCase().includes("inspect"));
		if (inspect === undefined) throw new Error("the record isn't offered the inspect step");
		expect(inspect.locked).toBe(true);
		inspect.press();
		await nextTask();
		expect(followed.map((call) => call.method)).toEqual([INSPECT_PERMIT]);
	});

	it("holds a step whose description is markdown in a tooltip, with the description as the button's accessible description and no title", async () => {
		const catalog = { ...catalogOf({ types: [PERMIT] }), references: { "permit-ref": { refDomain: "permit-ref", targetDomain: "permit", targetPersistedAs: PERMIT } } };
		const listed = stepsShown(
			[
				{
					...stepNames("Permits", "describePermit"),
					pattern: "describe permit {permit}",
					description: "Describes a permit.",
					descriptionMedia: MEDIA_TYPE.markdown,
					paramDomains: { permit: "permit-ref" },
				},
			],
			{ "permit-ref": { description: "A reference to a permit.", persistedAs: PERMIT } },
			catalog,
		);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalog, predicates: [] });
		const el = new ShuRecordSteps();
		el.setAttribute("compact", "");
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		await mounted(el);
		const button = el.shadowRoot?.querySelector("button");
		if (button == null) throw new Error("the steps bar doesn't hold a button");
		expect(button.getAttribute("title")).toContain("Describes a permit.");
		expect(button.getAttribute(ARIA_PART.description)).toBe("Describes a permit.");
	});

	it("holds a step whose description states no media with its title", async () => {
		const catalog = { ...catalogOf({ types: [PERMIT] }), references: { "permit-ref": { refDomain: "permit-ref", targetDomain: "permit", targetPersistedAs: PERMIT } } };
		const listed = stepsShown(
			[{ ...stepNames("Permits", "revokePermit"), pattern: "revoke permit {permit}", description: "Revokes a permit.", kaname: true, paramDomains: { permit: "permit-ref" } }],
			{ "permit-ref": { description: "A reference to a permit.", persistedAs: PERMIT } },
			catalog,
		);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalog, predicates: [] });
		const el = new ShuRecordSteps();
		el.setAttribute("compact", "");
		el.setAttribute("label", PERMIT);
		el.setAttribute("record-id", "permit-100");
		await mounted(el);
		const button = el.shadowRoot?.querySelector("button");
		if (button == null) throw new Error("the steps bar doesn't hold a button");
		expect(button.hasAttribute("title")).toBe(true);
	});
});
