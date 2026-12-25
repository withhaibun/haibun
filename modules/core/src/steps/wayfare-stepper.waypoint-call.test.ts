/**
 * A call of a waypoint by its outcome and its values dispatches from the call's statement: the statement domain's value carries the
 * statement, which reaches the step that holds the waypoint's rule with each value as its placeholder's literal, and the call's line is
 * the record's line.
 */
import { describe, it, expect } from "vitest";
import { passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { WayfareStepper } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "../lib/steps/domains/waypoint-call.js";
import { runRegistry } from "../lib/steps/pipelines/step-registry.js";
import { notOnePredicateRefusal } from "../lib/actuality/pipelines/resolver.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal-terms.js";
import { callStatedStepFrom, validatedFeatureStep } from "../lib/steps/pipelines/call-step.js";
import { validateToolInput } from "../lib/steps/derivations/tool-validation.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "../lib/domains/capability-context.js";
import { StatedStatementSchema } from "../lib/steps/domains/statement-value.js";
import { callInput, parsedStatement } from "../lib/steps/pipelines/populate-action-args.js";

const OUTCOME = "Greeted {who}";
const content = [wayfareHeading("Greet someone"), "given greeted as {who}", `waypoint ${OUTCOME} with variable greeted is {who}`].join("\n");
const callOf = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });

async function actuality() {
	const result = await passWithDefaults([{ path: "/features/greet.feature", content }], [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
	expect(result.ok).toBe(true);
	const { world } = result;
	const steppers = world.runtime.steppers ?? [];
	return { world, steppers, tool: runRegistry(world).named(WAYPOINT_ENSURE_METHOD) };
}

describe("a waypoint call", () => {
	it("dispatches from its statement to the step that holds the waypoint's rule, with each value as its placeholder's literal", async () => {
		const { world, steppers, tool } = await actuality();
		const input = callOf(OUTCOME, { who: 'Ada "the first"' });
		const called = validatedFeatureStep(tool, input, [0, 4], world, steppers);
		const [step] = parsedStatement(called, WAYPOINT_OUTCOME_PARAM);
		expect(step?.action.step.rule?.outcome).toBe(OUTCOME);
		expect(step?.action.stepValuesMap?.who).toMatchObject({ term: 'Ada "the first"', origin: "quoted" });
		expect(step?.in).toBe('Greeted "Ada \\"the first\\""');
		expect(step?.seqPath).toEqual([0, 4, 0]);
		expect(called.in).toBe('ensure Greeted "Ada \\"the first\\""');
	});

	it("holds the stated statement a waypoint call validates to, and sends its line to another host, which parses it as the call arrives", async () => {
		const { world, steppers, tool } = await actuality();
		const input = callOf(OUTCOME, { who: "Ada" });
		const stated = StatedStatementSchema.parse(validateToolInput([0, 4], tool, input, world)[WAYPOINT_OUTCOME_PARAM]);
		expect(stated).toMatchObject({ statement: { functor: OUTCOME }, line: 'Greeted "Ada"' });
		const sent = await callInput(validatedFeatureStep(tool, input, [0, 4], world, steppers), world);
		expect(sent).toEqual({ [WAYPOINT_OUTCOME_PARAM]: stated.line });
		const [arrived] = parsedStatement(validatedFeatureStep(tool, sent, [0, 5], world, steppers), WAYPOINT_OUTCOME_PARAM);
		expect(arrived?.action.step.rule?.outcome).toBe(OUTCOME);
		expect(arrived?.in).toBe(stated.line);
	});

	it("proves the waypoint, running its wayfare with the call's value", async () => {
		const { world, steppers } = await actuality();
		const { result } = await runAuthorizedWith(RUN_AUTHORITY, () =>
			callStatedStepFrom({ getWorld: () => world, steppers }, WAYPOINT_ENSURE_METHOD, callOf(OUTCOME, { who: "Ada" })),
		);
		expect(result.ok, result.ok ? undefined : result.errorMessage).toBe(true);
		expect(await world.shared.get("greeted")).toBe("Ada");
	});

	it("refuses a call of an outcome that isn't a waypoint's in scope as it arrives, at the parameter that states it", async () => {
		const { world, steppers } = await actuality();
		const called = runAuthorizedWith(RUN_AUTHORITY, () => callStatedStepFrom({ getWorld: () => world, steppers }, WAYPOINT_ENSURE_METHOD, callOf("Waved {who}", { who: "Ada" })));
		await expect(called).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: WAYPOINT_OUTCOME_PARAM },
			message: expect.stringContaining(notOnePredicateRefusal("Waved {who}", 0)),
		});
	});
});
