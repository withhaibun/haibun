import { describe, it, expect } from "vitest";
import { afterStepOutcome, endedProducts, foldStep, stepResultOf } from "./step-results.js";
import { actionNotOK, actionOK } from "../../domains/util.js";
import { HYPERMEDIA, ownFailure, VERDICT, type TFeatureSteps, type TStepResult } from "../../domains/protocol.js";
import type { TFeatureStep, TStepAction } from "../../steps/domains/stepper.js";

const action = { stepperName: "Haibun", actionName: "onHost" } as TStepAction;
const lineAt = (seqPath: number[], isSubStep?: boolean) => ({ in: "a line", seqPath, ...(isSubStep === undefined ? {} : { isSubStep }) }) as TFeatureStep;

describe("a step's result", () => {
	it("states a feature's own line as its own failure where its action returned the result of a call nested beneath it", () => {
		const nested = { ...actionNotOK("refused"), name: "chat", in: "ask", seqPath: [0, 3, 4, 6, 1], isSubStep: true } as TStepResult;
		const result = stepResultOf(nested, action, 0, 1, lineAt([0, 3, 4, 6]));
		expect(ownFailure(result)).toBe(true);
	});
	it("states a call nested in a line's proof as a nested failure", () => {
		expect(ownFailure(stepResultOf(actionNotOK("refused"), action, 0, 1, lineAt([0, 3, 4, 6, 1], true)))).toBe(false);
	});
	it("reports the line that failed the feature in place of a nested failure an earlier line recovered from", () => {
		const steps: TFeatureSteps = { count: 0 };
		foldStep(steps, stepResultOf(actionNotOK("recovered"), action, 0, 1, lineAt([0, 3, 1, 27, 4, 1, 1], true)));
		const nested = { ...actionNotOK("refused"), name: "chat", in: "ask", seqPath: [0, 3, 4, 6, 1], isSubStep: true } as TStepResult;
		foldStep(steps, stepResultOf(nested, action, 0, 1, lineAt([0, 3, 4, 6])));
		expect(steps.failed?.seqPath).toEqual([0, 3, 4, 6]);
	});
});

describe("a step's result after the afterStep cycles", () => {
	it("carries the verdict of the cycle that fails a passing step", () => {
		const outcome = afterStepOutcome(actionOK(), [undefined, { failed: "the waypoint is unknown", verdict: VERDICT.unknown }]);
		expect(outcome).toMatchObject({ ok: false, errorMessage: "the waypoint is unknown", verdict: VERDICT.unknown });
	});
	it("states no verdict where the cycle that fails a passing step states none", () => {
		expect(afterStepOutcome(actionOK(), [{ failed: "refuted" }])).not.toHaveProperty("verdict");
	});
});

describe("the products a step's end event keeps", () => {
	const products = { rows: [1, 2], [HYPERMEDIA.SUMMARY]: "2 rows" };
	it("keeps the products a step retains", () => {
		expect(endedProducts(products, true)).toEqual(products);
	});
	it("keeps the summary alone where the step retains no products", () => {
		expect(endedProducts(products, false)).toEqual({ [HYPERMEDIA.SUMMARY]: "2 rows" });
	});
	it("keeps nothing where the products state no summary", () => {
		expect(endedProducts({ rows: [1] }, false)).toBeUndefined();
	});
});
