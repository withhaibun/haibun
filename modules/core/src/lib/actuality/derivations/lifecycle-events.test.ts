/** A step's lifecycle events state its values, and state an error only where the step failed. */
import { describe, expect, it } from "vitest";
import type { TFeatureStep } from "../../steps/domains/stepper.js";
import { STATUS, VERDICT } from "../../domains/protocol.js";
import { Access } from "../../domains/resources.js";
import { actualityEvent, featureEvent, scenarioEvent, stepEndEvent, stepStartEvent } from "./lifecycle-events.js";

// The step is partial, so it is cast through unknown to TFeatureStep.
const featureStep = { source: { path: "/test/feature.ts", lineNumber: 1 }, in: 'given username as "testuser"', seqPath: [1, 1, 1] } as unknown as TFeatureStep;
const called = (stepValuesMap: Record<string, unknown> | undefined) => ({ stepperName: "VariablesStepper", actionName: "set", stepValuesMap, accessLevel: Access.unrestricted });
const valuesOf = (event: unknown) => (event as { stepValuesMap?: Record<string, unknown> }).stepValuesMap;

describe("a step's lifecycle events", () => {
	it("state the step's values at the start and at the end, and leave them out where the step doesn't state any", () => {
		const values = { username: { term: "testuser", domain: "string", origin: "quoted" } };
		const ended = { status: STATUS.completed, verdict: VERDICT.proved, error: undefined, products: undefined };
		for (const event of [stepStartEvent(featureStep, called(values), false, 1), stepEndEvent(featureStep, called(values), ended, 2)]) expect(valuesOf(event)).toEqual(values);
		expect(stepStartEvent(featureStep, called(undefined), false, 1), "the level its record states").toMatchObject({ accessLevel: Access.unrestricted });
		expect(valuesOf(stepStartEvent(featureStep, called(undefined), false, 1))).toBeUndefined();
	});

	it("state the error of a step that failed, and don't state one for a step that completed, so a view doesn't show one", () => {
		const failed = stepEndEvent(
			featureStep,
			called(undefined),
			{ status: STATUS.failed, verdict: VERDICT.unknown, error: new Error("the variable isn't set"), products: undefined },
			2,
		);
		const completed = stepEndEvent(featureStep, called(undefined), { status: STATUS.completed, verdict: VERDICT.proved, error: undefined, products: undefined }, 2);
		expect(failed, "a failed step states its verdict, so an unknown line reads apart from a refuted one").toMatchObject({
			id: "1.1.1",
			stage: "end",
			status: STATUS.failed,
			verdict: VERDICT.unknown,
			error: "the variable isn't set",
		});
		expect((completed as { error?: unknown }).error).toBeUndefined();
	});
});

describe("a level's lifecycle events", () => {
	it("share an id at the start and the end, and state running at the start and how the level ended at the end", () => {
		const feature = { path: "/features/a.feature", name: "a" };
		expect([featureEvent(1, feature, { stage: "start" }, 1), featureEvent(1, feature, { stage: "end", status: STATUS.failed }, 2)]).toMatchObject([
			{ id: "feat-1", type: "feature", stage: "start", status: STATUS.running, featurePath: feature.path, featureName: "a" },
			{ id: "feat-1", type: "feature", stage: "end", status: STATUS.failed },
		]);
		const held = featureEvent(1, { ...feature, sourcePath: "suite/features/a.feature" }, { stage: "end", status: STATUS.completed }, 2);
		expect(held, "a feature whose file a package holds states the file's path from the top of its repository").toMatchObject({ featureSourcePath: "suite/features/a.feature" });
		expect(featureEvent(1, feature, { stage: "start" }, 1)).not.toHaveProperty("featureSourcePath");
		expect(scenarioEvent(1, 2, "signs in", { stage: "end", status: STATUS.completed }, 3)).toMatchObject({
			id: "feat-1.scen-2",
			scenarioName: "signs in",
			status: STATUS.completed,
		});
		expect([actualityEvent({ stage: "start" }, 4, "/tests"), actualityEvent({ stage: "end", status: STATUS.completed }, 5)]).toMatchObject([
			{ id: "actuality", type: "actuality", status: STATUS.running, in: "/tests" },
			{ id: "actuality", type: "actuality", status: STATUS.completed },
		]);
	});
});
