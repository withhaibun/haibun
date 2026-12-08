import { describe, it, expect } from "vitest";
import { foldStep, stepResultOf } from "./step-results.js";
import { actionNotOK } from "../../domains/util.js";
import { ownFailure, type TFeatureSteps, type TStepResult } from "../../domains/protocol.js";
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
