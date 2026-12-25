import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { actionRefused } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import type { TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { remainingWait } from "@haibun/core/lib/steps/pipelines/event-wait.js";
import { LONGEST_DURATION_REFUSAL } from "@haibun/core/lib/domains/value-schemas.js";
import { StepCalls } from "@haibun/core/lib/call-step.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { failWithDefaults, getDefaultWorld, getTestWorldWithOptions, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "./logic-stepper.js";
import { heldWithinRefusal } from "./pipelines/prove.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";

const PROBE_FIRED = "probe-fired";
/** The length of time the probe's step had left on each call, in milliseconds. */
const remaining: number[] = [];
/** How long after its call the probe's event arrives, in milliseconds. */
let firesAfter = 0;
/** Whether the state the event leaves is the one the step states. */
let holdsOnceFired = true;

/** The refusal of a probe whose event left a state other than the one its step states, and the step the refusal names. */
const NOT_STATED: TRefusalCause = { cause: REFUSAL_CAUSE.lifecycle, record: { persistedAs: "Probe", id: "probe" }, state: "idle", requires: ["fired"] };
const READ_PROBE = { do: REMEDY.call, step: "ProbeStepper-fired" } as const;

/** A step that waits for an event within the limit the until around it states, and records the time it had left. */
class ProbeStepper extends AStepper {
	description = "A step that waits for an event";
	cycles = { getConcerns: () => ({ domains: [declareDomain({ selectors: [PROBE_FIRED], schema: z.object({ firedAfter: z.number() }), description: "When the probe fired" })] }) };
	steps = declareSteps({
		fired: {
			capability: READS_NOTHING_ITSELF,
			exact: "the probe has fired",
			description: "Holds once the probe's event arrives, and fails where the limit passes first",
			waitsForEvent: true,
			contract: { products: PROBE_FIRED, changes: [] },
			action: async () => {
				const left = remainingWait(this.getWorld());
				remaining.push(left);
				await this.getWorld().clock.wait(Math.min(firesAfter, left));
				if (firesAfter > left) return actionNotOK("the probe didn't fire within the limit");
				return holdsOnceFired ? actionOKWithProducts({ firedAfter: firesAfter }) : actionRefused(NOT_STATED, READ_PROBE);
			},
		},
	});
}

const STEPPERS = [Haibun, LogicStepper, ProbeStepper];
const probing = (after: number, holds = true): void => {
	remaining.length = 0;
	firesAfter = after;
	holdsOnceFired = holds;
};
const lastStep = (ran: Awaited<ReturnType<typeof failWithDefaults>>) => ran.featureResults[0]?.stepResults.at(-1);

describe("a step that waits for an event", () => {
	it("is called once under until, with the time until's limit leaves it, and holds when its event arrives", async () => {
		probing(50);
		const ran = await passWithDefaults("until the probe has fired within 2s", STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(remaining).toHaveLength(1);
		expect(remaining[0]).toBeGreaterThan(1500);
		expect(remaining[0]).toBeLessThanOrEqual(2000);
	});

	it("waits under the limit a call of until states, where its statement arrives with the call", async () => {
		probing(50);
		const ran = await testWithWorld(getTestWorldWithOptions(), "until the probe has fired within 2s", STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		probing(50);
		const called = await runAuthorizedWith(RUN_AUTHORITY, () =>
			StepCalls.of(ran.world, ran.world.runtime.steppers ?? []).stated("Haibun-until", { statements: "the probe has fired", duration: "2s" }),
		);
		expect(called.result.ok, JSON.stringify(called.result)).toBe(true);
		expect(remaining).toHaveLength(1);
	});

	it("gives until its products, which a line sets a variable from", async () => {
		probing(10);
		const ran = await passWithDefaults(`given seen as until the probe has fired within 2s\nvariable seen.firedAfter is "10"`, [...STEPPERS, VariablesStepper]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	});

	it("is refuted at the limit where its event doesn't arrive, after one call", async () => {
		probing(60_000);
		const ran = await failWithDefaults("until the probe has fired within 300ms", STEPPERS);
		expect(lastStep(ran)).toMatchObject({ ok: false });
		expect(remaining).toHaveLength(1);
	});

	it("ends until at once where its event arrives and its state doesn't hold, since waiting again waits for no other event", async () => {
		probing(20, false);
		const began = Date.now();
		const ran = await failWithDefaults("until the probe has fired within 5s", STEPPERS);
		expect(lastStep(ran)).toMatchObject({ ok: false });
		expect(remaining).toHaveLength(1);
		expect(Date.now() - began).toBeLessThan(4000);
	});

	it("states the refusal of the statement that ended it, so a caller reads the cause and the remedy from until", async () => {
		probing(20, false);
		const ran = await failWithDefaults("until the probe has fired within 5s", STEPPERS);
		const until = lastStep(ran);
		expect(until).toMatchObject({ ok: false, refused: NOT_STATED, remedy: READ_PROBE });
		expect(until, "the limit didn't pass, so the message doesn't state it as the reason").not.toMatchObject({
			errorMessage: expect.stringContaining(heldWithinRefusal(until?.in ?? "", VERDICT.refuted, 5000)),
		});
	});

	it("is refused as its line loads outside until, so no call waits without a limit", async () => {
		probing(0);
		const ran = await failWithDefaults("the probe has fired", STEPPERS);
		expect(JSON.stringify(ran.failure)).toMatch(/until/);
		expect(remaining).toEqual([]);
	});

	it("is refused where it is called without a limit, as a call that isn't a line's is", () => {
		expect(() => remainingWait(getDefaultWorld())).toThrow(expect.objectContaining({ refused: expect.objectContaining({ cause: REFUSAL_CAUSE.invalid }) }));
	});

	it("takes no limit past the longest a duration states", async () => {
		probing(0);
		const ran = await failWithDefaults("until the probe has fired within 301s", STEPPERS);
		expect(lastStep(ran)).toMatchObject({ ok: false, errorMessage: expect.stringContaining(LONGEST_DURATION_REFUSAL) });
		expect(remaining).toEqual([]);
	});
});
