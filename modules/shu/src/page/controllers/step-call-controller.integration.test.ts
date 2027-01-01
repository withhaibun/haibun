// @vitest-environment jsdom
import "fake-indexeddb/auto";
/**
 * A step call's end reaches actuality's log: a call actuality refuses, and the values a form refuses to send, state the page concern that
 * shows the call, the step it called or would have called, and the refusal's cause, so the log holds the cause beside the step; a call that
 * never reached actuality states that instead of a refusal; a call that returned states nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefusedCall, RELOAD, requestRemedy, ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { CLIENT_LOG_METHOD } from "../domains/page-calls.js";
import { REFUSED_SAID, StepCallController, stepCallReport, UNREACHED_SAID } from "./step-call-controller.js";
import { findStep, undeclaredStepRefusal } from "./registry-controller.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { aControllerHost } from "../components/controller-host.test-fake.js";
import { openReportingPage, reportingTo, pageLacksStep, setupShuTest, stepsShown, type TReportedToRun, type TShuTestHandle, stepNames } from "../../test/setup.js";
import { FIELD_REQUIRED, unfilledSaid } from "../derivations/step-input.js";
import { PAGE_AGAIN, readAgain, readAgainOf, type TReadAgainRemedy } from "../domains/refusal.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const STEP = stepMethodName("Absent", "step");

/** The step the form calls, and the concern its call shows under, as the form states both. */
const GREET = { ...stepNames("GreetStepper", "greet"), pattern: "greet {name}", paramDomains: { name: "string" } };
const CALL = pageConcern("step-call", "greet-0");
/** A step actuality declares that the page may not call. */
const LOCKED = { ...stepNames("GreetStepper", "dismiss"), pattern: "dismiss {name}", paramDomains: { name: "string" } };
/** What actuality holds back for the call, and the cause the refusal states. */
const REFUSED = 'GreetStepper-greet: "name" must not be empty.';

let t: TShuTestHandle | undefined;

/** A page whose actuality ends the step's call as `ends` does, throwing its failure or returning what the step returned, and which
 *  takes the page's reports to actuality into `reported`. */
async function aPage(
	ends: (params: Record<string, unknown>) => unknown,
	reported: TReportedToRun[],
	steps: Parameters<typeof stepsShown>[0] = [GREET],
): Promise<StepCallController> {
	t = setupShuTest({
		dispatch: (method, params, link) => {
			if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown(steps);
			if (method === CLIENT_LOG_METHOD) return reportingTo(reported)(method, params, link);
			return ends(params);
		},
	});
	await openReportingPage();
	const host = aControllerHost();
	const controller = new StepCallController(host);
	host.connect();
	return controller;
}

describe("the log of a step call's end", () => {
	afterEach(() => {
		t?.teardown();
		t = undefined;
	});

	it("states a refused call: its concern, the step it called, and the refusal's cause", async () => {
		const reported: TReportedToRun[] = [];
		const controller = await aPage(() => {
			throw new RefusedCall({ error: REFUSED, remedy: RELOAD.client, verdict: VERDICT.refuted });
		}, reported);
		await controller.call(GREET.method, { name: "" }, CALL);
		expect(controller.refusal?.error).toBe(REFUSED);
		await vi.waitFor(() => expect(reported).toEqual([{ level: "warn", source: "step-call", message: stepCallReport(CALL, GREET.method, REFUSED_SAID, REFUSED) }]));
	});

	it("states a call that never reached actuality as that, and not as a refusal", async () => {
		const reported: TReportedToRun[] = [];
		const unreachable = new ServerUnreachable(`http://localhost:8080/rpc/${GREET.method}`, new Error("a read of this server timed out within the last interval"));
		const controller = await aPage(() => {
			throw unreachable;
		}, reported);
		await controller.call(GREET.method, { name: "world" }, CALL);
		const said = stepCallReport(CALL, GREET.method, UNREACHED_SAID, errorDetail(unreachable));
		await vi.waitFor(() => expect(reported).toEqual([{ level: "warn", source: "step-call", message: said }]));
	});

	it("calls the step again with the same values where a reader presses the remedy of a call that never reached the site", async () => {
		const reached = [false, true];
		const sent: unknown[] = [];
		const controller = await aPage((params) => {
			sent.push(params);
			if (reached.shift() === true) return { greeted: "world" };
			throw new ServerUnreachable(`http://localhost:8080/rpc/${GREET.method}`, new TypeError("Failed to fetch"));
		}, []);
		const values = { name: "world" };
		await controller.call(GREET.method, values, CALL);
		const remedy = controller.refusal?.remedy;
		expect(remedy).toEqual(readAgain({ method: stepMethodName(GREET.stepperName, GREET.stepName), params: values }));
		readAgainOf(remedy as TReadAgainRemedy)?.();
		await vi.waitFor(() => expect(controller.refusal).toBeUndefined());
		expect(sent).toEqual([values, values]);
	});

	it("states the values a form refused: its concern, the step it would have called, and the cause", async () => {
		const reported: TReportedToRun[] = [];
		const controller = await aPage(() => ({ greeted: "world" }), reported);
		const cause = unfilledSaid(["name"]);
		controller.refuseInput(GREET.method, CALL, { error: cause, remedy: PAGE_AGAIN }, { name: FIELD_REQUIRED });
		expect(controller.refusal?.error).toBe(cause);
		await vi.waitFor(() => expect(reported).toEqual([{ level: "warn", source: "step-call", message: stepCallReport(CALL, GREET.method, REFUSED_SAID, cause) }]));
	});

	it("states nothing for values the machine refused while a call was under way", async () => {
		const reported: TReportedToRun[] = [];
		let settle: ((result: unknown) => void) | undefined;
		const controller = await aPage(() => new Promise((resolve) => (settle = resolve)), reported);
		const underWay = controller.call(GREET.method, { name: "world" }, CALL);
		await vi.waitFor(() => expect(settle, "the call reached its dispatch").toBeDefined());
		controller.refuseInput(GREET.method, CALL, { error: "invalid input: fill name", remedy: PAGE_AGAIN }, { name: "required" });
		expect(controller.refusal, "the machine keeps the call's state while the call is under way").toBeUndefined();
		settle?.({ greeted: "world" });
		await underWay;
		expect(reported, "a refusal the machine drops states no refusal").toEqual([]);
	});

	it("refuses the definition of a declared step the page may not call for the action it lacks, with the request of that action as its remedy", async () => {
		const controller = await aPage(() => ({}), [], [GREET, LOCKED]);
		pageLacksStep(LOCKED.method);
		const refused = await controller.definitionOf(LOCKED.method).then(
			() => undefined,
			(err: unknown) => (err instanceof RefusedCall ? err.refusal : undefined),
		);
		const action = findStep(LOCKED.method)?.capability;
		expect(refused).toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action ?? "") });
	});

	it("refuses the definition of a method no list holds as one actuality doesn't declare", async () => {
		const controller = await aPage(() => ({}), []);
		await expect(controller.definitionOf(STEP)).rejects.toThrow(undeclaredStepRefusal(STEP));
	});

	it("makes one call where the form is sent again while a call is under way", async () => {
		const ending = Promise.withResolvers<unknown>();
		const ends = vi.fn(() => ending.promise);
		const controller = await aPage(ends, []);
		const made = controller.call(GREET.method, { name: "world" }, CALL);
		await controller.call(GREET.method, { name: "world" }, CALL);
		ending.resolve({ greeted: "world" });
		await made;
		expect(ends).toHaveBeenCalledTimes(1);
	});

	it("states nothing for a call that returned", async () => {
		const reported: TReportedToRun[] = [];
		const controller = await aPage(() => ({ greeted: "world" }), reported);
		await controller.call(GREET.method, { name: "world" }, CALL);
		expect(controller.returned, "the call returned").not.toBeUndefined();
		expect(reported, "a call that ended without a refusal reaches no log").toEqual([]);
	});
});
