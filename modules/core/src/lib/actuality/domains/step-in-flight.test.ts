import { describe, expect, it } from "vitest";
import { callerAt, runAsInstance, runInCall } from "../../domains/capability-context.js";
import { observing } from "../../domains/observation.js";
import { inTestStep } from "../../test/declared-types.js";
import { activityInFlight, OUTSIDE_STEP_WRITE_REFUSAL } from "./step-in-flight.js";

/** The third feature of an actuality, and the record of that actuality. */
const FEATURE = "1700000000000-3";
const ACTUALITY = "1700000000000-0";
const outside = (principal: string | undefined) => callerAt({ held: [], principal });

describe("the activity a write names as its writer", () => {
	it("is the step in progress, whoever calls it", () => {
		const step = () => inTestStep("0.2.1", () => activityInFlight(FEATURE));
		expect([step(), runInCall(outside("did:example:caller"), step)]).toEqual([`${FEATURE}.0.2.1`, `${FEATURE}.0.2.1`]);
	});

	it("is the actuality outside a step, for the instance and for a caller that proved nobody, whose performer is the instance", () => {
		const activity = () => activityInFlight(FEATURE);
		expect([activity(), runAsInstance(activity), runInCall(outside(undefined), activity)]).toEqual([ACTUALITY, ACTUALITY, ACTUALITY]);
	});

	it("is the actuality for an observing write of a proved caller's call, by which the instance records what the call logged", async () => {
		expect(await runInCall(outside("did:example:caller"), () => observing(async () => activityInFlight(FEATURE)))).toBe(ACTUALITY);
	});

	it("is refused outside a step to a caller that proved its key, since the actuality's record states the instance as its performer", () => {
		expect(() => runInCall(outside("did:example:caller"), () => activityInFlight(FEATURE))).toThrow(OUTSIDE_STEP_WRITE_REFUSAL);
	});
});
