// @vitest-environment jsdom
import "fake-indexeddb/auto";
/**
 * A step call's end reaches actuality's log: a call actuality refuses, and the values a form refuses to send, state the page concern that
 * shows the call, the step it called or would have called, and the refusal's cause, so the log holds the cause beside the step; a call that
 * never reached actuality states that instead of a refusal; a call that returned states nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefusedCall, ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { CLIENT_LOG_METHOD } from "../domains/page-calls.js";
import { StepCallController } from "./step-call-controller.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { aControllerHost } from "../components/controller-host.test-fake.js";
import { openReportingPage, reportingTo, setupShuTest, stepsShown, type TReportedToRun, type TShuTestHandle } from "../../test/setup.js";

/** The step the form calls, and the concern its call shows under, as the form states both. */
const GREET = { method: "GreetStepper-greet", stepperName: "GreetStepper", stepName: "greet", pattern: "greet {name}", paramDomains: { name: "string" } };
const CALL = pageConcern("step-call", "greet-0");
/** What actuality holds back for the call, and the cause the refusal states. */
const REFUSED = 'GreetStepper-greet: "name" must not be empty.';

let t: TShuTestHandle | undefined;

/** A page whose actuality ends the step's call as `ends` does, throwing its failure or returning what the step returned, and which
 *  takes the page's reports to actuality into `reported`. */
async function aPage(ends: () => unknown, reported: TReportedToRun[]): Promise<StepCallController> {
	t = setupShuTest({
		dispatch: (method, params, link) => {
			if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown([GREET]);
			if (method === CLIENT_LOG_METHOD) return reportingTo(reported)(method, params, link);
			return ends();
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
			throw new RefusedCall({ error: REFUSED, verdict: VERDICT.refuted });
		}, reported);
		await controller.call(GREET.method, { name: "" }, CALL);
		expect(controller.refusal?.error).toBe(REFUSED);
		await vi.waitFor(() =>
			expect(reported).toEqual([{ level: "warn", source: "step-call", message: `the step call shu:step-call "greet-0" of ${GREET.method} was refused: ${REFUSED}` }]),
		);
	});

	it("states a call that never reached actuality as that, and not as a refusal", async () => {
		const reported: TReportedToRun[] = [];
		const unreachable = new ServerUnreachable(`http://localhost:8080/rpc/${GREET.method}`, new Error("a read of this server timed out within the last interval"));
		const controller = await aPage(() => {
			throw unreachable;
		}, reported);
		await controller.call(GREET.method, { name: "world" }, CALL);
		const said = `the step call shu:step-call "greet-0" of ${GREET.method} never reached actuality: ${errorDetail(unreachable)}`;
		await vi.waitFor(() => expect(reported).toEqual([{ level: "warn", source: "step-call", message: said }]));
	});

	it("states the values a form refused: its concern, the step it would have called, and the cause", async () => {
		const reported: TReportedToRun[] = [];
		const controller = await aPage(() => ({ greeted: "world" }), reported);
		const cause = "invalid input: fill name";
		controller.refuseInput(GREET.method, CALL, cause, { name: "required" });
		expect(controller.refusal?.error).toBe(cause);
		await vi.waitFor(() =>
			expect(reported).toEqual([{ level: "warn", source: "step-call", message: `the step call shu:step-call "greet-0" of ${GREET.method} was refused: ${cause}` }]),
		);
	});

	it("states nothing for values the machine refused while a call was under way", async () => {
		const reported: TReportedToRun[] = [];
		let settle: ((result: unknown) => void) | undefined;
		const controller = await aPage(() => new Promise((resolve) => (settle = resolve)), reported);
		const underWay = controller.call(GREET.method, { name: "world" }, CALL);
		await vi.waitFor(() => expect(settle, "the call reached its dispatch").toBeDefined());
		controller.refuseInput(GREET.method, CALL, "invalid input: fill name", { name: "required" });
		expect(controller.refusal, "the machine keeps the call's state while the call is under way").toBeUndefined();
		settle?.({ greeted: "world" });
		await underWay;
		expect(reported, "a refusal the machine drops states no refusal").toEqual([]);
	});

	it("states nothing for a call that returned", async () => {
		const reported: TReportedToRun[] = [];
		const controller = await aPage(() => ({ greeted: "world" }), reported);
		await controller.call(GREET.method, { name: "world" }, CALL);
		expect(controller.returned, "the call returned").not.toBeUndefined();
		expect(reported, "a call that ended without a refusal reaches no log").toEqual([]);
	});
});
