// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import "./shu-refusal.js"; // the module defines the element
import { callAgainSaid, callStepSaid, FORGET_CACHED_LABEL, readAgainSaid, refusedByStatement, unnotedReadRefusal, type ShuRefusal } from "./shu-refusal.js";
import { RELOAD_SAID } from "./reload-control.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { installRemedies } from "../root.js";
import { carryAnActuality, newPage, mounted, serveThePage, setupShuTest } from "../../test/setup.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { StepChoiceSchema } from "../../domains/schemas.js";
import { ActionSchema, EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { CachedRecordRefused, OPEN_ADDRESS, PAGE_AGAIN, READ_AGAIN_DO, readAgain, readPageAgain, type TPageRefusal, type TReadAgainCall } from "../domains/refusal.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { UNRUN_SAID } from "../derivations/refusal.js";
import { typeNotHeldCause, typeNotHeldRefusal } from "../derivations/view-query.js";
import { pageConcern, SHU_CONCERNS, SHU_TARGET_DECLARATIONS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ACTION_BEGIN, hostStarting, OPEN_DECLARATION, PROVE_KEY, RELOAD, REMEDY, remedySaid, unexplainedRemedy, unprovenRefusal } from "@haibun/core/lib/rpc-wire.js";
import { REFUSAL_CAUSE, causeSaid } from "@haibun/core/lib/domains/refusal.js";
import { refusal as gateRefusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { pageDrawer } from "../controllers/page-cell-controller.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { installMemoryDeviceStore } from "../client-cache/root.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** A read's failed call, named by a read-again remedy. */
const FAILED_CALL: TReadAgainCall = { method: stepMethodName("GraphSourceStepper", "graphQuery"), params: { label: "Email" } };

/** The page's own read a read again names in words. */
const DEVICE_READ = "the actualities this device holds";

/** A refusal view showing `refusal`. */
function shown(refusal: TPageRefusal): Promise<ShuRefusal> {
	return mounted(document.createElement(SHU_TAG.REFUSAL) as ShuRefusal, { refusal });
}
const remedyOf = (view: ShuRefusal): HTMLElement | null => view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-remedy"])) ?? null;

describe("<shu-refusal>", () => {
	let reloads = 0;
	beforeEach(() => {
		newPage();
		serveThePage();
		reloads = 0;
		installRemedies({ reloadPage: () => reloads++ });
	});

	it("shows the cause after the mark of a refusal, which a copy of the cause takes with it, and starts the page again for a failure that states no remedy of its own", async () => {
		const view = await shown({ error: "the record isn't held here", remedy: PAGE_AGAIN });
		const cause = view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-cause"]));
		const line = `${SHU_SYMBOLS.refused.glyph} the record isn't held here`;
		expect([cause?.textContent, cause?.getAttribute("data-copy"), view.copyOf(cause?.getAttribute("data-copy") ?? "")]).toEqual([line, line, line]);
		expect(cause?.querySelector("[aria-hidden]"), "the mark is part of the line, so a reader hears it").toBeNull();
		remedyOf(view)?.click();
		expect([remedyOf(view)?.textContent, reloads]).toEqual([RELOAD_SAID.client, 1]);
	});

	it("states an instruction as a sentence, and offers no control, since a person performs it outside the page", async () => {
		const view = await shown({ error: "this page isn't in a secure context", remedy: instructed("open the page over https") });
		expect([remedyOf(view)?.tagName, remedyOf(view)?.textContent]).toEqual(["SPAN", "Open the page over https."]);
		expect(view.shadowRoot?.querySelector("button, details")).toBeNull();
	});

	it("starts the page again where the handshake failed, since its start makes the handshake", async () => {
		expect(remedyOf(await shown(hostStarting(ACTION_BEGIN, 1)))?.textContent).toBe(RELOAD_SAID.client);
	});

	it("leads on from a failed step by its step's call, or by why it failed where the step was recorded, and not by both", async () => {
		const method = stepMethodName("Pool", "drain");
		expect(remedyOf(await shown({ error: "no water", remedy: unexplainedRemedy(method, undefined) }))?.textContent.trim()).toBe(callAgainSaid(method));
		const recorded = await shown({ error: "no water", step: "f.0.1", remedy: unexplainedRemedy(method, "f.0.1") });
		expect([remedyOf(recorded), recorded.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS.why)).length]).toEqual([null, 1]);
	});

	it("states why the proof of an act was refused where the page holds each action of its step, and names no action as lacked", async () => {
		const stopped = setupShuTest({ may: () => true });
		const action = ActionSchema.parse("Notes:writeNote");
		const view = await shown({ ...unprovenRefusal("Notes-writeNote"), unrun: [action] });
		const cause = view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-cause"]))?.textContent;
		expect(cause).toBe(`${SHU_SYMBOLS.refused.glyph} ${UNRUN_SAID}: ${causeSaid({ cause: REFUSAL_CAUSE.unproven })}`);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-action"])), "a link that requests an action").toBeNull();
		stopped.teardown();
	});

	it("states its cause as a target declared a fault, so a page that draws it reports a fault", () => {
		expect(SHU_TARGET_DECLARATIONS.find(({ concern }) => concern === SHU_CONCERNS["refusal-cause"])?.fault).toBe(true);
	});

	it("shows a structured refusal's cause from its data, and its remedy as a control without the remedy's text", async () => {
		const remedy = { do: "edit", field: "disjointWith" } as const;
		const refused = { cause: REFUSAL_CAUSE.invalid, field: "disjointWith", issue: "undeclared-type" } as const;
		const view = await shown({ refused, remedy, error: `Stepper-step: ${causeSaid(refused)} (${remedySaid(remedy)})` });
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-cause"]))?.textContent).toBe(`${SHU_SYMBOLS.refused.glyph} ${causeSaid(refused)}`);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-cause"]))?.textContent).not.toContain(remedySaid(remedy));
		expect(remedyOf(view)).not.toBeNull();
	});

	it("shows the status of the statement that refused the call as its word and its mark, described by its sentence", async () => {
		const statement = { statement: "not that capability is revoked", verdict: VERDICT.refuted, decidedBy: "t", remedy: "r" };
		const status = (await shown({ error: "refused", remedy: PAGE_AGAIN, statement, step: "f.0.1" })).shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-status"]));
		expect([status?.textContent.trim(), status?.getAttribute("aria-label")]).toEqual([`${SYMBOLS.refuted.glyph} refuted`, `${VERDICT.refuted}: not that capability is revoked`]);
	});

	it("states the verdict a refusal carries by its mark and its word, and none for a refusal without one, so a refused call isn't drawn as refuted", async () => {
		const error = "Acts-ensure: no record states that the oven is hot";
		const lineOf = async (refusal: TPageRefusal) => {
			const root = (await shown(refusal)).shadowRoot;
			const cause = root?.querySelector(targetSelector(SHU_TARGETS["refusal-cause"]));
			expect(cause?.getAttribute("data-copy"), "a copy of the cause takes the whole line").toBe(cause?.textContent);
			return [root?.querySelector(".refusal")?.getAttribute("data-state"), cause?.textContent, cause?.querySelector(".symbol")?.getAttribute("title")];
		};
		for (const verdict of Object.values(VERDICT))
			expect(await lineOf({ error, remedy: PAGE_AGAIN, verdict, step: "f.0.1" })).toEqual([verdict, `${SYMBOLS[verdict].glyph} ${verdict}: ${error}`, SYMBOLS[verdict].title]);
		expect(await lineOf({ error, remedy: PAGE_AGAIN, step: "f.0.1" })).toEqual([null, `${SHU_SYMBOLS.refused.glyph} ${error}`, SHU_SYMBOLS.refused.title]);
	});

	it("offers a sign-in as a link to where the reader signs in", async () => {
		const remedy = remedyOf(await shown({ error: "sign in first", remedy: { do: "sign-in", at: "https://example.org/sign-in" } }));
		expect(remedy?.tagName).toBe("A");
		expect(remedy?.getAttribute("href")).toBe("https://example.org/sign-in");
	});

	it("offers a reload as a button that reloads the page through its remedies port", async () => {
		const remedy = remedyOf(await shown({ error: "the client is older", remedy: { do: "reload", what: "client" } }));
		expect(remedy?.tagName).toBe("BUTTON");
		remedy?.click();
		expect(reloads).toBe(1);
	});

	it("offers the deletion of the device's cache of actuality as a button that deletes it and reloads the page, for a record the device can't read", async () => {
		const store = installMemoryDeviceStore();
		const cleared = vi.spyOn(store, "clear");
		const remedy = remedyOf(await shown(new CachedRecordRefused("the record states no time").refusal));
		expect([remedy?.tagName, remedy?.textContent]).toEqual(["BUTTON", FORGET_CACHED_LABEL]);
		remedy?.click();
		await vi.waitFor(() => expect(reloads).toBe(1));
		expect(cleared).toHaveBeenCalledOnce();
	});

	it("offers a read again as the control that reads the failed call again, naming the call it re-calls", async () => {
		let again = 0;
		const remedy = remedyOf(await shown({ error: "the site didn't respond", remedy: readAgain(FAILED_CALL, () => again++) }));
		expect([remedy?.tagName, remedy?.textContent]).toEqual(["BUTTON", callAgainSaid(FAILED_CALL.method)]);
		remedy?.click();
		expect(again, "pressing the control reads the failed call again").toBe(1);
	});

	it("offers a read again of the page's own read by the words that name it, since no call links it", async () => {
		let again = 0;
		const remedy = remedyOf(await shown({ error: "the database is closed", remedy: readPageAgain(DEVICE_READ, () => again++) }));
		expect([remedy?.tagName, remedy?.textContent]).toEqual(["BUTTON", readAgainSaid(DEVICE_READ)]);
		remedy?.click();
		expect(again, "pressing the control reads the device again").toBe(1);
	});

	it("links the failed call, with the values it was made with, where no view noted the function that makes it again", async () => {
		const remedy = remedyOf(await shown({ error: "the site didn't respond", remedy: readAgain(FAILED_CALL) }));
		expect([remedy?.getAttribute("kind"), remedy?.getAttribute("linkTarget"), remedy?.textContent]).toEqual([
			"step",
			JSON.stringify(FAILED_CALL),
			callStepSaid(FAILED_CALL.method),
		]);
	});

	it("refuses to render a read again of the page's own read without the function that reads it, since no link opens such a read", async () => {
		await expect(shown({ error: "the database is closed", remedy: { do: READ_AGAIN_DO, reads: { said: DEVICE_READ } } })).rejects.toThrow(
			unnotedReadRefusal(readAgainSaid(DEVICE_READ)),
		);
	});

	it("offers a reference as a link to what it names, through the reference component", async () => {
		const remedy = remedyOf(await shown({ error: "read the type first", remedy: { do: "open", ref: { kind: "domain", target: { domain: "Email" } } } }));
		expect(remedy?.tagName).toBe(SHU_TAG.REF.toUpperCase());
		expect([remedy?.getAttribute("kind"), remedy?.getAttribute("linkTarget"), remedy?.textContent]).toEqual(["domain", JSON.stringify({ domain: "Email" }), "Open Email"]);
	});

	it("offers a refused declaration's source as the link every source on the page renders, and discloses the same link in words", async () => {
		const source = { package: "@haibun/e2e-tests", path: "policy-refusals/ring.feature", line: 6, href: "https://example.org/blob/main/policy-refusals/ring.feature#L6" };
		const remedy = { do: OPEN_DECLARATION, source } as const;
		const view = await shown({ error: "Waypoint cycle", remedy });
		const link = remedyOf(view);
		expect([link?.tagName, link?.getAttribute("href"), link?.textContent]).toEqual(["A", source.href, "@haibun/e2e-tests:policy-refusals/ring.feature#L6"]);
		expect(view.shadowRoot?.querySelector("details")?.textContent).toContain(remedySaid(remedy));
	});

	it("offers the action a refused call lacks as a link to the action's pane, and discloses the remedy in words", async () => {
		const remedy = { do: "request", action: "Pool:drain" } as const;
		const view = await shown({ error: "Pool-drain: capability Pool:drain required", remedy });
		const link = remedyOf(view);
		expect([link?.tagName, link?.getAttribute("kind"), link?.getAttribute("linkTarget"), link?.textContent]).toEqual([
			SHU_TAG.REF.toUpperCase(),
			"action",
			JSON.stringify({ action: "Pool:drain" }),
			"Request Pool:drain",
		]);
		expect(view.shadowRoot?.querySelector("details")?.textContent).toContain(remedySaid(remedy));
	});

	it("names the key a refused call's caller requests the action from beside the request, whole to copy, and no key where the refusal names none", async () => {
		const [caller, key] = ["did:key:zSwimmer", "did:key:zPoolOwner"];
		const restsOn = { delegators: [{ key, allowedAction: [ActionSchema.parse(EVERY_ACTION)] }] };
		const named = (view: ShuRefusal) => view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["refusal-delegator"]));
		const refused = named(await shown(gateRefusal(stepMethodName("Pool", "drain"), "Pool:drain", { delegate: caller, restsOn })));
		expect([refused?.querySelector("code")?.textContent, refused?.getAttribute(SHU_ATTR.DATA_COPY)]).toEqual([key, key]);
		expect(named(await shown(gateRefusal(stepMethodName("Pool", "drain"), "Pool:drain", { delegate: caller }))), "a caller whose delegation states none").toBeNull();
		expect(named(await shown(gateRefusal(stepMethodName("Pool", "drain"), "Pool:drain", { delegate: undefined, restsOn }))), "a caller without a delegation").toBeNull();
	});

	it("offers no control that calls a site on a page that carries a record of actuality, and keeps the ones that open what the page holds", async () => {
		carryAnActuality();
		const step = stepMethodName("Pool", "open");
		const calls: TPageRefusal["remedy"][] = [
			readAgain(FAILED_CALL, () => undefined),
			readAgain(FAILED_CALL),
			{ do: REMEDY.call, step },
			{ do: REMEDY.approve, step, page: "/approve" },
			RELOAD.actuality,
			PROVE_KEY,
		];
		for (const remedy of calls) expect(remedyOf(await shown({ error: "refused", remedy } as TPageRefusal)), JSON.stringify(remedy)).toBeNull();
		const works: TPageRefusal["remedy"][] = [
			readPageAgain(DEVICE_READ, () => undefined),
			{ do: "open", ref: { kind: "domain", target: { domain: "Email" } } },
			{ do: REMEDY.edit, field: "name" },
			{ do: REMEDY.wait, until: "2027-01-01T00:00:00.000Z" },
		];
		for (const remedy of works) expect(remedyOf(await shown({ error: "refused", remedy } as TPageRefusal)), JSON.stringify(remedy)).not.toBeNull();
		serveThePage();
	});

	it("opens the form of a call its remedy names with the values the remedy states", async () => {
		const [step, data] = [stepMethodName("Pool", "open"), { name: "East" }];
		const remedy = remedyOf(await shown({ error: "the pool isn't held", remedy: { do: REMEDY.call, step, params: { type: "Pool", data } } }));
		const chosen: unknown[] = [];
		document.addEventListener(SHU_EVENT.STEP_CHOOSE, (e) => chosen.push(StepChoiceSchema.parse((e as CustomEvent).detail)), { once: true });
		remedy?.click();
		expect([remedy?.textContent, chosen]).toEqual([callStepSaid(step), [{ method: step, args: { type: "Pool" }, values: { data: JSON.stringify(data) } }]]);
	});

	it("offers a caller that doesn't prove a key the control that opens the page's key, alike for a registered and an unregistered step", async () => {
		pageDrawer.set(null);
		const registered = await shown(gateRefusal(stepMethodName("Pool", "drain"), "Pool:drain", { delegate: undefined }));
		const unregistered = await shown(gateRefusal(stepMethodName("Pool", "nowhere"), undefined, { delegate: undefined }));
		expect(registered.refusal).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		const detailOf = (view: ShuRefusal) => view.shadowRoot?.querySelector("details")?.textContent;
		expect(detailOf(registered), "the detail doesn't name the action the step requires").toBe(detailOf(unregistered));
		expect(registered.shadowRoot?.textContent).not.toContain("Pool:drain");
		const control = remedyOf(registered);
		expect(control?.tagName).toBe("BUTTON");
		control?.click();
		expect(pageDrawer.get()).toBe(PAGE_DRAWER.ACCESS);
	});

	it("discloses the statement that refused the call, and doesn't offer a detail for a cause alone or a read again", async () => {
		const statement = { statement: "not that capability is revoked", verdict: VERDICT.refuted, decidedBy: "cap revoked true", remedy: "delegate again" };
		expect((await shown({ error: "refused", remedy: PAGE_AGAIN, statement })).shadowRoot?.querySelector("details")?.textContent).toContain(
			refusedByStatement("not that capability is revoked", "cap revoked true", "delegate again"),
		);
		expect((await shown({ error: "the record isn't held here", remedy: PAGE_AGAIN })).shadowRoot?.querySelector("details")).toBeNull();
		expect((await shown({ error: "the site didn't respond", remedy: readAgain(FAILED_CALL, () => undefined) })).shadowRoot?.querySelector("details")).toBeNull();
	});

	it("offers each of the page's own addresses that replaces what the page refused, as a link, without a detail", async () => {
		const addresses = [
			{ label: "Note", href: "#?label=Note", concern: pageConcern("query-held-type", "Note") },
			{ label: "Email", href: "#?label=Email", concern: pageConcern("query-held-type", "Email") },
		];
		const view = await shown({ error: "the address names a type actuality doesn't hold", remedy: { do: OPEN_ADDRESS, addresses } });
		const links = [...(view.shadowRoot?.querySelectorAll("a") ?? [])].map((link) => [link.textContent, link.getAttribute("href"), link.dataset.concernKey]);
		expect(links).toEqual(addresses.map(({ label, href, concern }) => [label, href, concern.key]));
		expect(view.shadowRoot?.querySelector("details")).toBeNull();
	});

	it("refuses a page that doesn't read an index as a site refuses a caller without proof, without naming whether actuality holds the type", async () => {
		const held = [{ label: "Note", href: "#?label=Note", concern: pageConcern("query-held-type", "Note") }];
		expect(typeNotHeldRefusal("Nonesuch", held, true)).toEqual({ error: typeNotHeldCause("Nonesuch"), remedy: { do: OPEN_ADDRESS, addresses: held } });
		const unproven = typeNotHeldRefusal("Nonesuch", held, false);
		expect(unproven).toEqual(unprovenRefusal("The address names the type Nonesuch"));
		const view = await shown(unproven);
		expect(view.shadowRoot?.textContent).not.toContain(typeNotHeldCause("Nonesuch"));
		expect(view.shadowRoot?.querySelector("a")).toBeNull();
		expect(remedyOf(view)?.tagName, "the remedy opens the page's key").toBe("BUTTON");
	});
});
